"""Read-only diagnostic on the approved, isolated preview. No generation."""
import hashlib
import json
import os
import threading
import httpx
import psycopg
from sceneforge.server import create_container_app
from sceneforge.beta_budget import _ledger, _provider_remaining, limit


def run():
    def digest(s): return hashlib.sha256(s.encode()).hexdigest()
    if (os.environ.get('VERCEL_ENV')!='preview' or os.environ.get('SCENEFORGE_WAN_ECONOMY')!='1'
        or digest(os.environ.get('AMESROOM_ECONOMY_NEON_PROJECT_ID',''))!='d24608f2da8ce4f2211025b27f35d26b6b88e37f5d685fd19e89bb9fac8c0f1e'
        or digest(os.environ.get('AMESROOM_WAN_BLOB_STORE_ID',''))!='98bf96a57eb6a75a43c5bd8fc00c73a11a55a4ca1daa0a74f6fb83eea3897ad0'
        or os.environ.get('DATABASE_URL_UNPOOLED')!=os.environ.get('AMESROOM_ECONOMY_DATABASE_URL_UNPOOLED')
        or os.environ.get('BLOB_READ_WRITE_TOKEN')!=os.environ.get('AMESROOM_WAN_BLOB_READ_WRITE_TOKEN')):
        print('AMESROOM_BUDGET_DIAGNOSTIC isolation guard rejected',flush=True); return
    report={'cap':limit(),'monthly_setting': 'SCENEFORGE_BETA_MONTHLY_USD' in os.environ}
    try:
        key=os.environ['SCENEFORGE_BETA_OPENROUTER_KEY']
        response=httpx.get('https://openrouter.ai/api/v1/key',headers={'Authorization':f'Bearer {key}'},timeout=10)
        report['key_status']=response.status_code
        if response.status_code==200:
            data=response.json()['data']
            # Only numeric/boolean known metadata; never output the key or provider label.
            for name in ('limit','limit_remaining','limit_reset','is_management_key','is_provisioning_key'):
                if name in data:
                    v=data[name]
                    report[name]=v if v is None or type(v) in (int,float,bool) or (name=='limit_reset' and v in ('daily','weekly','monthly')) else 'unexpected_type_or_value'
            try: report['provider_check_remaining']=_provider_remaining(key,limit())
            except Exception as exc: report['provider_check_error']=type(exc).__name__
    except Exception as exc: report['provider_request_error']=type(exc).__name__
    try:
        with psycopg.connect(os.environ['DATABASE_URL_UNPOOLED'],connect_timeout=5) as db:
            table=db.execute("SELECT to_regclass('sf_media_budget') IS NOT NULL").fetchone()[0]
            report['ledger_table_exists']=bool(table)
            if table:
                row=db.execute('SELECT count(*),coalesce(sum(usd),0),count(*) FILTER (WHERE pending) FROM sf_media_budget').fetchone()
                report['ledger_rows']=row[0]; report['ledger_total']=float(row[1]);report['ledger_pending']=row[2]
            report['smoke']=[{'run':r[0],'stage':r[1],'evidence':r[2]} for r in db.execute("SELECT run,stage,evidence FROM sf_economy_smoke ORDER BY updated").fetchall()]
            report['accepted_jobs']=db.execute("SELECT count(*) FROM sf_accepted_media WHERE profile=%s",('economy-qa-smoke-20261230-v2',)).fetchone()[0]
            report['video_blob_records']=db.execute("SELECT count(*) FROM sf_files WHERE path LIKE %s AND blob IS NOT NULL",('economy-qa-smoke-20261230-v2/%.mp4',)).fetchone()[0]
    except Exception as exc: report['ledger_read_error']=type(exc).__name__
    print('AMESROOM_BUDGET_DIAGNOSTIC '+json.dumps(report,sort_keys=True),flush=True)


def create_diagnostic_app():
    app=create_container_app()
    run()
    return app
