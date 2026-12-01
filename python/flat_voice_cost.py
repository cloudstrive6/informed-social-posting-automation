"""Flat space voice: the cost guard. Nothing is sent to Modal until its GPU time fits inside this job's limit and the month's.

Each job has its own small record in the private B2 bucket (numbers only): the seconds it has used and the seconds it has
set aside. Two jobs never write the same record, so no update can be lost. A job writes its record first and adds up
everyone's records second, so when two jobs start together at least one of them sees both, and the limit holds. If a job
dies, the seconds it set aside still count. If the record can't be saved or read, nothing is sent.
"""
import datetime as dt
import hashlib
import hmac
import json
import os
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

# Modal's list price for an L4 ($0.80 an hour), plus about 15% for its processor and memory (2026-11-23).
USD_PER_SECOND = 0.80 / 3600 * 1.15
RENDER_PER_AUDIO = 1.9            # GPU seconds per second of speech, measured on an L4
WORDS_PER_SECOND = 2.4            # slower than any take that passed, so estimates are on the high side
ROUND_SECONDS = 120               # one container per round: start, model load and the idle wait at the end
FAILED_CALL_SECONDS = 240         # a call that fails or times out is counted at the app's full time limit
JOB_LIMIT = {"short": 1000, "long": 4500, "test": 600}     # GPU seconds (about $0.26, $1.15 and $0.15)
MONTH_LIMIT = 70_000              # GPU seconds: about $18, well under a $30 monthly credit that may be shared
PREFIX = "flat-voice/cost"


class CostStop(Exception):
    pass


def estimate(words):
    """GPU seconds for one take."""
    return words / WORDS_PER_SECOND * RENDER_PER_AUDIO + 1


def usd(seconds):
    return round(seconds * USD_PER_SECOND, 2)


def _send(req):
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read()


class B2:
    """The three calls the voice needs from B2's S3 API, signed with the keys the repo already uses."""

    def __init__(self, env=os.environ, send=_send):
        self.key_id, self.key = env.get("B2_KEY_ID"), env.get("B2_APPLICATION_KEY")
        if not self.key_id or not self.key:
            raise CostStop("the B2 keys aren't set")
        self.region = env.get("B2_REGION") or "us-west-004"
        self.endpoint = (env.get("B2_ENDPOINT") or f"https://s3.{self.region}.backblazeb2.com").rstrip("/")
        self.bucket, self.send = env.get("B2_BUCKET") or "informed-lab-media", send

    def request(self, method, key="", query=None, body=b"", now=None):
        host, path = urllib.parse.urlsplit(self.endpoint).netloc, urllib.parse.quote(f"/{self.bucket}" + (f"/{key}" if key else ""))
        qs = "&".join(f"{urllib.parse.quote(k, safe='')}={urllib.parse.quote(v, safe='')}" for k, v in sorted((query or {}).items()))
        stamp = (now or dt.datetime.now(dt.timezone.utc)).strftime("%Y%m%dT%H%M%SZ")
        headers = {"host": host, "x-amz-content-sha256": hashlib.sha256(body).hexdigest(), "x-amz-date": stamp}
        return urllib.request.Request(f"{self.endpoint}{path}" + (f"?{qs}" if qs else ""), data=body if method == "PUT" else None, method=method,
                                      headers={**headers, "Authorization": sign(self.key_id, self.key, self.region, method, path, qs, headers)})

    def call(self, method, key="", query=None, body=b""):
        """None when the file doesn't exist. Tries three times; repeating any of these calls is safe."""
        for wait in (2, 5, None):
            try:
                return self.send(self.request(method, key, query, body))
            except urllib.error.HTTPError as e:
                if e.code == 404:
                    return None
                if e.code < 500 and e.code not in (408, 429):
                    raise CostStop(f"B2 refused a {method} (HTTP {e.code})") from None
            except (OSError, TimeoutError):
                pass
            if wait is None:
                raise CostStop(f"B2 didn't answer a {method}")
            time.sleep(wait)

    def keys(self, prefix):
        out, token = [], None
        while True:
            q = {"list-type": "2", "prefix": prefix, **({"continuation-token": token} if token else {})}
            found = self.call("GET", query=q)
            if found is None:
                raise CostStop("the B2 bucket can't be listed")
            root = ET.fromstring(found)
            get = lambda n: [e.text for e in root.iter() if e.tag.split("}")[-1] == n]
            out += get("Key")
            token = (get("NextContinuationToken") or [None])[0]
            if not token:
                return out


def sign(key_id, key, region, method, path, qs, headers):
    """AWS Signature Version 4, which B2 uses too."""
    names = ";".join(sorted(headers))
    day, stamp = headers["x-amz-date"][:8], headers["x-amz-date"]
    canon = "\n".join([method, path, qs, *(f"{k}:{headers[k]}" for k in sorted(headers)), "", names, headers["x-amz-content-sha256"]])
    scope = f"{day}/{region}/s3/aws4_request"
    k = ("AWS4" + key).encode()
    for part in (day, region, "s3", "aws4_request"):
        k = hmac.new(k, part.encode(), hashlib.sha256).digest()
    text = "\n".join(["AWS4-HMAC-SHA256", stamp, scope, hashlib.sha256(canon.encode()).hexdigest()])
    sig = hmac.new(k, text.encode(), hashlib.sha256).hexdigest()
    return f"AWS4-HMAC-SHA256 Credential={key_id}/{scope},SignedHeaders={names},Signature={sig}"


class Guard:
    def __init__(self, kind, store=None, now=None):
        self.store, self.limit = store or B2(), JOB_LIMIT[kind]
        self.month = f"{PREFIX}/{(now or dt.datetime.now(dt.timezone.utc)):%Y-%m}/"
        self.key = f"{self.month}{secrets.token_hex(8)}.json"
        self.used = self.held = self.extra = 0.0      # extra: time over what was set aside, since the last check

    def save(self):
        self.store.call("PUT", self.key, body=json.dumps({"used": round(self.used, 1), "held": round(self.held, 1)}).encode())

    def total(self):
        keys = self.store.keys(self.month)
        if self.key not in keys:
            raise CostStop("the cost record didn't save")
        total = 0.0
        for k in keys:
            d = json.loads(self.store.call("GET", k) or b"null")
            if not isinstance(d, dict) or not all(isinstance(d.get(x), (int, float)) and 0 <= d[x] < 1e7 for x in ("used", "held")):
                raise CostStop("a cost record is missing or damaged")
            total += d["used"] + d["held"]
        return total

    def hold(self, seconds):
        """Sets time aside, or stops before anything is sent."""
        if self.used + self.held + seconds > self.limit:
            raise CostStop(f"this job needs about {self.used + self.held + seconds:.0f} GPU seconds and its limit is {self.limit}")
        self.held += seconds
        self.save()
        total = self.total()
        if total > MONTH_LIMIT:
            self.held -= seconds
            self.save()
            raise CostStop(f"this month would reach {total:.0f} GPU seconds (${usd(total)}) and the limit is {MONTH_LIMIT} (${usd(MONTH_LIMIT)})")
        self.extra = 0.0

    def ready(self, seconds, again=False):
        """Before every call. Both limits are checked again before a retry, and once slow calls have used 100 s extra."""
        if again or self.held < seconds:
            self.hold(seconds)
        elif self.extra > 100:
            self.hold(0)

    def spend(self, seconds, held):
        """One call is over. `held` is what was set aside for it. Going over the time set aside is counted at once."""
        self.used, self.held = self.used + seconds, max(0.0, self.held - held)
        self.extra += max(0.0, seconds - held)
        if seconds > held:
            self.save()

    def release(self):
        self.held = 0.0
        self.save()
