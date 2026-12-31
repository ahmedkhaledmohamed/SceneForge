"""Offline SQLite reference model. Never imports or invokes a provider."""
import sqlite3
from contextlib import contextmanager

MICROS_PER_CREDIT = 10_000


class Rejected(ValueError):
    pass


def integer(value, minimum=0):
    if type(value) is not int or not minimum <= value <= 10**12:
        raise Rejected("invalid integer amount")
    return value


def credits_for(micros):
    return (integer(micros, 1) + MICROS_PER_CREDIT - 1) // MICROS_PER_CREDIT


class Ledger:
    def __init__(self, path, global_cap, providers):
        integer(global_cap)
        for cap in providers.values():
            integer(cap)
        self.db = sqlite3.connect(path, timeout=10, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.executescript("""
          PRAGMA foreign_keys=ON;
          CREATE TABLE IF NOT EXISTS config (id INTEGER PRIMARY KEY CHECK(id=1), cap INTEGER NOT NULL);
          CREATE TABLE IF NOT EXISTS provider (name TEXT PRIMARY KEY, cap INTEGER NOT NULL,
            quarantined INTEGER NOT NULL DEFAULT 0);
          CREATE TABLE IF NOT EXISTS grant_event (account TEXT NOT NULL, event TEXT NOT NULL,
            amount INTEGER NOT NULL CHECK(amount>0), PRIMARY KEY(account,event));
          CREATE TABLE IF NOT EXISTS attempt (id TEXT PRIMARY KEY, account TEXT NOT NULL,
            provider TEXT NOT NULL REFERENCES provider(name), quote INTEGER NOT NULL,
            credit INTEGER NOT NULL, deadline INTEGER NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','success','failed')),
            actual INTEGER, receipt TEXT UNIQUE);
        """)
        with self.tx():
            self.db.execute("INSERT OR IGNORE INTO config VALUES(1,?)", (global_cap,))
            if self.db.execute("SELECT cap FROM config").fetchone()[0] != global_cap:
                raise Rejected("global cap mismatch; no silent reconfiguration")
            existing = dict(self.db.execute("SELECT name,cap FROM provider"))
            if existing and existing != providers:
                raise Rejected("provider configuration mismatch")
            for name, cap in providers.items():
                self.db.execute("INSERT OR IGNORE INTO provider(name,cap) VALUES(?,?)", (name, cap))

    def close(self):
        self.db.close()

    @contextmanager
    def tx(self):
        self.db.execute("BEGIN IMMEDIATE")
        try:
            yield
            self.db.execute("COMMIT")
        except BaseException:
            self.db.execute("ROLLBACK")
            raise

    def grant(self, account, event, amount):
        integer(amount, 1)
        with self.tx():
            old = self.db.execute("SELECT amount FROM grant_event WHERE account=? AND event=?",
                                  (account, event)).fetchone()
            if old:
                if old[0] != amount:
                    raise Rejected("conflicting grant replay")
                return False
            self.db.execute("INSERT INTO grant_event VALUES(?,?,?)", (account, event, amount))
            return True

    def balance(self, account):
        return self.db.execute("""
          SELECT COALESCE((SELECT SUM(amount) FROM grant_event WHERE account=?),0)
               - COALESCE((SELECT SUM(credit) FROM attempt WHERE account=? AND status!='failed'),0)
        """, (account, account)).fetchone()[0]

    def exposure(self, provider=None):
        return self.db.execute("""
          SELECT COALESCE(SUM(CASE WHEN status='pending' THEN quote ELSE actual END),0)
          FROM attempt WHERE (? IS NULL OR provider=?)
        """, (provider, provider)).fetchone()[0]

    def reserve(self, attempt, account, provider, quote, deadline):
        credit = credits_for(quote)
        integer(deadline, 1)
        with self.tx():
            old = self.db.execute("SELECT * FROM attempt WHERE id=?", (attempt,)).fetchone()
            if old:
                if (old["account"], old["provider"], old["quote"], old["deadline"]) != (
                        account, provider, quote, deadline):
                    raise Rejected("conflicting attempt replay")
                return False  # caller must NOT submit a second provider request
            p = self.db.execute("SELECT * FROM provider WHERE name=?", (provider,)).fetchone()
            if not p or p["quarantined"]:
                raise Rejected("provider disabled")
            if self.balance(account) < credit:
                raise Rejected("insufficient credits")
            if self.exposure(provider) + quote > p["cap"]:
                raise Rejected("provider cap")
            cap = self.db.execute("SELECT cap FROM config").fetchone()[0]
            if self.exposure() + quote > cap:
                raise Rejected("global cap")
            self.db.execute("""INSERT INTO attempt(id,account,provider,quote,credit,deadline)
                               VALUES(?,?,?,?,?,?)""",
                            (attempt, account, provider, quote, credit, deadline))
            return True

    def overdue(self, now):
        """Timeout is not evidence of no charge. Both holds remain in place."""
        integer(now)
        return [row[0] for row in self.db.execute(
            "SELECT id FROM attempt WHERE status='pending' AND deadline<=? ORDER BY id", (now,))]

    def settle(self, attempt, status, actual, receipt):
        """Trusted synthetic receipt only; unknown costs cannot be settled."""
        if status not in ("success", "failed") or not isinstance(receipt, str) or not receipt.strip():
            raise Rejected("terminal outcome and receipt required")
        integer(actual)
        with self.tx():
            old = self.db.execute("SELECT * FROM attempt WHERE id=?", (attempt,)).fetchone()
            if not old:
                raise Rejected("unknown attempt")
            if old["status"] != "pending":
                if (old["status"], old["actual"], old["receipt"]) != (status, actual, receipt):
                    raise Rejected("conflicting settlement replay")
                return False
            if self.db.execute("SELECT 1 FROM attempt WHERE receipt=?", (receipt,)).fetchone():
                raise Rejected("duplicate receipt")
            self.db.execute("UPDATE attempt SET status=?,actual=?,receipt=? WHERE id=?",
                            (status, actual, receipt, attempt))
            if actual > old["quote"]:
                # Record the liability in full; never pretend the cap prevented an overcharge.
                self.db.execute("UPDATE provider SET quarantined=1 WHERE name=?", (old["provider"],))
            return True
