"""Offline tests: no provider calls, credentials or paid requests."""
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from PIL import Image
from sceneforge import config, pricing
from sceneforge.backends import wavespeed as wave
from sceneforge.backends.status import inspect_submission
from sceneforge.backends import retrieve

ENABLE = {
    "VERCEL_ENV": "preview", "SCENEFORGE_PRIVATE_BETA": "1",
    "SCENEFORGE_WAN_ECONOMY": "1",
    "SCENEFORGE_BETA_MEDIA_ROUTES":
        f"{config.WAVESPEED_WAN_KEY}@{config.WAVESPEED_WAN}/720p#1",
}
WAN = config.WAVESPEED_WAN
KEY = config.WAVESPEED_WAN_KEY


class EconomyTests(unittest.TestCase):
    def test_registration_requires_all_gates(self):
        for missing in ENABLE:
            with self.subTest(missing=missing), patch.dict(os.environ, ENABLE, clear=True):
                del os.environ[missing]
                self.assertFalse(config.economy_preview_enabled())
        with patch.dict(os.environ, {**ENABLE, "PYTHONPATH": str(Path(config.__file__).resolve().parents[1])}, clear=True):
            self.assertTrue(config.economy_preview_enabled())
            code = ("from sceneforge.config import MODELS, WAVESPEED_WAN_KEY; "
                    "m=MODELS[WAVESPEED_WAN_KEY]; assert m['durations']==[5]; "
                    "assert m['aspect_ratios']==['9:16']; assert m['experimental']; "
                    "assert not m.get('fallback')")
            subprocess.run([sys.executable, "-c", code], check=True)
        with patch.dict(os.environ, {**ENABLE, "VERCEL_ENV": "production", "PYTHONPATH": str(Path(config.__file__).resolve().parents[1])}, clear=True):
            self.assertFalse(config.economy_preview_enabled())
            subprocess.run([sys.executable, "-c",
                            "from sceneforge.config import MODELS, WAVESPEED_WAN_KEY; assert WAVESPEED_WAN_KEY not in MODELS"],
                           check=True)

    def test_exact_payloads(self):
        self.assertEqual(wave._inputs("720p", "url", "prompt", "9:16", model=WAN),
                         {"image": "url", "prompt": "prompt", "seed": 12345})
        self.assertEqual(wave._inputs("720p", "url", "prompt", "16:9"),
                         {"image": "url", "prompt": "prompt", "aspect_ratio": "16:9",
                          "resolution": "720p", "duration": 4, "generate_audio": False})
        with self.assertRaises(ValueError):
            wave._inputs("720p", "url", "prompt", "16:9", model=WAN)

    def test_live_quote_ceiling_revision_and_duration(self):
        quote = {"model_id": WAN, "currency": "USD", "price": 0.05, "discounted_price": 0.05}
        with patch.dict(os.environ, ENABLE, clear=True), patch.object(wave, "_request", return_value=quote) as request:
            rate = wave.catalog_rate({"id": WAN, "resolutions": ["720p"]})
            self.assertEqual(rate["price"], 0.05)
            self.assertEqual(rate["price_per_s"], 0.01)
            self.assertEqual(rate["route_revision"], [WAN + "/720p", 1])
            self.assertEqual(request.call_args.kwargs["json"]["model_id"], WAN)
            for bad in ({"model_id": wave.MODEL}, {"currency": "CAD"}, {"price": 0.051},
                        {"discounted_price": float("nan")}, {"discounted_price": 0}):
                request.return_value = {**quote, **bad}
                with self.assertRaises(ValueError):
                    wave._price({}, model=WAN)

    def test_unpriced_never_free(self):
        with patch.object(pricing, "_media", {}):
            self.assertTrue(pricing._media_rate(KEY)["price_unavailable"])

    def test_prediction_binds_model_and_exact_receipt(self):
        job = "receipt-1"
        row = {"prediction": {"uuid": job, "model_uuid": WAN}, "billing_type": "deduct", "price": 0.05}
        with patch.object(wave, "_request", return_value={"id": job, "model": WAN, "status": "completed", "outputs": []}), patch.object(wave, "_billing_rows", return_value=[row]) as bill:
            self.assertEqual(wave.prediction(job, model=WAN)["usage"]["cost"], 0.05)
            with self.assertRaises(ValueError):
                wave.prediction(job)
            bill.return_value = [{**row, "prediction": {"uuid": job, "model_uuid": wave.MODEL}}]
            self.assertIsNone(wave.prediction(job, model=WAN)["usage"]["cost"])

    def test_recovery_after_flag_disabled(self):
        with patch.dict(os.environ, {}, clear=True), patch("sceneforge.beta_budget.recovery_key"), patch("sceneforge.beta_budget.reconcile") as settle, patch.object(wave, "prediction", return_value={"status": "completed", "usage": {"cost": 0.05}}) as pred:
            receipt = {"provider": "WaveSpeed", "job_id": "receipt-1", "model": KEY, "attempt": "attempt"}
            self.assertEqual(inspect_submission(None, receipt)[0], "completed")
            pred.assert_called_once_with("receipt-1", model=WAN)
            settle.assert_called_once_with(receipt, 0.05)
        self.assertEqual(wave.recovery_model("seedance-mini-720p"), wave.MODEL)
        with self.assertRaises(ValueError):
            wave.recovery_model("unrecognized")

    def test_native_output_validation(self):
        wave.validate_economy_output(5.041667, {"output_size": "704×1264"})
        for duration, size in [(4.04, "704×1264"), (5.04, "1264×704"), (5.04, "0×1264"), (5.04, "bad")]:
            with self.assertRaises(ValueError):
                wave.validate_economy_output(duration, {"output_size": size})

    def test_automatic_recommendation_excludes_economy(self):
        registry = {KEY: {"kind": "video", "backend": "wavespeed", "experimental": True},
                    "existing": {"kind": "video", "backend": "openrouter"}}
        with patch.object(config, "MODELS", registry), patch.object(config, "media_quote", return_value={"unit_usd": 0.38}) as quote:
            self.assertEqual(config.recommend_model(budget_remaining=0.1, fallback="existing"), "existing")
            quote.assert_called_once_with("existing", "video")

    def test_paid_path_one_submission_and_persists_output(self):
        model = {"id": WAN, "key": KEY, "resolutions": ["720p"], "price": 0.05}
        with tempfile.TemporaryDirectory() as folder:
            image = Path(folder) / "input.png"
            output = Path(folder) / "clips" / "take.mp4"
            Image.new("RGB", (720, 1280)).save(image)
            project, shared = Mock(), Mock()
            project.attempt = "attempt"
            responses = {"balance": {"balance": 1}, "media/upload/binary": {"download_url": "https://example.com/input.png"},
                         "model/price": {"model_id": WAN, "currency": "USD", "price": 0.05, "discounted_price": 0.05},
                         WAN: {"id": "job-1"}}
            def request(path, **kwargs):
                return responses[path]
            def download(_provider, _id, _result, _profile, target):
                target.write(b"mock video bytes")
            def probe(_path, *, metadata):
                metadata["output_size"] = "704×1264"
                return 5.041667

            with patch.dict(os.environ, ENABLE, clear=True), patch.object(wave, "configured", return_value=True), \
                 patch.object(wave.pricing, "verify_media"), patch.object(wave, "_request", side_effect=request) as provider, \
                 patch.object(wave, "_billing_rows", return_value=[]), patch.object(wave, "submitted", return_value=project) as submitted, \
                 patch.object(wave.beta_budget, "reserve", return_value=(None, shared)) as reserve, \
                 patch.object(wave, "prediction", return_value={"status": "completed", "usage": {"cost": 0.05}}), \
                 patch.object(retrieve, "download_media", side_effect=download), patch.object(retrieve, "movie_duration", side_effect=probe):
                backend = wave.WaveSpeedVideoBackend(model)
                result = backend.generate_clip("product", output, image=image, width=720, height=1280, seconds=5)
                self.assertEqual(output.read_bytes(), b"mock video bytes")
                self.assertEqual(result.meta["cost_usd"], 0.05)
                self.assertEqual(result.meta["output_size"], "704×1264")
                self.assertEqual(result.model, KEY)
                reserve.assert_called_once_with(model, 5, attempt="attempt")
                project.assert_called_once_with(0.05)
                shared.assert_called_once_with(0.05)
                self.assertEqual([c.args[0] for c in provider.call_args_list].count(WAN), 1)
                self.assertEqual(submitted.call_args_list[-1].args, ("WaveSpeed", "job-1", model))
                # Price changes after upload: release both holds, never POST the model.
                provider.reset_mock(); project.reset_mock(); shared.reset_mock()
                responses["model/price"]["discounted_price"] = 0.04
                with self.assertRaisesRegex(ValueError, "price changed"):
                    backend.generate_clip("product", output, image=image, width=720, height=1280, seconds=5)
                self.assertNotIn(WAN, [c.args[0] for c in provider.call_args_list])
                project.assert_called_once_with(None)
                shared.assert_called_once_with(None)
                # An uncertain provider acknowledgement holds the reservation without a retry.
                responses["model/price"]["discounted_price"] = 0.05
                provider.reset_mock(); shared.reset_mock(); project.reset_mock()
                def uncertain(path, **kwargs):
                    if path == WAN:
                        raise TimeoutError("acknowledgement lost")
                    return responses[path]
                provider.side_effect = uncertain
                with self.assertRaises(TimeoutError):
                    backend.generate_clip("product", output, image=image, width=720, height=1280, seconds=5)
                self.assertEqual([c.args[0] for c in provider.call_args_list].count(WAN), 1)
                project.assert_not_called()
                shared.assert_not_called()

    def test_wrong_inputs_fail_before_provider(self):
        model = {"id": WAN, "key": KEY, "resolutions": ["720p"], "price": 0.05}
        with tempfile.TemporaryDirectory() as folder:
            image = Path(folder) / "landscape.png"
            Image.new("RGB", (1280, 720)).save(image)
            with patch.dict(os.environ, ENABLE, clear=True), patch.object(wave, "configured", return_value=True), patch.object(wave, "_request") as provider:
                backend = wave.WaveSpeedVideoBackend(model)
                for args in ({"width": 1280, "height": 720, "seconds": 5},
                             {"width": 720, "height": 1280, "seconds": 4},
                             {"width": 720, "height": 1280, "seconds": 5},
                             {"width": 720, "height": 1280, "seconds": 5, "generate_audio": True}):
                    with self.assertRaises(ValueError):
                        backend.generate_clip("product", Path(folder) / "clip.mp4", image=image, **args)
                provider.assert_not_called()


if __name__ == "__main__":
    unittest.main()
