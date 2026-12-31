import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from ledger import Ledger, Rejected, credits_for


class LedgerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "ledger.db"
        self.l = self.open()
        self.l.grant("creator", "month-1", 188)
        self.l.grant("agency", "month-1", 1200)

    def tearDown(self):
        self.l.close()
        self.tmp.cleanup()

    def open(self):
        return Ledger(self.path, 2_000_000, {"wave": 1_000_000, "other": 1_500_000})

    def reserve(self, id="a", account="creator", provider="wave", quote=50_000):
        return self.l.reserve(id, account, provider, quote, 100)

    def test_rounding(self):
        self.assertEqual([credits_for(n) for n in (50_000, 384_000, 480_000)], [5, 39, 48])

    def test_reserve_success_replay(self):
        self.assertTrue(self.reserve(quote=384_000))
        self.assertFalse(self.reserve(quote=384_000))
        self.assertEqual(self.l.balance("creator"), 149)
        self.assertTrue(self.l.settle("a", "success", 380_000, "r1"))
        self.assertFalse(self.l.settle("a", "success", 380_000, "r1"))
        self.assertEqual(self.l.balance("creator"), 149)
        self.assertEqual(self.l.exposure(), 380_000)
        self.assertEqual(self.l.balance("agency"), 1200)

    def test_failure_refunds_credits_not_cost(self):
        self.reserve()
        self.l.settle("a", "failed", 40_000, "r")
        self.assertEqual(self.l.balance("creator"), 188)
        self.assertEqual(self.l.exposure(), 40_000)

    def test_confirmed_no_cost(self):
        self.reserve()
        self.l.settle("a", "failed", 0, "verified-zero")
        self.assertEqual(self.l.exposure(), 0)
        self.assertEqual(self.l.balance("creator"), 188)

    def test_timeout_unknown_cost_and_restart(self):
        self.reserve()
        self.assertEqual(self.l.overdue(101), ["a"])
        with self.assertRaises(Rejected):
            self.l.settle("a", "failed", None, "unknown")
        self.l.close()
        self.l = self.open()
        self.assertEqual(self.l.overdue(101), ["a"])
        self.assertEqual(self.l.exposure(), 50_000)
        self.assertEqual(self.l.balance("creator"), 183)

    def test_idempotent_grant(self):
        self.assertFalse(self.l.grant("creator", "month-1", 188))
        with self.assertRaises(Rejected):
            self.l.grant("creator", "month-1", 189)
        self.assertEqual(self.l.balance("creator"), 188)

    def test_conflicts_and_duplicate_receipt(self):
        self.reserve()
        with self.assertRaises(Rejected):
            self.reserve(account="agency")
        self.reserve("b")
        self.l.settle("a", "success", 50_000, "r")
        with self.assertRaises(Rejected):
            self.l.settle("b", "success", 50_000, "r")
        with self.assertRaises(Rejected):
            self.l.settle("a", "failed", 0, "r")
        self.assertEqual(self.l.exposure(), 100_000)

    def test_caps(self):
        self.reserve(quote=1_000_000)
        with self.assertRaisesRegex(Rejected, "provider cap"):
            self.reserve("b", "agency")
        self.reserve("c", "agency", "other", 1_000_000)
        with self.assertRaisesRegex(Rejected, "global cap"):
            self.reserve("d", "agency", "other")

    def test_insufficient_credit(self):
        self.l.grant("entry", "first", 4)
        with self.assertRaisesRegex(Rejected, "insufficient credits"):
            self.reserve(account="entry")
        self.assertEqual(self.l.exposure(), 0)

    def test_overage_is_recorded_and_quarantined(self):
        self.reserve()
        self.l.settle("a", "success", 480_000, "overage")
        self.assertEqual(self.l.balance("creator"), 183)
        self.assertEqual(self.l.exposure(), 480_000)
        with self.assertRaisesRegex(Rejected, "provider disabled"):
            self.reserve("b")
        self.reserve("c", provider="other")

    def test_concurrency(self):
        self.l.grant("small", "first", 5)
        def work(i):
            l = self.open()
            try:
                return l.reserve(str(i), "small", "wave", 50_000, 100)
            except Rejected:
                return False
            finally:
                l.close()
        with ThreadPoolExecutor(max_workers=8) as pool:
            outcomes = list(pool.map(work, range(8)))
        self.assertEqual(sum(outcomes), 1)
        self.assertEqual(self.l.balance("small"), 0)
        self.assertEqual(self.l.exposure(), 50_000)

    def test_config_cannot_change_silently(self):
        with self.assertRaisesRegex(Rejected, "global cap mismatch"):
            Ledger(self.path, 3_000_000, {"wave": 1_000_000, "other": 1_500_000})

    def test_invalid_amounts(self):
        for value in (0, -1, 0.05, True):
            with self.assertRaises(Rejected):
                self.reserve(quote=value)


if __name__ == "__main__":
    unittest.main()
