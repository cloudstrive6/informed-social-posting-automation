"""Flat space voice: one Gemini TTS take through the paid API, and the cost cap that every request must pass first.

The request is the recipe the owner approved by ear on 2026-12-07, exactly: the words only in the text, and the style only in
its speech_metadata annotation. If the style or any instruction were in the text, the voice would read it aloud. top_k is
never sent, because the API refuses it. The key only ever goes in the x-goog-api-key header. It's never printed, logged
or saved, and it's removed from any error text.
"""
import base64
import http.client
import io
import json
import math
import os
import re
import threading
import time
import urllib.error
import urllib.request
import wave


class Stop(Exception):
    """Ends the command with an exit code. Its text goes in the log, so it never holds a key or the script's words."""

    def __init__(self, code, why):
        super().__init__(why)
        self.code = code


URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
MODEL, VOICE, STYLE = "gemini-3.8-flash-tts", "Algenib", "Vocal smile, Rapid fire, American"
KEY_NAME = "GEMINI_TTS_API_KEY"
RATE = 24000

# Prices in US dollars per token. They double on 2027-01-01, so the higher ones are always used (Google's pricing, 2026-12-07).
INPUT_USD, AUDIO_USD = 1.00 / 1e6, 18.00 / 1e6
# The model's documented limits for one request (its model page, 2026-12-07). 25 audio tokens are one second of sound.
INPUT_LIMIT, OUTPUT_LIMIT, TOKENS_PER_SECOND = 8192, 16384, 25
CAPS = {"short": 0.25, "long": 1.50, "smoke": 0.05}        # the most one job may cost, counting every take and retry
WAITS = (5, 20, 60)                                       # seconds before each new try after a 429 or a 5xx
# A run stops after this many 429s and 5xxs in all (voice team, 2026-12-11: real run 7 lost two runs early when errors were
# counted at their worst case; they cost nothing now, and this bounds the waiting instead)
MOST_ERRORS = 6
DEADLINE, SOCKET_WAIT = 600, 300                          # seconds for one whole request, and for each wait inside it


def worst_case(text, max_tokens):
    """The most one request can cost. Input tokens can't be more than the text's bytes, the style and a little overhead.
    Without max_output_tokens, the output can be as long as the model's own limit."""
    tokens_in = min(INPUT_LIMIT, len(text.encode()) + len(STYLE) + 256)
    return tokens_in * INPUT_USD + (max_tokens or OUTPUT_LIMIT) * AUDIO_USD


def tokens(usage):
    """{input, output, thought} tokens from a reply's usage, or None if it isn't clear."""
    if not isinstance(usage, dict):
        return None
    n = {k: usage.get(k, 0) for k in ("total_input_tokens", "total_output_tokens", "total_thought_tokens")}
    if not all(isinstance(v, int) and not isinstance(v, bool) and 0 <= v < 10 ** 7 for v in n.values()) or not n["total_output_tokens"]:
        return None
    return n


def cost(usage):
    """What a reply cost, from its usage. None if the usage isn't clear, so the worst case is counted instead."""
    n = tokens(usage)
    if n is None:
        return None
    return n["total_input_tokens"] * INPUT_USD + (n["total_output_tokens"] + n["total_thought_tokens"]) * AUDIO_USD


class Budget:
    """One job's cap. Every request is checked first, at its worst case, and counted after: its real cost, or its worst
    case if the reply didn't say. An HTTP error with no audio counts at $0 (Google does not bill 4xx and 5xx errors), or
    at the usage it reports; a broken or lost reply counts at its worst case, because it may still have been charged."""

    def __init__(self, kind):
        self.cap, self.spent, self.requests = CAPS[kind], 0.0, 0

    def check(self, worst):
        if self.spent + worst > self.cap:
            raise Stop(4, f"the next request could cost up to ${worst:.4f}. With ${self.spent:.4f} already spent, that's over this job's "
                          f"cap of ${self.cap:.2f}. Nothing more was sent")

    def add(self, dollars):
        self.spent += dollars
        self.requests += 1


def body(text, max_tokens=None):
    """The approved request. `max_tokens` is only sent when the config turns it on."""
    config = {"speech_config": [{"voice": VOICE}], "temperature": 1.0, "top_p": 0.95}
    if max_tokens:
        config["max_output_tokens"] = int(max_tokens)
    return {"model": MODEL, "input": [{"type": "user_input", "content": [{"type": "text", "text": text,
                                                                           "annotations": [{"type": "speech_metadata", "style": STYLE}]}]}],
            "response_format": {"type": "audio", "mime_type": "audio/wav", "sample_rate": RATE}, "generation_config": config}


def read_key(env=os.environ):
    """Takes the key out of the environment, so nothing started later can read it."""
    key = env.pop(KEY_NAME, "")
    if not re.fullmatch(r"[A-Za-z0-9_.-]{30,200}", key) or key.startswith(".") or ".." in key:   # newer Google keys contain dots ("AQ." style, 2026-12)
        raise Stop(5, f"{KEY_NAME} isn't set, or doesn't look like a key")
    return key


def _send(request, deadline=None):
    """One request, with a deadline for the whole of it. A socket's own timeout only covers each wait inside it, so a slow
    trickle could otherwise go on for much longer."""
    box = {}

    def go():
        try:
            with urllib.request.urlopen(request, timeout=SOCKET_WAIT) as r:
                box["data"] = r.read()
        except BaseException as e:                  # passed on below, in the job's own thread
            box["error"] = e
    worker = threading.Thread(target=go, daemon=True)
    worker.start()
    worker.join(DEADLINE if deadline is None else deadline)
    if worker.is_alive():
        raise TimeoutError("no whole answer before the deadline")
    if "error" in box:
        raise box["error"]
    return box["data"]


def find_audio(o):
    """The first base64 sound anywhere in the reply."""
    if isinstance(o, dict):
        if isinstance(o.get("data"), str) and len(o["data"]) > 1000:
            return o["data"]
        o = list(o.values())
    for v in o if isinstance(o, list) else []:
        if (found := find_audio(v)) is not None:
            return found
    return None


def to_wav(b64):
    """Gemini's sound as a 24 kHz mono 16-bit WAV file. Anything else is refused."""
    try:
        raw = base64.b64decode(b64, validate=True)
    except ValueError:
        return None
    if raw[:4] != b"RIFF":                          # plain samples, as the API may also send
        f = io.BytesIO()
        with wave.open(f, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(RATE)
            w.writeframes(raw[:len(raw) // 2 * 2])
        raw = f.getvalue()
    try:
        with wave.open(io.BytesIO(raw)) as w:
            if (w.getnchannels(), w.getsampwidth(), w.getframerate()) != (1, 2, RATE) or w.getnframes() < RATE // 2:
                return None
    except (wave.Error, EOFError):
        return None
    return raw


class Voice:
    """Makes takes. Nothing it raises ever holds the key, the reply's text or the script's words."""

    def __init__(self, key, budget, send=None, sleep=None):
        self.key, self.budget, self.errors = key, budget, 0
        self.send, self.sleep = send or (lambda r: _send(r)), sleep or (lambda s: time.sleep(s))

    def scrub(self, s):
        return str(s).replace(self.key, "<key>") if self.key else str(s)

    def take(self, text, max_tokens=None):
        """(one take's WAV bytes, the reply's output tokens or None). Tries again after a 429 or a 5xx, with a wait that grows,
        until the run has had MOST_ERRORS of them. Any other
        failure stops the piece. A reply that cost more than the worst case it was approved at, or that has more output
        tokens than it was allowed, stops the job: the cap can no longer be trusted."""
        worst = worst_case(text, max_tokens)
        data = json.dumps(body(text, max_tokens)).encode()
        while True:
            self.budget.check(worst)
            request = urllib.request.Request(URL, data=data, method="POST", headers={"x-goog-api-key": self.key, "Content-Type": "application/json"})
            try:
                reply = self.send(request)
            except urllib.error.HTTPError as e:
                # An HTTP error is not billed (Google's billing FAQ, "Am I charged for failed, blocked, or canceled
                # requests?": "HTTP 4xx or 5xx error ... Not billed"), so it counts at $0, unless it reports usage.
                self.budget.add(cost(self.error_usage(e)) or 0.0)
                code = e.code
                if code == 429 or code >= 500:
                    self.errors += 1
                    if self.errors >= MOST_ERRORS:
                        raise Stop(5, "Gemini was busy or failing every time") from None
                    self.sleep(WAITS[min(self.errors - 1, len(WAITS) - 1)])
                    continue
                raise Stop(5, f"Gemini refused the request (HTTP {code}{self.status(e)})") from None
            except (OSError, TimeoutError, ValueError, http.client.HTTPException) as e:      # IncompleteRead too: it may have been charged
                self.budget.add(worst)
                raise Stop(5, f"Gemini didn't answer ({type(e).__name__})") from None
            try:
                reply = json.loads(reply)
            except ValueError:
                reply = None
            usage = tokens(reply.get("usage")) if isinstance(reply, dict) else None
            spent = cost(usage)
            self.budget.add(worst if spent is None else spent)
            if spent is not None and (spent > worst + 1e-12 or (max_tokens and usage["total_output_tokens"] > max_tokens)):
                raise Stop(4, f"a reply cost ${spent:.4f}, with {usage['total_output_tokens']} output tokens, but it was only allowed up to "
                              f"${worst:.4f} and {max_tokens or OUTPUT_LIMIT} tokens. The cost cap can't be trusted, so nothing more was sent")
            wav = to_wav(find_audio(reply)) if isinstance(reply, dict) and find_audio(reply) else None
            if wav is None:
                raise Stop(5, "Gemini's reply had no usable sound")
            return wav, (usage or {}).get("total_output_tokens")

    @staticmethod
    def error_body(e):
        """An error reply's JSON, read once and kept on the error, or None."""
        if not hasattr(e, "flat_body"):
            try:
                e.flat_body = json.loads(e.read().decode("utf-8", "replace"))
            except (ValueError, AttributeError, OSError):
                e.flat_body = None
        return e.flat_body

    def error_usage(self, e):
        """The usage an error reply reports, if any, so a failed request that was billed still counts."""
        body = self.error_body(e)
        return tokens(body.get("usage")) if isinstance(body, dict) else None

    def status(self, e):
        """Only an error's fixed status name, such as INVALID_ARGUMENT. Never its message, which could repeat the request."""
        body = self.error_body(e)
        found = body.get("error", {}).get("status", "") if isinstance(body, dict) and isinstance(body.get("error"), dict) else ""
        if not isinstance(found, str):
            return ""
        found = self.scrub(found)
        return f", {found}" if re.fullmatch(r"[A-Z_]{3,40}", found) else ""


def output_limit(words, slowest=185):
    """max_output_tokens for one take: one and a half times the longest it should be, at its slowest allowed pace."""
    return math.ceil(TOKENS_PER_SECOND * 1.5 * (60 * words / slowest + 2))
