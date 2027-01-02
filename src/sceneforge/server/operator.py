"""Operator controls, fail closed outside production private beta."""
import os
import re

from fastapi import APIRouter, HTTPException, Request, Response
from .. import beta_budget, config, managed_wan


def operator_ids():
    if (os.getenv("SCENEFORGE_PRIVATE_BETA") != "1" or os.getenv("SCENEFORGE_CLOUD") != "1"
            or os.getenv("VERCEL_ENV") != "production"):
        return frozenset()
    return frozenset(os.getenv("SCENEFORGE_OPERATOR_USER_IDS", "").split())


def error(status, message):
    return HTTPException(status, detail={"code": "operator", "message": message})


def _email(value):
    if not isinstance(value, str):
        raise error(400, "Enter an email address.")
    email = value.strip().lower()
    if len(email) > 254 or not re.fullmatch(r"[^\s@<>/]+@[^\s@<>/]+\.[^\s@<>/]+", email):
        raise error(400, "Enter a valid email address.")
    return email


def make_operator_router(auth_db, base_url):
    router = APIRouter()

    def require(request, response):
        response.headers["Cache-Control"] = "no-store"
        actor = request.state.user["id"]
        if actor not in operator_ids():
            raise error(403, "Operator access is not enabled for this account.")
        return actor

    @router.get("/status")
    def status(request: Request, response: Response):
        response.headers["Cache-Control"] = "no-store"
        uid = request.state.user["id"]
        return {"user_id": uid, "allowed": uid in operator_ids()}

    @router.get("/accounts")
    def accounts(request: Request, response: Response):
        require(request, response)
        managed = managed_wan.configured()
        try:
            usage = managed_wan.account_usage() if managed else {}
        except Exception:
            raise error(503, "Account allowance data is unavailable.") from None
        result = []
        for account in auth_db.list_beta_accounts():
            uid = account["user_id"]
            policy = usage.get(uid, {"cap_cents":0,"confirmed_usd":0,"reserved_usd":0})
            enabled = (account["status"] == "active" and config.economy_production_enabled()
                       and (policy["cap_cents"] > 0 if managed else uid in config.economy_pilot_accounts()))
            result.append({**account,"operator":uid in operator_ids(),"wan_enabled":enabled,
                           "wan":policy if managed else None})
        return {"accounts":result,"managed_wan":managed,"wan_route_enabled":config.economy_production_enabled(),
                "shared_budget":beta_budget.balance()}

    @router.post("/invite")
    def invite(request: Request, response: Response, payload: dict):
        operator = require(request, response)
        email = _email(payload.get("email"))
        try:
            token = auth_db.invite(email, operator_id=operator, replace=payload.get("replace") is True)
        except ValueError:
            raise error(409, "Email already invited or registered. Reissue only a pending invitation.") from None
        return {"email":email,"invite_url":f"{base_url}/login#invite={token}","expires_hours":48}

    @router.post("/revoke")
    def revoke(request: Request, response: Response, payload: dict):
        operator = require(request,response)
        email = _email(payload.get("email"))
        if payload.get("confirm") != email:
            raise error(400,"Confirm the exact account email.")
        account = next((a for a in auth_db.list_beta_accounts() if a["email"] == email),None)
        if not account or account["status"] == "revoked":
            raise error(404,"No active invitation or account found.")
        uid = account["user_id"]
        if uid in operator_ids():
            raise error(403,"Operator accounts cannot be revoked here.")
        if uid and managed_wan.configured():
            try:
                managed_wan.set_cap(uid,0,operator)
            except Exception:
                raise error(503,"Could not disable the managed allowance. Retry or disable Wan globally.") from None
        if not auth_db.revoke_invite(email,operator_id=operator):
            raise error(404,"No active invitation or account found.")
        return {"ok":True}

    @router.post("/wan")
    def set_wan(request: Request,response: Response,payload:dict):
        operator = require(request,response)
        if not managed_wan.configured():
            raise error(409,"Managed Wan must first be configured by the deployment owner.")
        uid = payload.get("user_id")
        if not isinstance(uid,str) or not any(a["user_id"] == uid and a["status"]=="active"
                                              for a in auth_db.list_beta_accounts()):
            raise error(404,"Select an active invited account.")
        if payload.get("confirm") != uid:
            raise error(400,"Confirm the exact account.")
        try:
            managed_wan.set_cap(uid,payload.get("cap_cents"),operator)
        except ValueError as exc:
            raise error(400,str(exc)) from None
        except Exception:
            raise error(503,"Could not update the allowance.") from None
        return {"ok":True}

    return router
