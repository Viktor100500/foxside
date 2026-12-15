#!/usr/bin/python3
"""Install the user-level companion on Linux with Firefox Flatpak. No root required."""
from pathlib import Path
import json, os, shutil, subprocess, sys, zipfile, hashlib

SRC=Path(__file__).resolve().parent
HOME=Path.home()
BASE=HOME/".local/share/foxside-codex"
FF=HOME/".var/app/org.mozilla.firefox"
SERVICE=HOME/".config/systemd/user"
HOST="local.foxside.codex"
ID="foxside-codex@local.invalid"
MANIFESTS=[FF/p/"native-messaging-hosts"/(HOST+".json") for p in (".mozilla","config/mozilla")]
RELAY=FF/"foxside-codex-relay.py"
UNIT="foxside-codex"
MCP="firefox_local"
CLI=shutil.which("codex") or str(HOME/".local/bin/codex")
MCP_ARGS=["-I",str(BASE/"mcp.py")]
MARK="# Foxside local v1"
SOCKET=SERVICE/(UNIT+".socket")
APP=SERVICE/(UNIT+".service")
ARCHIVE="Foxside-Firefox.zip"
SKILL=Path(os.environ.get("CODEX_HOME") or HOME/".codex")/"skills"/"firefox-agent"
SKILL_FILES=["SKILL.md","agents/openai.yaml"]

def ctl(*args):
    subprocess.run(["systemctl","--user",*args],check=True)

def mcp_config():
    p=subprocess.run([CLI,"mcp","get",MCP,"--json"],capture_output=True,text=True)
    if p.returncode: return None
    return json.loads(p.stdout).get("transport",{}).get("args",[])

def guard():
    for p in (APP,SOCKET):
        if p.exists() and not p.read_text().startswith(MARK): raise RuntimeError(str(p))
    for p in MANIFESTS:
        if p.exists() and json.loads(p.read_text()).get("path")!=str(RELAY): raise RuntimeError(str(p))
    if RELAY.exists() and 'foxside-codex@local.invalid' not in RELAY.read_text(): raise RuntimeError(str(RELAY))
    if BASE.exists() and not (BASE/"installed").exists(): raise RuntimeError(str(BASE))

def build(target):
    with zipfile.ZipFile(target,"w") as archive:
        for f in sorted((SRC/"extension").iterdir()):
            if f.is_file() and f.suffix in {".js",".html",".css",".json",".svg"}:
                info=zipfile.ZipInfo(f.name)
                info.external_attr=0o100644 << 16
                archive.writestr(info,f.read_bytes())

def install():
    if not sys.platform.startswith("linux"): raise RuntimeError("Foxside requires Linux.")
    if sys.version_info<(3,11): raise RuntimeError("Python 3.11+ required.")
    guard()
    saved=json.loads((BASE/"skill-hashes").read_text()) if (BASE/"skill-hashes").is_file() else {}
    for name in SKILL_FILES:
        dest=SKILL/name
        if dest.exists() and digest(dest)!=saved.get(name): raise RuntimeError("Skill name already in use: "+str(dest))
    if not FF.is_dir() or not Path(CLI).is_file(): raise RuntimeError("Firefox Flatpak and Codex CLI are required.")
    if mcp_config() not in (None,MCP_ARGS): raise RuntimeError("The name firefox_local is already in use.")
    BASE.mkdir(parents=True,mode=0o700,exist_ok=True)
    (BASE/"installed").write_text(MARK)
    (BASE/"sessions").mkdir(mode=0o700,exist_ok=True)
    for f in ("mcp.py","bridge.py"):
        shutil.copyfile(SRC/"host"/f,BASE/f)
    link=BASE/"codex"
    if link.is_symlink(): link.unlink()
    link.symlink_to(CLI)
    shutil.copyfile(SRC/"host/relay.py",RELAY); RELAY.chmod(0o700)
    manifest={"name":HOST,"description":"Foxside for Firefox","type":"stdio","path":str(RELAY),"allowed_extensions":[ID]}
    for path in MANIFESTS:
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_text(json.dumps(manifest,indent=2))
    SERVICE.mkdir(parents=True,exist_ok=True)
    SOCKET.write_text(MARK+"""
[Unit]
Description=Foxside native messaging socket
[Socket]
ListenStream=%t/app/org.mozilla.firefox/foxside.sock
SocketMode=0600
DirectoryMode=0700
RemoveOnStop=yes
[Install]
WantedBy=sockets.target
""")
    APP.write_text(MARK+"""
[Unit]
Description=Foxside local Codex companion
[Service]
ExecStart=/usr/bin/python3 -I "%h/.local/share/foxside-codex/bridge.py"
UMask=0077
NoNewPrivileges=yes
""")
    ctl("daemon-reload")
    ctl("enable","--now",SOCKET.name)
    if not mcp_config():
        subprocess.run([CLI,"mcp","add",MCP,"--","/usr/bin/python3",*MCP_ARGS],check=True)
    if mcp_config()!=MCP_ARGS: raise RuntimeError("Could not register the MCP server.")
    folder=Path(subprocess.check_output(["xdg-user-dir","DOWNLOAD"],text=True).strip())/"Foxside"
    folder.mkdir(parents=True,exist_ok=True)
    target=folder/ARCHIVE
    if target.exists() and (not (BASE/"archive").exists() or (BASE/"archive").read_text()!=digest(target)):
        raise RuntimeError("File already exists: "+str(target))
    build(target)
    (BASE/"archive").write_text(digest(target))
    for name in SKILL_FILES:
        (SKILL/name).parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(SRC/"firefox-agent"/name,SKILL/name)
    (BASE/"skill-hashes").write_text(json.dumps({name:digest(SKILL/name) for name in SKILL_FILES}))
    print("Local companion ready. If you installed Foxside from Mozilla Add-ons, reload the extension.")
    print("To test an unsigned build, load this temporary add-on at about:debugging#/runtime/this-firefox",target)

def digest(path): return hashlib.sha256(path.read_bytes()).hexdigest()

def remove():
    guard()
    if not (BASE/"installed").exists():return
    if mcp_config()==MCP_ARGS: subprocess.run([CLI,"mcp","remove",MCP],check=True)
    if SOCKET.exists():ctl("disable","--now",SOCKET.name)
    if APP.exists():ctl("stop",APP.name)
    for p in [APP,SOCKET,RELAY,*MANIFESTS]: p.unlink(missing_ok=True)
    ctl("daemon-reload")
    target=Path(subprocess.check_output(["xdg-user-dir","DOWNLOAD"],text=True).strip())/"Foxside"/ARCHIVE
    if target.is_file() and (BASE/"archive").exists() and (BASE/"archive").read_text()==digest(target):
        target.unlink()
        if not any(target.parent.iterdir()):target.parent.rmdir()
    if (BASE/"skill-hashes").is_file():
        saved=json.loads((BASE/"skill-hashes").read_text())
        for name in SKILL_FILES:
            dest=SKILL/name
            if dest.is_file() and digest(dest)==saved.get(name):dest.unlink()
        for d in (SKILL/"agents",SKILL):
            if d.is_dir() and not any(d.iterdir()):d.rmdir()
    for f in ("mcp.py","bridge.py","installed","codex","archive","skill-hashes"): (BASE/f).unlink(missing_ok=True)
    for d in (BASE/"sessions",BASE):
        if d.is_dir() and not any(d.iterdir()):d.rmdir()
    print("Companion removed. Codex CLI history was preserved.")

if __name__=="__main__":
    os.umask(0o077)
    if sys.argv[1:]==["--remove"]: remove()
    elif sys.argv[1:]==["--build"]:
        build(Path.cwd()/ARCHIVE)
        print(Path.cwd()/ARCHIVE)
    elif not sys.argv[1:]: install()
    else: raise SystemExit("python3 setup.py [--build | --remove]")
