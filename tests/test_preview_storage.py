"""Offline, synthetic-storage tests: no database or Blob connections."""
import unittest

from sceneforge.preview_storage import configure_economy_preview_storage


class PreviewStorageTests(unittest.TestCase):
    def setup_env(self):
        return {
            "VERCEL_ENV": "preview", "SCENEFORGE_WAN_ECONOMY": "1",
            "SCENEFORGE_PRIVATE_BETA": "1", "SCENEFORGE_CLOUD": "1",
            "NEON_PROJECT_ID": "production", "AMESROOM_ECONOMY_NEON_PROJECT_ID": "preview",
            "DATABASE_URL_UNPOOLED": "postgresql://user:password@ep-prod.example/db",
            "DATABASE_URL": "postgresql://user:password@ep-prod-pooler.example/db",
            "BLOB_READ_WRITE_TOKEN": "vercel_blob_rw_prod_fake",
            "AMESROOM_ECONOMY_DATABASE_URL_UNPOOLED": "postgresql://user:password@ep-test.example/db",
            "AMESROOM_ECONOMY_DATABASE_URL": "postgresql://user:password@ep-test-pooler.example/db",
            "AMESROOM_WAN_BLOB_STORE_ID": "store_test",
            "AMESROOM_WAN_BLOB_READ_WRITE_TOKEN": "vercel_blob_rw_test_fake",
        }

    def test_explicit_preview_maps_only_validated_storage(self):
        env = self.setup_env()
        configure_economy_preview_storage(env)
        self.assertEqual(env["DATABASE_URL_UNPOOLED"], env["AMESROOM_ECONOMY_DATABASE_URL_UNPOOLED"])
        self.assertEqual(env["DATABASE_URL"], env["AMESROOM_ECONOMY_DATABASE_URL"])
        self.assertEqual(env["BLOB_READ_WRITE_TOKEN"], env["AMESROOM_WAN_BLOB_READ_WRITE_TOKEN"])

    def test_other_deployments_untouched(self):
        for mode in ("production", "development", ""):
            env = self.setup_env()
            env["VERCEL_ENV"] = mode
            before = env.copy()
            configure_economy_preview_storage(env)
            self.assertEqual(env, before)

    def test_missing_or_shared_storage_fails_before_any_mutation(self):
        for key, value in (
            ("AMESROOM_ECONOMY_DATABASE_URL_UNPOOLED", ""),
            ("AMESROOM_ECONOMY_DATABASE_URL_UNPOOLED", "postgresql://u:p@ep-prod.example/other"),
            ("AMESROOM_ECONOMY_DATABASE_URL", "postgresql://u:p@ep-prod-pooler.example/db"),
            ("AMESROOM_ECONOMY_NEON_PROJECT_ID", "production"),
            ("AMESROOM_WAN_BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_prod_fake"),
            ("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_test_other"),
            ("SCENEFORGE_CLOUD", "0"),
        ):
            with self.subTest(key=key, value=value):
                env = self.setup_env()
                env[key] = value
                before = env.copy()
                with self.assertRaises(RuntimeError):
                    configure_economy_preview_storage(env)
                self.assertEqual(env, before)
