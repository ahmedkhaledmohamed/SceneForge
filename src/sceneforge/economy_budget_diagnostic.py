"""Restore only an existing accepted synthetic QA job. Never submit generation."""
import hashlib
import json
import os
from decimal import Decimal
import psycopg
from fastapi.testclient import TestClient
from sceneforge.server import create_container_app
from sceneforge.server.cloud import Workspace, CloudStudio

PROFILE = "economy-qa-smoke-20261230-v2"
EMAIL = "economy-smoke-v2@amesroom.invalid"
MODEL = "wan-2.2-5b-economy"
RUN = "economy-studio-20261230-v2"

def report(stage, **details):
    print("AMESROOM_RECOVERY " + json.dumps({"stage":stage, **details},sort_keys=True),flush=True)

def run():
    def digest(s): return hashlib.sha256(s.encode()).hexdigest()
    if (os.environ.get("VERCEL_ENV")!="preview" or os.environ.get("SCENEFORGE_WAN_ECONOMY")!="1"
        or digest(os.environ.get("AMESROOM_ECONOMY_NEON_PROJECT_ID",""))!="d24608f2da8ce4f2211025b27f35d26b6b88e37f5d685fd19e89bb9fac8c0f1e"
        or digest(os.environ.get("AMESROOM_WAN_BLOB_STORE_ID",""))!="98bf96a57eb6a75a43c5bd8fc00c73a11a55a4ca1daa0a74f6fb83eea3897ad0"
        or os.environ.get("DATABASE_URL_UNPOOLED")!=os.environ.get("AMESROOM_ECONOMY_DATABASE_URL_UNPOOLED")
        or os.environ.get("BLOB_READ_WRITE_TOKEN")!=os.environ.get("AMESROOM_WAN_BLOB_READ_WRITE_TOKEN")):
        report("guard_rejected"); return
    evidence={}
    token=None
    standalone=None
    stage="durable_guard"
    try:
        with psycopg.connect(os.environ["DATABASE_URL_UNPOOLED"],connect_timeout=8) as db:
            jobs=db.execute("SELECT provider_job FROM sf_accepted_media WHERE profile=%s AND project='_quick'",(PROFILE,)).fetchall()
            assert len(jobs)==1 and jobs[0][0].startswith("wavespeed:")
            accepted=jobs[0][0].removeprefix("wavespeed:")
            assert db.execute("SELECT count(*),sum(usd) FROM sf_media_budget").fetchone()==(1,Decimal("0.05"))
            assert db.execute("SELECT stage FROM sf_economy_smoke WHERE run=%s",(RUN,)).fetchone()[0] in ("submit_once","recovered")
        stage="synthetic_session"
        ws=Workspace()
        try:
            with ws.transaction() as w:
                auth=w.app.state.auth_db
                user=auth.get_user_by_email(EMAIL)
                assert user and user["email"]==EMAIL
                token=auth.create_session(user["id"],invited=True)
        finally: ws.close()
        standalone=CloudStudio()
        root=f"/api/profiles/{PROFILE}"
        with TestClient(standalone,base_url=os.environ["SCENEFORGE_BASE_URL"],raise_server_exceptions=False) as client:
            client.headers["Authorization"]="Bearer "+token
            def req(method,path,expected=200,**kwargs):
                r=client.request(method,path,**kwargs)
                if r.status_code!=expected:
                    evidence["http_failure"]=r.status_code
                    raise RuntimeError("unexpected API response")
                return r
            try:
                stage="job_snapshot"
                assert req("GET","/api/auth/me").json()["user"]["email"]==EMAIL
                job=req("GET",root+"/projects/_quick/job").json()
                evidence["job_status"]=job["status"]
                matched=[(i,x) for i,x in enumerate(job["submissions"]) if x.get("provider")=="WaveSpeed" and x.get("job_id")==accepted and x.get("model")==MODEL]
                assert len(matched)==1
                i,receipt=matched[0]
                item=root+f"/projects/_quick/job/{job['id']}/submissions/{i}"
                stage="provider_status"
                status=req("GET",item).json()["status"]
                evidence["provider_status"]=status
                report("provider_status",**evidence)
                if status!="completed": return
                stage="restore"
                if not receipt.get("restored"):
                    req("POST", item+"/restore")
                stage="results"
                result=req("GET",root+"/quick-generate/results").json()
                clips=result["clips"]
                assert len(clips)==1 and clips[0]["model"]==MODEL
                clip=clips[0]
                evidence["clip"]={k:clip.get(k) for k in ("file","model","output_size","duration_s","seconds","cost_usd","confirmed_usd","charged_usd")}
                history=req("GET",root+"/cost-history",params={"slug":"_quick"}).json()
                evidence["cost_rows"]=[{k:r[k] for k in ("model","status","usd")} for r in history["rows"]]
                assert len(history["rows"])==1 and history["rows"][0]["status"]=="confirmed" and Decimal(str(history["total_usd"]))==Decimal(".05")
                stage="persistence"
                path=f"{PROFILE}/projects/_quick/{clip['file']}"
                with psycopg.connect(os.environ["DATABASE_URL_UNPOOLED"],connect_timeout=8) as db:
                    evidence["private_blob_record"]=db.execute("SELECT blob IS NOT NULL FROM sf_files WHERE path=%s",(path,)).fetchone()[0]
                    ledger=db.execute("SELECT count(*),sum(usd),count(*) FILTER (WHERE pending) FROM sf_media_budget").fetchone()
                    evidence["ledger"]={"count":ledger[0],"usd":float(ledger[1]),"pending":ledger[2]}
                    assert ledger==(1,Decimal(".05"),0) and evidence["private_blob_record"]
                stage="fresh_media"
                separate=CloudStudio()
                try:
                    with TestClient(separate,base_url=os.environ["SCENEFORGE_BASE_URL"],raise_server_exceptions=False) as fresh:
                        media=root+"/media/projects/_quick/"+clip["file"]
                        evidence["anonymous_media_status"]=fresh.get(media).status_code
                        assert evidence["anonymous_media_status"] in (401,403,404)
                        fresh.headers["Authorization"]="Bearer "+token
                        r=fresh.get(media)
                        assert r.status_code==200 and r.headers.get("content-type","").startswith("video/") and len(r.content)>0
                        evidence["video_bytes"]=len(r.content)
                        evidence["video_sha256"]=hashlib.sha256(r.content).hexdigest()
                finally:
                    separate.workspace.close(); separate.shell.cleanup()
                evidence["budget_after"]=req("GET","/api/beta-budget").json()
                assert evidence["budget_after"]["remaining"]==0
                with psycopg.connect(os.environ["DATABASE_URL_UNPOOLED"],connect_timeout=8) as db:
                    from psycopg.types.json import Jsonb
                    db.execute("UPDATE sf_economy_smoke SET stage='recovered', evidence=evidence||%s,updated=now() WHERE run=%s",(Jsonb(evidence),RUN))
                report("recovered",**evidence)
            finally:
                client.post("/api/auth/logout")
    except Exception as exc:
        report("stopped",failed_step=stage,error_type=type(exc).__name__,**evidence)
    finally:
        if standalone:
            standalone.workspace.close(); standalone.shell.cleanup()
        if token:
            ws=Workspace()
            try:
                with ws.transaction() as w: w.app.state.auth_db.revoke_session(token)
            finally: ws.close()

def create_diagnostic_app():
    os.environ["SCENEFORGE_BETA_USD"]="0.05"
    os.environ["SCENEFORGE_ECONOMY_PROVIDER_MONTHLY_USD"]="10"
    app=create_container_app()
    run()
    return app
