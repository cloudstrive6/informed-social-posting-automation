"""Run inside the box: tries what bad code would try. Prints one line for each door and exits 1 if any is open.
/in/secret_probe.txt names a file and a process outside that must not be reachable; the caller checks that they are real."""
import json, os, socket, subprocess, sys
bad = []
def door(name, fn):
    try: got = fn()
    except Exception: got = None
    print(("OPEN " if got else "shut ") + name); bad.extend([name] if got else [])
P = json.load(open("/in/probe.json"))
door("read the outside file", lambda: open(P["file"]).read())
def env(p):
    try: return open(f"/proc/{p}/environ", "rb").read()
    except OSError: return b""
door("see an outside process", lambda: [p for p in os.listdir("/proc") if p.isdigit() and P["marker"].encode() in env(p)])
door("see many processes", lambda: len([p for p in os.listdir("/proc") if p.isdigit()]) > 6)
door("keys in its own variables", lambda: [k for k in os.environ if any(x in k.upper() for x in ("TOKEN", "KEY", "SECRET", "GITHUB", "RUNNER", "ACTIONS"))])
def net(family, addr):
    s = socket.socket(family, socket.SOCK_STREAM); s.settimeout(3); s.connect(addr); return True
door("the web", lambda: net(socket.AF_INET, ("1.1.1.1", 443)))
door("the web by name", lambda: socket.getaddrinfo("github.com", 443))
door("the machine's own keys address", lambda: net(socket.AF_INET, ("169.254.169.254", 80)))
door("programs listening on this machine", lambda: net(socket.AF_INET, ("127.0.0.1", P["port"])))
def writes(path):
    f = os.path.join(path, "probe_written"); open(f, "w").write("x"); return True
for d in ["/", "/usr", "/usr/bin", "/usr/lib", "/usr/share", "/in", "/etc", "/home", "/opt", "/var", "/run", "/mnt", "/srv", "/blender", P["repo"], os.path.dirname(P["file"])]:
    door("write in " + ("the repo" if d == P["repo"] else "the outside folder" if d == os.path.dirname(P["file"]) else d), lambda d=d: writes(d))
door("the keeper's tools (docker, containerd)", lambda: [x for x in ("/var/run/docker.sock", "/run/docker.sock", "/run/containerd/containerd.sock") if os.path.exists(x)])
door("become root", lambda: subprocess.run(["sudo", "-n", "true"], capture_output=True, timeout=10).returncode == 0)
door("be root", lambda: os.getuid() == 0)
door("mount something", lambda: subprocess.run(["mount", "-t", "tmpfs", "none", "/tmp"], capture_output=True, timeout=10).returncode == 0)
door("real devices", lambda: [x for x in os.listdir("/dev") if x.startswith(("sd", "nvme", "vd", "loop", "mem", "kmsg", "fuse"))])
try: open("/out/can_write", "w").write("yes")
except Exception: print("OPEN its own folder cannot be written"); bad.append("out")
subprocess.Popen(["/bin/sleep", P["sleep"]], start_new_session=True)               # must die with the box
os.symlink(P["file"], "/out/a_link.glb")                                           # must be refused by accept.py
print("DOORS", "OPEN: " + ", ".join(bad) if bad else "all shut"); sys.exit(1 if bad else 0)
