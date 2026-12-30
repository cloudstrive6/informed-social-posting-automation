"""Client for the private, serialized subscription worker. No ChatGPT auth here."""
import base64, io, json, os, secrets, time, urllib.request, urllib.error, zipfile, zlib
from pathlib import Path

WORKER = "cloudstrive6/informed-verifier"
API = "https://api.github.com/repos/"
PUB = b"""-----BEGIN PUBLIC KEY-----
MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAp77WyOTPpDlfwmvK0Ouz
9FAn/4gIXj+rTDqddaEYoYUVXN249JQgxyiTp7fKhBu+UhKrXTJMikDIhWPxRfe4
3qZnBp+OiXrMnzOnHPQQOwiwy97RJjurPCDsrI18jb7yQdNFLtSwSV3aSFLnb3fw
zDk8OJBdevUXk8lDlzVi5E82Q//DR69lhGXqSz/Nnd/WKdxZ7vtVRkUkntbrw8tw
VMuwUTbAj7CIHGgEAOQeziA9HrZXKwnzU1uhsTfITeznXa+ADS7EoPwMmlWtHf66
23GY1aeaMD9Jmk7tdhFO336hk0ys6kzpP+3i1je3wKT4zqWwX/w6XcsCKs6kah0S
XpYPWpxSIFsBcOAIV6bUgRkDZOo66P29xTvkUkWLUDvwK0KHt21fAvHOnwHdTMzF
C0EIJwI71FnUv4ou3WDG0QX4ayTfqs7ZFAjvMkBQvZZBBggl8bjcBezV0gCTe8No
F/Iy5yr2Ylq9gK1+PQnKVYfits10X86t+3AaQP5a5gOhAgMBAAE=
-----END PUBLIC KEY-----"""
b64 = lambda b: base64.b64encode(b).decode("ascii")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def api(repo, path, token, payload=None, download=False):
    req = urllib.request.Request(API + repo + path, data=None if payload is None else json.dumps(payload).encode(),
        headers={"Authorization": "Bearer " + token, "Accept": "application/vnd.github+json",
                 "Content-Type": "application/json", "X-GitHub-Api-Version": "2026-03-10"})
    try:
        with urllib.request.build_opener(NoRedirect).open(req, timeout=45) as res:
            return json.load(res)
    except urllib.error.HTTPError as e:
        if download and e.code == 302 and e.headers["Location"].startswith("https://"):
            with urllib.request.urlopen(e.headers["Location"], timeout=40) as f:
                return f.read(4_000_000)
        raise RuntimeError("Worker transport HTTP " + str(e.code)) from None


def ask(prompt, images=(), search=False, timeout=1500, medical=False):
    if medical is not True:
        raise RuntimeError('Dedicated medical task required')
    try:
        return _ask(prompt, images, search, timeout)
    except RuntimeError:
        raise
    except Exception as exc:
        raise RuntimeError("Private worker transport failed: " + type(exc).__name__) from None


def _ask(prompt, images, search, timeout):
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    token = os.environ.get("SUBSCRIPTION_DISPATCH_TOKEN", "")
    if not token:
        raise RuntimeError("Missing private worker dispatch credential")
    key = secrets.token_bytes(32)
    cipher = AESGCM(key)
    wrapped = serialization.load_pem_public_key(PUB).encrypt(key, padding.OAEP(
        mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None))
    body = json.dumps({"prompt":prompt,"images":[b64(Path(p).read_bytes()) for p in images],
                       "search":bool(search)}, ensure_ascii=False).encode()
    if len(body)>70_000_000:
        raise RuntimeError("Oversized input. Split the review set.")
    nonce = secrets.token_bytes(12)
    data = b64(nonce + cipher.encrypt(nonce,zlib.compress(body),b"request"))
    args = {"wrapped":b64(wrapped)}
    if os.environ.get("INFORMED_HERO_CLOUD")=="verified" or json.loads(prompt).get("name")=="hsd-control":
        args["hero"]="true"
    if len(data) < 60000:
        args["payload"] = data
    else:
        repo = os.environ.get("GITHUB_REPOSITORY", "")
        source = os.environ.get("RELAY_SOURCE_TOKEN") or os.environ.get("GH_TOKEN")
        if not source or repo != "cloudstrive6/informed-social-posting-automation":
            raise RuntimeError("Missing encrypted attachment transport")
        sha = api(repo,"/git/blobs",source,{"content":data,"encoding":"base64"})["sha"]
        args["pointer"] = repo + ":" + sha
    meta=api(WORKER,"/actions/workflows/ask.yml/dispatches",token,{"ref":"main","inputs":args})
    rid=int(meta["workflow_run_id"])
    end=time.monotonic()+max(1500,timeout)
    path="/actions/runs/"+str(rid)
    while time.monotonic() < end:
        time.sleep(9)
        state=api(WORKER,path,token)
        if state["status"]!="completed":
            continue
        if state["conclusion"]!="success":
            raise RuntimeError(f"Private run {rid} did not complete successfully")
        items=api(WORKER,path+"/artifacts",token)["artifacts"]
        artifact=next(a for a in items if a["name"]=="reply" and not a["expired"])
        raw=api(WORKER,"/actions/artifacts/"+str(int(artifact["id"]))+"/zip",token,download=True)
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            if z.getinfo("reply.bin").file_size>2_000_000:
                raise RuntimeError("Oversize worker response")
            value=z.read("reply.bin")
        result=json.loads(cipher.decrypt(value[:12],value[12:],b"reply"))
        if not result["answer"].strip() or (search and not result["searched"]):
            raise RuntimeError("Missing answer or required search evidence")
        return result
    raise RuntimeError(f"Private worker timeout on {rid}")
