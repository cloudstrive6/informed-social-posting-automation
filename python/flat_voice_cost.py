"""Flat space voice: what it can cost, and the guards that stop it costing more.

Two kinds of limit, never to be confused:
  - MODAL'S OWN LIMITS work even if this code never runs again: each Sandbox's maximum lifetime, and its processor and
    memory limits (modal_apps/flat_voice.py).
  - OUR LIMITS only work while this code runs: the proof gate, each job's limit, the month's limit and the setup count.

Before each Sandbox starts, its whole lifetime is set aside in this job's record in the private B2 bucket (numbers only).
Two jobs never write the same record. A job writes first and adds up everyone's records second, so when two start
together at least one of them sees both. If a job dies, the time it set aside still counts. If a record can't be saved or
read, nothing starts. If a Sandbox's end can't be confirmed, its whole lifetime counts as used.
"""
import datetime as dt
import hashlib
import hmac
import json
import math
import os
import re
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from fractions import Fraction as F

# modal.com/pricing, read on 2026-12-01. No region is ever chosen, so the 1.15x to 1.75x region prices don't apply.
# The page says "Sandboxes are billed at non-preemptible rates of 3x list price", but only clearly uses that for processor and
# memory. Until a real bill shows the GPU price, the higher figure is used for the GPU as well.
GPU_USD = F("0.000222") * 3                   # an L4, per second
CPU_USD, MEMORY_USD = F("0.00003942"), F("0.00000667")      # per core and per GiB, per second, in a Sandbox
EGRESS_USD, STORAGE_USD = F("0.04"), F("0.09")              # per GiB sent out, and per GiB stored for a month
OVERRUN = 15                                  # seconds added to every lifetime, in case Modal ends it a little late

SETUP_CAP = F("0.50")                         # the owner's limit for one whole setup, whatever happens
MODEL_SECONDS, PARITY_SECONDS = 480, 270      # the lifetimes of setup's two Sandboxes
IMAGE_SHARE = F("0.15")                       # the most the image build may cost
EGRESS_GIB = F("0.07")                        # four takes at their largest possible size
MODEL_GIB = F("5.2")

# WHAT MODAL'S DOCS SETTLE (read on 2026-12-01, and in the installed 1.6.4 client): the most one Sandbox can cost.
#   "Maximum lifetime of the sandbox in seconds" (Sandbox.create's timeout, modal.com/docs/sdk/py/latest/Sandbox)
#   "You are charged for requested resources for the lifetime of your Sandbox" (modal.com/docs/guide/sandbox-resources)
# So a Sandbox can't cost more than its lifetime x the highest price. This is Modal's published limit. It hasn't been tested.
#
# WHAT THEY DON'T SETTLE: "GPU Sandboxes are subject to preemption", but no page says if an interrupted one starts again, or
# if that gives it a new lifetime. The worker refuses any later start, even with the job gone: it ends normally within
# START_WAIT seconds without loading the model (flat_voice_worker.py). Daily jobs set time aside for REFUSED_STARTS of
# those for each Sandbox. That's an allowance, not a Modal limit, so setup, which must never pass $0.50, still needs "interrupted gpu start".
REFUSED_STARTS, REFUSED_SECONDS = 3, 60       # for each one: up to 40 s to start, and 20 s waiting to be approved

# What setup still needs. It won't start while one of these is None. Only a reviewed code change may fill one in, with
# Modal's written answer or the named figure, and where it came from.
PROOF = {
    "image build": None,            # setup. The highest price of one image build in dollars. The build request has no time,
                                    # processor or memory limit, and no page says how builds are charged or limited.
    "interrupted gpu start": None,  # setup. True once Modal confirms that an interrupted GPU Sandbox never runs past its first
                                    # lifetime, however often it's interrupted, and that starting it is charged within that too.
    "volume": None,                 # setup. True once the workspace's storage, with this model added, is shown to be under the
                                    # 1 TiB a month that's included. Without that, 5.2 GiB costs about $0.47 a month.
}

RENDER_PER_AUDIO = 1.9            # GPU seconds per second of speech, measured on an L4
WORDS_PER_SECOND = 2.4            # slower than any take that passed, so estimates are on the high side
START_SECONDS, SPARE = 240, 1.25  # for starting and loading the model, and extra time for slow takes
JOB_LIMIT = {"short": 1500, "long": 5000, "test": PARITY_SECONDS + OVERRUN}      # seconds of GPU Sandbox time in one job
MONTH_USD = F(18)                 # at the highest price, for setup and daily jobs together
SETUPS_A_MONTH = 3
PREFIX, SETUPS = "flat-voice/cost", "flat-voice/setup"


class CostStop(Exception):
    pass


def rate(cores, mib, gpu=False):
    """The highest price of a Sandbox per second, from its hard limits."""
    return (GPU_USD if gpu else 0) + F(str(cores)) * CPU_USD + F(mib, 1024) * MEMORY_USD


GPU_RATE, MODEL_RATE = rate(2, 16384, gpu=True), rate(2, 4096)      # tests check these against modal_apps/flat_voice.py
MONTH_LIMIT = math.floor(MONTH_USD / GPU_RATE)                       # in seconds of GPU Sandbox time
SETUP_SECONDS = math.ceil(SETUP_CAP / GPU_RATE)                      # what each setup counts as, however little it really costs


def up(dollars):
    """Dollars, always rounded up."""
    return f"${math.ceil(dollars * 10000) / 10000:.4f}"


def usd(seconds):
    return up(F(seconds).limit_denominator(1000) * GPU_RATE)


def setup_parts():
    """[(part, who enforces its limit, highest cost or None)] for one whole setup."""
    build = PROOF["image build"]
    return [("image build (CPU)", "nobody yet: no documented limit", None if build is None else F(str(build))),
            (f"model download and checks (CPU, {MODEL_SECONDS} s lifetime)", "Modal", (MODEL_SECONDS + OVERRUN) * MODEL_RATE),
            (f"start, load and parity (L4, {PARITY_SECONDS} s lifetime)", "Modal", (PARITY_SECONDS + OVERRUN) * GPU_RATE),
            ("sending the parity takes back", "our code (the size of the takes)", EGRESS_GIB * EGRESS_USD)]


def require_proof():
    """Setup refuses to start while any part of its cost isn't proven, or if the total doesn't fit the owner's cap. Daily
    jobs can't start before setup has finished, because they use the image it saves and never build one."""
    missing = [k for k, v in PROOF.items() if v in (None, False)]
    if missing:
        raise CostStop(f"not proven yet: {', '.join(missing)}. Nothing was started. See PROOF in flat_voice_cost.py")
    costs = [c for _, _, c in setup_parts()]
    if costs[0] > IMAGE_SHARE or sum(costs) > SETUP_CAP:
        raise CostStop(f"one setup could cost {up(sum(costs))}, and its limit is {up(SETUP_CAP)}. Nothing was started")


def set_aside(seconds):
    """What one daily Sandbox sets aside: its lifetime, a late ending, and the refused starts that Modal's docs don't rule out."""
    return seconds + OVERRUN + REFUSED_STARTS * REFUSED_SECONDS


def main():
    """The first step of setup: shows every part of its cost, and stops if any part isn't proven. Needs no packages or keys."""
    for part, who, dollars in setup_parts():
        print(f"{part}: {'NOT PROVEN' if dollars is None else 'at most ' + up(dollars)} (limited by: {who})")
    try:
        require_proof()
    except CostStop as e:
        print("STOP:", e)
        return 1
    print(f"Whole setup: at most {up(sum(c for _, _, c in setup_parts()))}. The limit is {up(SETUP_CAP)}")
    return 0


def estimate(words):
    """GPU seconds for one take."""
    return words / WORDS_PER_SECOND * RENDER_PER_AUDIO + 1


def lifetime(takes):
    """The lifetime of one round's Sandbox, from the number of words in each take."""
    return math.ceil(START_SECONDS + SPARE * sum(map(estimate, takes)) + 30)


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
        self.used = self.held = 0.0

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
        """Sets time aside, or stops before anything starts."""
        if self.used + self.held + seconds > self.limit:
            raise CostStop(f"this job would need {self.used + self.held + seconds:.0f} GPU seconds and its limit is {self.limit}")
        self.held += seconds
        self.save()
        total = self.total()
        if total > MONTH_LIMIT:
            self.held -= seconds
            self.save()
            raise CostStop(f"this month would reach {total:.0f} GPU seconds ({usd(total)}) and the limit is {MONTH_LIMIT} ({usd(MONTH_LIMIT)})")

    def settle(self, seconds, held):
        """A Sandbox is over. `seconds` is its real time from before it started until Modal confirmed its end, or its whole
        lifetime when the end isn't confirmed. `held` is what was set aside for it. Saved at once."""
        self.used, self.held = self.used + seconds, max(0.0, self.held - held)
        self.save()


def check_store(store):
    """Writes, lists and reads the cost records without setting any time aside, so a bad B2 key is found before Modal is used."""
    g = Guard("test", store)
    g.hold(0)
    g.settle(0, 0)


def claim_setup(store, typed="", now=None):
    """Counts this setup before anything is paid for, at its full cap, however little it costs. It's never taken back once
    Modal may have been used. A second setup within 24 hours stops, unless the person who started it types how many are
    already counted this month. So quick repeats can't go unnoticed. At most SETUPS_A_MONTH run in a month. Returns its key."""
    now = now or dt.datetime.now(dt.timezone.utc)
    month = f"{SETUPS}/{now:%Y-%m}/"
    key = f"{month}{now:%Y%m%dT%H%M%SZ}-{secrets.token_hex(6)}.json"
    store.call("PUT", key, body=b'{"started": 1}')
    keys = [k for m in {month, f"{SETUPS}/{now - dt.timedelta(days=1):%Y-%m}/"} for k in store.keys(m)]
    if key not in keys:
        raise CostStop("the setup record didn't save")
    others, recent = 0, False
    for k in keys:
        if k == key:
            continue
        found = re.search(r"/(\d{8}T\d{6}Z)-", k)
        d = json.loads(store.call("GET", k) or b"null")
        if not found or not isinstance(d, dict) or d.get("started") not in (0, 1):
            raise CostStop("a setup record is missing or damaged")
        if d["started"]:
            others += k.startswith(month)
            at = dt.datetime.strptime(found[1], "%Y%m%dT%H%M%SZ").replace(tzinfo=dt.timezone.utc)
            recent |= now - at < dt.timedelta(hours=24)
    why = None
    if others >= SETUPS_A_MONTH:
        why = f"{others} setups have already run this month, which is the limit"
    elif recent and typed != str(others):
        why = f"another setup started in the last 24 hours. {others} are counted this month. To run one more, type that number"
    if why is None:
        g = Guard("test", store, now)
        g.limit = SETUP_SECONDS
        try:
            g.hold(SETUP_SECONDS)                   # it stays counted, even if the setup fails or is lost
        except CostStop as e:
            why = str(e)
    if why:
        store.call("PUT", key, body=b'{"started": 0}')      # nothing was started, so it isn't counted
        raise CostStop(why + ". Nothing was started")
    return key


if __name__ == "__main__":
    raise SystemExit(main())
