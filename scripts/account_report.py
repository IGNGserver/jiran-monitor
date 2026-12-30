"""Convert a pool status document to a Jiran account report with optional HTTPS submission.

Read one JSON object on stdin and write the v2 body on stdout. A member must have
an explicit, persistent reporter-side ID. No fallback to a filename or email.
"""
import argparse
import datetime as dt
import http.client
from urllib.parse import urlsplit
import json
import math
import re
import sys

UTC = dt.timezone.utc
MODEL = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:/+-]{0,159}")
REASONS = {"auth_disabled", "fingerprint_match", "fingerprint_mismatch",
           "insufficient_samples", "cooldown", "quota_exhausted", "upstream_error"}


def instant(value):
    try:
        if isinstance(value, (int, float)):
            return dt.datetime.fromtimestamp(value, UTC)
        stamp = dt.datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return stamp.astimezone(UTC) if stamp.tzinfo else None
    except (ValueError, OverflowError, OSError):
        return None


def iso(stamp):
    return stamp.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def model_id(value):
    return (isinstance(value, str) and MODEL.fullmatch(value) and "://" not in value
            and not re.search(r"(?i)(?:^|[^a-z0-9])(?:sk[-_]|gh[pousr]_|github_pat_|eyJ|bearer|hf_|xox[baprs]-|glpat-|AKIA|ASIA|AIza|nvapi-)|[a-z0-9_-]{64,}", value))


def checks(account, now):
    evidence = account.get("fingerprint") or {}
    result = []
    for model, record in (evidence.get("records") or {}).items():
        if not model_id(model) or not isinstance(record, dict):
            continue
        checked, expires = instant(record.get("checked_at")), instant(record.get("expires_at"))
        # A disabled member may have no check at all. Do not synthesize one.
        if not checked or not expires or not checked < expires:
            continue
        if not -120 <= (now - checked).total_seconds() <= 2592000 or expires - checked > dt.timedelta(days=30):
            continue
        status = record.get("status")
        if status not in {"match", "mismatch", "unknown", "degraded", "unavailable", "disabled"}:
            status = "unknown"
        check = dict(requestedModel=model, status=status, kind="capability",
                     checkedAt=iso(checked), expiresAt=iso(expires))
        if model_id(record.get("actual_model")):
            check["reportedModel"] = record["actual_model"]
        if record.get("reason_code") in REASONS:
            check["reasonCode"] = record["reason_code"]
        for source, target in (("used_samples", "samples"), ("samples_expected", "samplesExpected")):
            n = record.get(source)
            if type(n) is int and 0 <= n <= 1000000:
                check[target] = n
        confidence = record.get("confidence")
        if type(confidence) in (float, int) and 0 <= confidence <= 1:
            check["confidence"] = confidence
        next_time = instant(record.get("next_check_at"))
        if next_time:
            check["nextCheckAt"] = iso(next_time)
        result.append(check)
    return result[:10]


def windows(account):
    items = []
    for w in account.get("windows") or []:
        if not isinstance(w, dict) or w.get("available") is False:
            continue
        kind = {"primary": ("session", 300), "secondary": ("weekly", 10080)}.get(w.get("kind"))
        if not kind:
            continue
        try:
            used = float(w.get("used_percent"))
            minutes = round(float(w.get("window_seconds") or kind[1] * 60) / 60)
        except (TypeError, ValueError, OverflowError):
            continue
        if not math.isfinite(used) or not 0 <= used <= 100 or not 1 <= minutes <= 525600:
            continue
        row = dict(kind=kind[0], windowMinutes=minutes, usedPercent=used)
        reset = instant(w.get("reset_at"))
        if reset:
            row["resetsAt"] = iso(reset)
        if not any((r["kind"], r["windowMinutes"]) == (kind[0], minutes) for r in items):
            items.append(row)
    return items[:8]


def build_payload(data, now=None):
    now = now or dt.datetime.now(UTC)
    output = {}
    for member in data["accounts"].values():
        external = member.get("externalId")
        if not external:
            raise ValueError("missing external identity")
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}", external) or external in output:
            raise ValueError("invalid or ambiguous external identity")
        item = dict(provider="codex", externalId=external, observedAt=iso(now),
                    state="disabled" if member.get("disabled") else
                    "exhausted" if member.get("quota_exhausted") else "active",
                    modelChecks=checks(member, now))
        if member.get("displayName"):
            item["displayName"] = member["displayName"]
        if member.get("plan") and re.fullmatch(r"[a-zA-Z0-9 ._-]{1,32}", member["plan"]):
            item["planLabel"] = member["plan"].capitalize()
        measured = instant(member.get("fetched_at"))
        values = windows(member)
        if measured and -120 <= (now - measured).total_seconds() <= 3500 and values and not member.get("error"):
            item["quota"] = dict(observedAt=iso(measured), windows=values)
        else:
            item["quota"] = dict(observedAt=iso(now), status="unavailable")
        output[external] = item
    return {"schemaVersion": 2, "accounts": list(output.values())}


def unique_object(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("duplicate field")
    return result


def bind(data, inventory):
    # Trust only the local inventory for IDs and labels. An account_id can
    # change or disappear when the upstream blocks a quota read.
    for slot, member in data["accounts"].items():
        binding = inventory[slot]
        member["externalId"] = binding["externalId"]
        member["displayName"] = binding.get("displayName")


def submit(payload, config):
    target = urlsplit(config["hubUrl"])
    if (target.scheme != "https" or not target.hostname or target.username is not None
            or target.query or target.fragment or target.path.strip("/")):
        raise ValueError("expected Hub HTTPS origin")
    key = config["key"]
    if not re.fullmatch(r"[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}", key):
        raise ValueError("invalid reporting key")
    body = json.dumps(payload, allow_nan=False, separators=(",", ":"), ensure_ascii=False).encode()
    if len(body) > 256 * 1024 or not 1 <= len(payload["accounts"]) <= 100:
        raise ValueError("batch out of range")
    connection = http.client.HTTPSConnection(target.hostname, target.port, timeout=15)
    try:
        connection.request("POST", "/api/account-reports", body, {
            "Content-Type": "application/json", "Authorization": "JiranQuota " + key})
        response = connection.getresponse()
        if response.status != 200:
            raise SystemExit("Report refused (HTTP %d)" % response.status)
        result = json.loads(response.read(65537))
        if (result.get("ok") is not True or result.get("schemaVersion") != 2
                or result["summary"]["received"] != len(payload["accounts"])):
            raise ValueError("invalid receipt")
    finally:
        connection.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inventory", type=argparse.FileType("r", encoding="utf-8"))
    parser.add_argument("--submit-config", type=argparse.FileType("r", encoding="utf-8"))
    args = parser.parse_args()
    if args.submit_config and not args.inventory:
        parser.error("submission requires an inventory")
    try:
        data = json.load(sys.stdin, object_pairs_hook=unique_object)
        if args.inventory:
            bind(data, json.load(args.inventory, object_pairs_hook=unique_object))
        payload = build_payload(data)
        if args.submit_config:
            submit(payload, json.load(args.submit_config, object_pairs_hook=unique_object))
            print("Accepted %d members" % len(payload["accounts"]))
        else:
            json.dump(payload, sys.stdout, allow_nan=False)
    except (KeyError, AttributeError, TypeError, ValueError, OSError, http.client.HTTPException):
        raise SystemExit("Report failed. Check inventory, input and Hub configuration.") from None


if __name__ == "__main__":
    main()
