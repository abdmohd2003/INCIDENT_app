import sys
from pathlib import Path
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from browser_readiness import wait_for_app


class Reply:
    def __init__(self, status=200, config=None, malformed=False):
        self.status = status
        self.config = config
        self.malformed = malformed
        self.headers = {"content-type": "text/html"}

    def text(self):
        return "<html>Tracelorn</html>"

    def json(self):
        if self.malformed:
            raise ValueError("not JSON")
        return self.config


class Requests:
    def __init__(self, replies):
        self.replies = iter(replies)
        self.paths = []

    def get(self, path, **_kwargs):
        self.paths.append(path)
        return next(self.replies)


class ReadinessTests(unittest.TestCase):
    @patch("browser_readiness.time.sleep")
    def test_retries_ingress_404_after_containers_report_healthy(self, _sleep):
        config = {"demoEnabled": False, "registrationEnabled": True}
        request = Requests([Reply(404), Reply(), Reply(config=config)])
        self.assertEqual(wait_for_app(request, "https://localhost", expected_demo=False), config)
        self.assertEqual(request.paths, ["https://localhost/", "https://localhost/", "https://localhost/api/v1/auth/config"])

    @patch("browser_readiness.time.sleep")
    def test_waits_for_a_valid_bff_response(self, _sleep):
        config = {"demoEnabled": True, "registrationEnabled": False}
        request = Requests([Reply(), Reply(malformed=True), Reply(), Reply(config=config)])
        self.assertEqual(wait_for_app(request, "https://localhost", expected_demo=True), config)

    def test_wrong_product_mode_is_not_retried_or_hidden(self):
        request = Requests([Reply(), Reply(config={"demoEnabled": True, "registrationEnabled": False})])
        with self.assertRaisesRegex(AssertionError, "wrong demo/product mode"):
            wait_for_app(request, "https://localhost", expected_demo=False)


if __name__ == "__main__":
    unittest.main()
