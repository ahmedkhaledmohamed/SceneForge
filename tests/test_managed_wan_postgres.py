"""A disposable loopback PostgreSQL service, no network providers or production storage."""
from concurrent.futures import ThreadPoolExecutor
import os
from uuid import uuid4
from urllib.parse import urlsplit

import pytest
from sceneforge import beta_budget, managed_wan


def test_real_shared_and_per_account_ledger(monkeypatch):
    dsn=os.getenv("AMESROOM_TEST_WAN_DB")
    if not dsn:
        pytest.skip("Requires the disposable PostgreSQL CI service.")
    parsed=urlsplit(dsn)
    assert parsed.hostname in ("127.0.0.1","localhost") and parsed.path=="/managed_wan_ci"
    for key,value in {
        "DATABASE_URL_UNPOOLED":dsn,"VERCEL_ENV":"production",
        "SCENEFORGE_PRIVATE_BETA":"1","SCENEFORGE_CLOUD":"1",
        "SCENEFORGE_WAN_MANAGED_PILOT":"1","SCENEFORGE_BETA_MONTHLY_USD":"1",
        "SCENEFORGE_BETA_OPENROUTER_KEY":"synthetic-not-a-provider-key",
    }.items():
        monkeypatch.setenv(key,value)
    monkeypatch.delenv("SCENEFORGE_WAN_PILOT_USER_IDS",raising=False)
    qa="qa-"+uuid4().hex
    other="qa-"+uuid4().hex
    managed_wan.set_cap(qa,5,"synthetic-operator")
    managed_wan.set_cap(other,10,"synthetic-operator")
    assert managed_wan.allowed(qa)
    def reserve(actor):
        hold=uuid4()
        try:
            beta_budget._ledger(1,reservation=hold,amount=.05,available=1,managed=True,wan_actor=actor)
            return hold
        except ValueError:
            return None
    # Two concurrent attempts at one remaining 5-cent allowance. The shared
    # advisory lock must serialize the cap check and the linked inserts.
    with ThreadPoolExecutor(max_workers=2) as pool:
        holds=list(pool.map(reserve,[qa,qa]))
    accepted=[h for h in holds if h]
    assert len(accepted)==1
    assert managed_wan.account_usage()[qa]=={"cap_cents":5,"confirmed_usd":0,"reserved_usd":.05}
    assert reserve("unknown") is None
    assert reserve(other) is not None
    beta_budget._ledger(1,reservation=accepted[0],amount=.05,settle=True)
    assert managed_wan.account_usage()[qa]=={"cap_cents":5,"confirmed_usd":.05,"reserved_usd":0}
    assert reserve(qa) is None
    managed_wan.set_cap(other,0,"synthetic-operator")
    assert not managed_wan.allowed(other)
    assert reserve(other) is None
    assert managed_wan.account_usage()[other]["reserved_usd"]==.05
    # Shared budget remains authoritative even if a grant has room.
    managed_wan.set_cap(qa,100,"synthetic-operator")
    with pytest.raises(ValueError,match="remaining beta budget"):
        beta_budget._ledger(.10,reservation=uuid4(),amount=.05,available=1,managed=True,wan_actor=qa)
