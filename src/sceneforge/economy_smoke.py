"""One-run, isolated preview-only live smoke. Never merge this deployment harness."""
import hashlib
import io
import json
import os
import secrets
import threading
from decimal import Decimal

import psycopg
from psycopg.types.json import Jsonb
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from sceneforge.server import create_container_app
from sceneforge.server.cloud import CloudStudio, Workspace

RUN = 'economy-studio-20261230-v2'
MODEL = 'wan-2.2-5b-economy'
EMAIL = 'economy-smoke-v2@amesroom.invalid'
CAP = Decimal('0.05')
# Hashes of the specifically approved preview resource identifiers, not credentials.
EXPECTED_NEON = 'd24608f2da8ce4f2211025b27f35d26b6b88e37f5d685fd19e89bb9fac8c0f1e'
EXPECTED_BLOB = '98bf96a57eb6a75a43c5bd8fc00c73a11a55a4ca1daa0a74f6fb83eea3897ad0'


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


def record(stage, evidence):
    with psycopg.connect(os.environ['DATABASE_URL_UNPOOLED'], connect_timeout=8) as db:
        db.execute('UPDATE sf_economy_smoke SET stage=%s, evidence=%s, updated=now() WHERE run=%s',
                   (stage, Jsonb(evidence), RUN))
    print('AMESROOM_SMOKE ' + json.dumps({'stage': stage, **evidence}, sort_keys=True), flush=True)


def run_once():
    evidence = {}
    stage = 'guard'
    auth = None
    client = None
    standalone = None
    # Defense in depth: never target another deployment environment or resource.
    if (os.environ.get('VERCEL_ENV') != 'preview' or
        os.environ.get('SCENEFORGE_WAN_ECONOMY') != '1' or
        os.environ.get('SCENEFORGE_PRIVATE_BETA') != '1' or
        digest(os.environ.get('AMESROOM_ECONOMY_NEON_PROJECT_ID','')) != EXPECTED_NEON or
        digest(os.environ.get('AMESROOM_WAN_BLOB_STORE_ID','')) != EXPECTED_BLOB or
        os.environ.get('DATABASE_URL_UNPOOLED') != os.environ.get('AMESROOM_ECONOMY_DATABASE_URL_UNPOOLED') or
        os.environ.get('BLOB_READ_WRITE_TOKEN') != os.environ.get('AMESROOM_WAN_BLOB_READ_WRITE_TOKEN')):
        print('AMESROOM_SMOKE isolated resource guard rejected', flush=True)
        return
    try:
        with psycopg.connect(os.environ['DATABASE_URL_UNPOOLED'], connect_timeout=8) as db:
            db.execute('CREATE TABLE IF NOT EXISTS sf_economy_smoke (run text PRIMARY KEY, stage text NOT NULL, evidence jsonb NOT NULL, updated timestamptz NOT NULL DEFAULT now())')
            prior = db.execute("SELECT stage,evidence FROM sf_economy_smoke WHERE run=%s", ('economy-studio-20261230-v1',)).fetchone()
            if not prior or prior[0] != 'stopped' or prior[1].get('failed_step') != 'catalog' or prior[1].get('budget_before',{}).get('unavailable') is not True:
                print('AMESROOM_SMOKE previous run state not safely retryable', flush=True)
                return
            if db.execute("SELECT to_regclass('sf_media_budget') IS NOT NULL").fetchone()[0] and db.execute("SELECT count(*) FROM sf_media_budget").fetchone()[0]:
                print('AMESROOM_SMOKE preexisting budget reservation; no retry', flush=True)
                return
            if db.execute("SELECT count(*) FROM sf_accepted_media").fetchone()[0]:
                print('AMESROOM_SMOKE preexisting accepted job; no retry', flush=True)
                return
            if not db.execute('INSERT INTO sf_economy_smoke(run,stage,evidence) VALUES (%s,%s,%s) ON CONFLICT DO NOTHING RETURNING run', (RUN, 'claimed', Jsonb({}))).fetchone():
                return
        # The claim is now durable. No automatic retry, even on crash or ambiguous provider acceptance.
        workspace = Workspace()
        try:
            with workspace.transaction() as ws:
                invitation = ws.app.state.auth_db.invite(EMAIL)
        finally:
            workspace.close()
        password = secrets.token_urlsafe(32)
        base = os.environ['SCENEFORGE_BASE_URL']
        standalone = CloudStudio()
        client = TestClient(standalone, base_url=base, raise_server_exceptions=False)
        stage = 'signup'
        def req(method, path, expected=200, **kwargs):
            r = client.request(method, path, **kwargs)
            if r.status_code != expected:
                evidence['http_failure'] = {'stage': stage, 'status': r.status_code}
                try:
                    err = r.json().get('error') or r.json().get('detail') or {}
                    if isinstance(err, dict) and isinstance(err.get('code'), str):
                        evidence['http_failure']['code'] = err['code'][:60]
                except (ValueError, AttributeError):
                    pass
                raise RuntimeError('Unexpected API status')
            return r
        assert req('GET','/api/ready').json()['ready'] is True
        signup = req('POST','/api/auth/signup',json={'email':EMAIL,'password':password,'name':'Economy QA','invite':invitation}).json()
        client.headers['Authorization'] = 'Bearer ' + signup['token']
        req('POST','/api/auth/logout')
        client.headers.pop('Authorization')
        stage = 'login'
        auth = req('POST','/api/auth/login',json={'email':EMAIL,'password':password}).json()['token']
        client.headers['Authorization'] = 'Bearer ' + auth
        assert req('GET','/api/auth/me').json()['user']['email'] == EMAIL
        evidence['signup_login']='passed'
        stage = 'profile'
        profile = req('POST','/api/profiles',201,json={'name':'Economy QA Smoke 20261230 v2'}).json()['slug']
        evidence['profile']=profile
        root=f'/api/profiles/{profile}'
        stage = 'catalog'
        catalog = req('GET','/api/models?refresh=true').json()
        for key in (MODEL,'seedance-mini-720p'):
            model=catalog.get(key,{})
            evidence[key]={'available': bool(model and not model.get('preview_reason') and model.get('estimates')), 'estimates':model.get('estimates',{}), 'preview_reason':model.get('preview_reason')}
        assert evidence[MODEL]['available']
        assert catalog[MODEL]['durations']==[5] and catalog[MODEL]['aspect_ratios']==['9:16']
        balance=req('GET','/api/beta-budget').json()
        evidence['budget_before']=balance
        assert not balance.get('unavailable') and Decimal(str(balance['remaining'])) >= CAP
        # Fictional artwork, no customer data, generated offline without provider charge.
        im=Image.new('RGB',(720,1280),'#ddd4bf'); d=ImageDraw.Draw(im)
        d.rectangle((0,900,720,1280), fill='#b6a891'); d.ellipse((135,920,585,1010),fill='#948772')
        d.rounded_rectangle((247,365,473,960), radius=30, fill='#436f68', outline='#2c4e48',width=6)
        d.rectangle((292,285,428,373), fill='#a79167'); d.rectangle((270,585,450,790),fill='#eee1c7')
        d.text((315,650),'NILA',fill='#2c4e48',font_size=26)
        buf=io.BytesIO(); im.save(buf,format='PNG'); frame=buf.getvalue()
        payload={'model':MODEL,'mode':'video','options':'1','aspect':'9:16','seconds':'5','prompt':'A slow controlled dolly-in on a stationary teal skincare bottle on a warm studio plinth. Keep the bottle and label stable; subtle moving light, no extra objects. Silent.','use_character':'false','use_style':'false','use_direction':'false'}
        def upload(): return {'file':('economy-qa-bottle.png',frame,'image/png')}
        stage='incompatible_format'
        req('POST',root+'/quick-generate/estimate',400,data={**payload,'aspect':'16:9'},files=upload())
        evidence['landscape_rejected']=True
        stage='estimate'
        q=req('POST',root+'/quick-generate/estimate',data=payload,files=upload()).json()
        cost=Decimal(str(q['cost_usd']))
        evidence['quote_usd']=float(cost)
        assert Decimal('0') < cost <= CAP and len(q['rows'])==1
        row=q['rows'][0]; assert row['models']==[MODEL] and row['seconds']==5 and q['frame_role']=='start' and q['aspect']=='9:16'
        assert q['confirmation'] and not q['beta'].get('unavailable') and Decimal(str(q['beta']['remaining']))>=cost
        record('quoted',evidence)
        stage='submit_once'
        # A durable claim already exists. Never resubmit, even after a timeout.
        record(stage,evidence)
        req('POST',root+'/quick-generate',202,data={**payload,'confirmation':q['confirmation']},files=upload())
        stage='results'
        result=req('GET',root+'/quick-generate/results').json()
        evidence['job_status']=(result.get('job') or {}).get('status')
        clips=result.get('clips',[])
        evidence['completed_clips']=len(clips)
        assert len(clips)==1 and clips[0]['model']==MODEL
        clip=clips[0]
        evidence['clip']={k:clip.get(k) for k in ('id','file','model','output_size','duration_s','seconds','cost_usd','confirmed_usd','charged_usd')}
        stage='receipt'
        history=req('GET',root+'/cost-history',params={'slug':'_quick'}).json()
        evidence['cost_totals']=history['totals']
        evidence['cost_rows']=[{k:r[k] for k in ('model','status','usd')} for r in history['rows']]
        assert len(history['rows'])==1 and history['rows'][0]['model']==MODEL
        assert Decimal(str(history['total_usd']))<=CAP
        path=f'{profile}/projects/_quick/{clip["file"]}'
        stage='persistence'
        with psycopg.connect(os.environ['DATABASE_URL_UNPOOLED'],connect_timeout=8) as db:
            row=db.execute('SELECT blob IS NOT NULL FROM sf_files WHERE path=%s',(path,)).fetchone()
            evidence['private_blob_record']=bool(row and row[0])
            count=db.execute('SELECT count(*) FROM sf_accepted_media WHERE profile=%s AND project=%s',(profile,'_quick')).fetchone()[0]
            evidence['accepted_provider_jobs']=count
        assert evidence['private_blob_record'] and count==1
        # New cache/instance: verify database+Blob restoration and access control.
        separate=CloudStudio()
        try:
            with TestClient(separate,base_url=base,raise_server_exceptions=False) as fresh:
                media=f'{root}/media/projects/_quick/{clip["file"]}'
                evidence['anonymous_media_status']=fresh.get(media).status_code
                assert evidence['anonymous_media_status'] in (401,403,404)
                fresh.headers['Authorization']='Bearer '+auth
                r=fresh.get(media)
                assert r.status_code==200 and r.headers.get('content-type','').startswith('video/') and len(r.content)>0
                evidence['video_bytes']=len(r.content); evidence['video_sha256']=hashlib.sha256(r.content).hexdigest()
                assert len(fresh.get(root+'/quick-generate/results').json()['clips'])==1
                evidence['fresh_instance_playback']='media retrieved'
        finally:
            separate.workspace.close(); separate.shell.cleanup()
        evidence['budget_after']=req('GET','/api/beta-budget').json()
        # A confirmed billing receipt—not an estimate—is required for a full pass.
        assert history['rows'][0]['status']=='confirmed' and Decimal(str(history['rows'][0]['usd']))==cost
        record('passed',evidence)
    except Exception as exc:
        evidence['failed_step']=stage; evidence['error_type']=type(exc).__name__
        try: record('stopped',evidence)
        except Exception: print('AMESROOM_SMOKE stopped; evidence could not be persisted',flush=True)
    finally:
        if client is not None:
            try:
                if auth: client.post('/api/auth/logout')
            except Exception: pass
            client.close()
        if standalone is not None:
            standalone.workspace.close(); standalone.shell.cleanup()


def create_qa_app():
    app=create_container_app()
    threading.Thread(target=run_once,daemon=True,name='economy-one-shot-qa').start()
    return app
