"""Offline integration checks for the optional stdlib reporter client."""
import datetime as dt
import json
import unittest
from unittest.mock import patch

from scripts import account_report as adapter


class AccountReportTest(unittest.TestCase):
    def test_bindings_and_no_synthetic_check(self):
        data = {"accounts": {"slot": {"account_id": "private", "disabled": True,
                "displayName": "private", "fingerprint": {"records": {
                    "model": {"status": "unknown", "reason_code": "auth_disabled"}}}}}}
        with self.assertRaises(KeyError):
            adapter.bind(data, {})
        with self.assertRaises(ValueError):
            adapter.build_payload(data)
        adapter.bind(data, {"slot": {"externalId": "member-03"}})
        row = adapter.build_payload(data)["accounts"][0]
        self.assertEqual(row["state"], "disabled")
        self.assertEqual(row["modelChecks"], [])
        self.assertNotIn("private", json.dumps(row))
        data["accounts"]["second"] = data["accounts"]["slot"]
        with self.assertRaises(ValueError):
            adapter.build_payload(data)

    @patch("http.client.HTTPSConnection")
    def test_submission_and_refused_redirect(self, factory):
        now = dt.datetime.now(adapter.UTC)
        record = dict(status="match", checked_at=now.timestamp(),
                      expires_at=now.timestamp() + 600, raw="private")
        member = dict(externalId="member-01", fingerprint={"records": {"m": record}},
                      fetched_at=now.timestamp(), windows=[dict(kind="primary", used_percent=0)])
        payload = adapter.build_payload({"accounts": {"slot": member}}, now)
        row = payload["accounts"][0]
        self.assertEqual(row["quota"]["windows"][0]["usedPercent"], 0)
        self.assertEqual(row["modelChecks"][0]["status"], "match")
        self.assertNotIn("private", json.dumps(row))
        config = {"hubUrl": "http://example.invalid", "key": "a" * 36 + "." + "b" * 43}
        with self.assertRaises(ValueError):
            adapter.submit(payload, config)
        factory.assert_not_called()
        config["hubUrl"] = "https://example.invalid"
        response = factory.return_value.getresponse.return_value
        response.status = 302
        with self.assertRaises(SystemExit):
            adapter.submit(payload, config)
        self.assertEqual(factory.return_value.request.call_count, 1)
        response.status = 200
        response.read.return_value = b'{"ok":true,"schemaVersion":2,"summary":{"received":1}}'
        adapter.submit(payload, config)
        self.assertEqual(factory.return_value.request.call_args.args[:2], ("POST", "/api/account-reports"))
