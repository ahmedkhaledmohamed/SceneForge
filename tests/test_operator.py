"""Synthetic users; private account administration never calls a provider."""
from urllib.parse import urlsplit, parse_qs
from unittest.mock import patch, MagicMock
from decimal import Decimal
import os

import pytest
from fastapi.testclient import TestClient
from sceneforge import config, beta_budget, managed_wan
from sceneforge.server import create_app

ENV = {"VERCEL_ENV":"production","SCENEFORGE_PRIVATE_BETA":"1","SCENEFORGE_CLOUD":"1",
       "SCENEFORGE_BASE_URL":"https://test.example"}

@pytest.fixture
def studio(tmp_path,monkeypatch):
    for key in ("SCENEFORGE_OPERATOR_USER_IDS","SCENEFORGE_WAN_MANAGED_PILOT",
                "SCENEFORGE_WAN_PILOT_USER_IDS","SCENEFORGE_WAN_PRODUCTION_PILOT"):
        monkeypatch.delenv(key,raising=False)
    for key,value in ENV.items():
        monkeypatch.setenv(key,value)
    app=create_app(tmp_path)
    auth=app.state.auth_db
    def account(name):
        email=name+"@example.test"
        user=auth.accept_invite(email,auth.invite(email),name,"synthetic-password")
        return user, auth.create_session(user["id"],invited=True)
    op, first=account("operator")
    tester,second=account("tester")
    with TestClient(app,base_url=ENV["SCENEFORGE_BASE_URL"]) as client, patch.object(beta_budget,"balance",return_value=None):
        yield client,auth,op,first,tester,second

def bearer(token):
    return {"Authorization":"Bearer "+token}

def test_default_deny_and_immutable_identity(studio,monkeypatch):
    c,_,op,first,_,second=studio
    assert c.get("/api/operator/accounts").status_code==401
    assert c.get("/api/operator/status",headers=bearer(first)).json()=={"user_id":op["id"],"allowed":False}
    assert c.get("/api/operator/accounts",headers=bearer(first)).status_code==403
    monkeypatch.setenv("SCENEFORGE_OPERATOR_USER_IDS",op["email"])
    assert c.get("/api/operator/accounts",headers=bearer(first)).status_code==403
    monkeypatch.setenv("SCENEFORGE_OPERATOR_USER_IDS",op["id"])
    assert c.get("/api/operator/accounts",headers=bearer(first)).status_code==200
    assert c.get("/api/operator/accounts",headers=bearer(second)).status_code==403
    for path,payload in [("invite",{"email":"new@example.test"}),("revoke",{"email":op["email"]}),
                         ("wan",{"user_id":op["id"],"cap_cents":5})]:
        assert c.post("/api/operator/"+path,json=payload,headers=bearer(second)).status_code==403
    monkeypatch.setenv("VERCEL_ENV","preview")
    assert c.get("/api/operator/accounts",headers=bearer(first)).status_code==403

def test_invite_claim_reissue_revoke(studio,monkeypatch):
    c,auth,op,first,tester,second=studio
    monkeypatch.setenv("SCENEFORGE_OPERATOR_USER_IDS",op["id"])
    h=bearer(first)
    email="qa@example.test"
    r=c.post("/api/operator/invite",json={"email":email},headers=h)
    assert r.status_code==200 and "no-store" in r.headers["cache-control"]
    old=parse_qs(urlsplit(r.json()["invite_url"]).fragment)["invite"][0]
    assert c.post("/api/operator/invite",json={"email":email},headers=h).status_code==409
    r=c.post("/api/operator/invite",json={"email":email,"replace":True},headers=h)
    new=parse_qs(urlsplit(r.json()["invite_url"]).fragment)["invite"][0]
    assert old!=new and auth.accept_invite(email,old,"QA","synthetic-password") is None
    assert auth.accept_invite(email,new,"QA","synthetic-password")
    assert auth.accept_invite(email,new,"QA","synthetic-password") is None
    r=c.get("/api/operator/accounts",headers=h)
    assert r.status_code==200
    assert {a["email"]:a["status"] for a in r.json()["accounts"]}[email]=="active"
    assert all(secret not in r.text for secret in (old,new,first,second,"password_hash","digest"))
    assert c.post("/api/operator/revoke",json={"email":tester["email"]},headers=h).status_code==400
    assert c.post("/api/operator/revoke",json={"email":op["email"],"confirm":op["email"]},headers=h).status_code==403
    assert c.post("/api/operator/revoke",json={"email":tester["email"],"confirm":tester["email"]},headers=h).status_code==200
    assert c.get("/api/operator/status",headers=bearer(second)).status_code==401
    assert auth.get_user(tester["id"]) is not None
    assert [row[0] for row in auth.conn.execute("SELECT action FROM operator_audit ORDER BY id")]==["invite","invite","revoke"]

def test_grant_requires_managed_mode_active_account_and_confirmation(studio,monkeypatch):
    c,_,op,first,tester,_=studio
    monkeypatch.setenv("SCENEFORGE_OPERATOR_USER_IDS",op["id"])
    h=bearer(first)
    payload={"user_id":tester["id"],"confirm":tester["id"],"cap_cents":5}
    with patch.object(managed_wan,"set_cap") as grant:
        assert c.post("/api/operator/wan",json=payload,headers=h).status_code==409
        monkeypatch.setenv("SCENEFORGE_WAN_MANAGED_PILOT","1")
        assert c.post("/api/operator/wan",json={**payload,"user_id":"unknown","confirm":"unknown"},headers=h).status_code==404
        assert c.post("/api/operator/wan",json={**payload,"confirm":"wrong"},headers=h).status_code==400
        assert c.post("/api/operator/wan",json=payload,headers=h).status_code==200
        grant.assert_called_once_with(tester["id"],5,op["id"])
        monkeypatch.setenv("SCENEFORGE_WAN_PILOT_USER_IDS",tester["id"])
        assert c.post("/api/operator/wan",json=payload,headers=h).status_code==409

def test_managed_gate_fail_closed(monkeypatch):
    env={**ENV,"SCENEFORGE_WAN_MANAGED_PILOT":"1","SCENEFORGE_WAN_PRODUCTION_PILOT":"1",
         "SCENEFORGE_BETA_MEDIA_ROUTES":f"{config.WAVESPEED_WAN_KEY}@{config.WAVESPEED_WAN}/720p#1"}
    with patch.dict(os.environ,env,clear=True):
        assert config.economy_production_enabled()
        assert not config.economy_actor_allowed()
        token=config.economy_actor.set("test")
        try:
            with patch.object(managed_wan,"allowed",return_value=True):
                assert config.economy_actor_allowed()
                monkeypatch.setenv("SCENEFORGE_WAN_PILOT_USER_IDS","test")
                assert not config.economy_production_enabled()
            monkeypatch.delenv("SCENEFORGE_WAN_PILOT_USER_IDS")
            with patch.object(managed_wan,"_connect",side_effect=RuntimeError):
                assert not config.economy_actor_allowed()
        finally:
            config.economy_actor.reset(token)

def test_cap_includes_pending_and_cent_precision():
    with patch.object(managed_wan,"configured",return_value=True):
        for used,denied in [("0.05",False),("0.06",True)]:
            db=MagicMock()
            db.execute.side_effect=[MagicMock(**{"fetchone.return_value":(True,)}),
                                    MagicMock(**{"fetchone.return_value":(10,)}),
                                    MagicMock(**{"fetchone.return_value":(Decimal(used),)})]
            if denied:
                with pytest.raises(ValueError,match="account Wan allowance"):
                    managed_wan.check_hold(db,"test",0.05,True)
            else:
                managed_wan.check_hold(db,"test",0.05,True)
            assert "b.pending" in db.execute.call_args.args[0]
    with patch.object(managed_wan,"configured",return_value=True),patch.object(beta_budget,"limit",return_value=1),patch.object(managed_wan,"_connect") as connect:
        for bad in (None,True,-1,101,0.5,"5"):
            with pytest.raises(ValueError):
                managed_wan.set_cap("qa",bad,"operator")
        connect.assert_not_called()

def test_shared_hold_and_actor_link_are_same_transaction(monkeypatch):
    import sys
    from types import SimpleNamespace
    from uuid import uuid4
    db=MagicMock()
    db.__enter__.return_value=db
    def query(sql,params=None):
        result=MagicMock()
        if "coalesce(sum(usd)" in sql:
            result.fetchone.return_value=(Decimal("0"),Decimal("0"))
        return result
    db.execute.side_effect=query
    monkeypatch.setitem(sys.modules,"psycopg",SimpleNamespace(connect=lambda *a,**k:db))
    monkeypatch.setenv("DATABASE_URL_UNPOOLED","synthetic")
    hold=uuid4()
    with patch.object(managed_wan,"check_hold") as check,patch.object(managed_wan,"record_hold") as record:
        beta_budget._ledger(1,reservation=hold,amount=.05,available=1,managed=True,wan_actor="qa")
        check.assert_called_once_with(db,"qa",.05,beta_budget._monthly())
        record.assert_called_once_with(db,hold,"qa")
        assert any("INSERT INTO sf_media_budget" in call.args[0] for call in db.execute.call_args_list)
    db.reset_mock()
    with patch.object(managed_wan,"check_hold",side_effect=ValueError("denied")),patch.object(managed_wan,"record_hold") as record:
        with pytest.raises(ValueError):
            beta_budget._ledger(1,reservation=hold,amount=.05,available=1,managed=True,wan_actor="qa")
        record.assert_not_called()
        assert not any("INSERT INTO sf_media_budget" in call.args[0] for call in db.execute.call_args_list)
