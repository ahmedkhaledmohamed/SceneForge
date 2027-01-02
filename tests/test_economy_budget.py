"""Offline checks for the independent Economy pilot spending ceilings."""
import os
import unittest
from unittest.mock import Mock, patch

from sceneforge import beta_budget as budget, config

ENV = {
    "VERCEL_ENV": "preview", "SCENEFORGE_PRIVATE_BETA": "1",
    "SCENEFORGE_CLOUD": "1", "SCENEFORGE_WAN_ECONOMY": "1",
    "SCENEFORGE_BETA_MEDIA_ROUTES":
        f"{config.WAVESPEED_WAN_KEY}@{config.WAVESPEED_WAN}/720p#1",
    "SCENEFORGE_ECONOMY_PROVIDER_MONTHLY_USD": "10",
    "SCENEFORGE_BETA_USD": "0.05",
    "SCENEFORGE_BETA_OPENROUTER_KEY": "synthetic-key",
    "DATABASE_URL_UNPOOLED": "synthetic-preview-db",
    "AMESROOM_ECONOMY_DATABASE_URL_UNPOOLED": "synthetic-preview-db",
    "BLOB_READ_WRITE_TOKEN": "synthetic-preview-blob",
    "AMESROOM_WAN_BLOB_READ_WRITE_TOKEN": "synthetic-preview-blob",
}
META = {"limit": 10, "limit_remaining": 10, "limit_reset": "monthly",
        "is_management_key": False, "is_provisioning_key": False}


class EconomyBudgetTests(unittest.TestCase):
    def provider(self, data):
        response = Mock()
        response.raise_for_status.return_value.json.return_value = {"data": data}
        return patch.object(budget.httpx, "get", return_value=response)

    def test_independent_ceiling_and_durable_allowance(self):
        with patch.dict(os.environ, ENV, clear=True), self.provider(META):
            self.assertEqual(budget._provider_remaining("synthetic-key", .05), 10)
            with patch.object(budget, "_ledger", return_value={"limit": .05, "remaining": .05, "pending": 0}) as ledger:
                self.assertEqual(budget.balance()["remaining"], .05)
                ledger.assert_called_once_with(.05, available=10)
            with patch.object(budget, "_ledger", return_value={"limit": .05, "remaining": 0, "pending": .05}):
                self.assertEqual(budget.balance()["remaining"], 0)

    def test_mismatched_provider_limits_fail_closed(self):
        for change in ({"limit": 11}, {"limit": 9, "limit_remaining": 9}, {"limit_reset": None},
                       {"is_management_key": True}, {"is_provisioning_key": True}):
            with self.subTest(change=change), patch.dict(os.environ, ENV, clear=True), self.provider({**META, **change}):
                self.assertTrue(budget.balance()["unavailable"])

    def test_preview_only_and_isolated_storage(self):
        for change in ({"VERCEL_ENV": "production"}, {"SCENEFORGE_WAN_ECONOMY": "0"},
                       {"DATABASE_URL_UNPOOLED": "wrong-db"}, {"BLOB_READ_WRITE_TOKEN": "wrong-blob"},
                       {"SCENEFORGE_BETA_USD": "1.01"}, {"SCENEFORGE_BETA_MONTHLY_USD": "0.05"},
                       {"SCENEFORGE_ECONOMY_PROVIDER_MONTHLY_USD": "11"}):
            with self.subTest(change=change), patch.dict(os.environ, {**ENV, **change}, clear=True), self.provider(META):
                self.assertTrue(budget.balance()["unavailable"])

    def test_legacy_production_contract_unchanged(self):
        env = {**ENV, "VERCEL_ENV": "production"}
        del env["SCENEFORGE_ECONOMY_PROVIDER_MONTHLY_USD"]
        with patch.dict(os.environ, env, clear=True):
            with self.provider(META):
                self.assertTrue(budget.balance()["unavailable"])
            with self.provider({**META, "limit": .05, "limit_remaining": .05, "limit_reset": None}):
                self.assertEqual(budget._provider_remaining("synthetic-key", .05), .05)
