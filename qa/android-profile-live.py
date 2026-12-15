"""One disposable profile, Android 15 emulator only. Never log response bodies, UI trees, credentials or text input."""
import json, re, secrets, signal, subprocess, sys, time
from urllib import request, error
from xml.etree import ElementTree as ET

PKG = "io.github.valdrmarr.ironjoker.preview"
URL = "https://iron-joker-playtest.vesternblack.workers.dev/api/profile"
stage = "start"

def step(text):
    global stage
    stage = text
    print("Android guest test /", text, flush=True)

def require(value):
    if not value:
        raise RuntimeError()

class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

def api(op, **fields):
    req = request.Request(URL, data=json.dumps(dict(op=op, **fields)).encode(), headers={
        "Origin": "https://localhost", "Content-Type": "application/json",
        "User-Agent": "Iron-Joker-Android-Integration/0.6.4"})
    try:
        response = request.build_opener(NoRedirect).open(req, timeout=12)
    except error.HTTPError as ex:
        response = ex
    with response:
        return response.status, json.loads(response.read())

def adb(*args, stdin=None):
    cmd = ["adb", *args]
    p = subprocess.run(cmd, input=stdin, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=30)
    require(p.returncode == 0)
    return p.stdout

def shell(*args):
    return adb("shell", *args)

def nodes():
    # Keep the accessibility hierarchy in memory. Never print XML or Android logs.
    raw = adb("shell", "-tt", "uiautomator", "dump", "/dev/tty")
    if b"<hierarchy" not in raw:
        return []
    tree = ET.fromstring(raw[raw.index(b"<hierarchy"):raw.rindex(b"</hierarchy>")+12])
    return [n.attrib for n in tree.iter("node") if n.get("package")==PKG]

def text(n):
    return (n.get("text","") or n.get("content-desc","")).strip()

def element(ui,label,identifier="",cls=""):
    matches = [n for n in ui if (
        (identifier and n.get("resource-id","").split("/")[-1] == identifier) or
        (label and label in (n.get("text","").strip(), n.get("content-desc","").strip())) or
        (cls and n.get("class","").endswith(cls) and not label))]
    def score(n):
        return (n.get("clickable")=="true", n.get("class","").endswith(cls or "Button"),
                n.get("enabled")=="true")
    return max(matches,key=score) if matches else None

def wait_for(predicate, seconds=38):
    deadline=time.monotonic()+seconds
    while time.monotonic() < deadline:
        time.sleep(0.65)
        try:
            ui = nodes()
        except (ET.ParseError,ValueError,RuntimeError,subprocess.TimeoutExpired):
            continue
        result = predicate(ui)
        if result:
            return result
    raise RuntimeError()

def tap(n):
    x,y,X,Y = map(int,re.findall(r"-?\d+",n["bounds"]))
    require(0 <= x < X and 0 <= y < Y)
    shell("input","tap",str((x+X)//2),str((y+Y)//2))
    time.sleep(0.5)

def click(label,identifier=""):
    tap(wait_for(lambda ui: element(ui,label,identifier)))

def field(ui):
    candidates = [n for n in ui if n.get("class","").endswith("EditText")]
    passwords = [n for n in candidates if n.get("password")=="true" or n.get("resource-id","").endswith("profile-key")]
    return passwords[0] if passwords else (candidates[0] if len(candidates)==1 else None)

def type_secret(key):
    # No key in the host command line. Only the application's password field is focused.
    data=key.replace("-","")
    require(re.fullmatch(r"IJ[A-F0-9]{32}",data))
    selected = wait_for(lambda ui: field(ui) if (field(ui) or {}).get("focused")=="true" else None)
    require(selected.get("package")==PKG)
    adb("shell","-T",stdin=("input text "+data+"\n").encode())
    time.sleep(0.8)
    if b"mInputShown=true" in shell("dumpsys","input_method"):
        shell("input","keyevent","KEYCODE_BACK")
        time.sleep(0.6)

def launch():
    shell("am","start","-W","-n",PKG+"/io.github.valdrmarr.ironjoker.MainActivity")
    time.sleep(4)

def challenge(ui):
    return field(ui) if element(ui,"Войти","profile-submit") else None

def stats(ui,name,identifier):
    labels=" ".join(text(n) for n in ui)
    return name in labels and identifier in labels and "1000" in labels and element(ui,"Управление","profile-settings")

def flow(created):
    key,token=created["key"],created["session"]
    user=created["profile"]
    require(user["rating"]==1000 and user["games"]==0 and user["rated"]==0)
    step("Initial rating verified, submitting recovery key in installed app")
    type_secret(key)
    click("Войти","profile-submit")
    wait_for(lambda ui: stats(ui,user["name"],user["id"]))
    step("Login passed with matching player ID, name and rating")
    updated = user["name"]+"B"
    status,change=api("rename",session=token,name=updated)
    require(status==200 and change["profile"]["name"]==updated)
    step("External session renamed account, restarting Android app")
    time.sleep(2)
    shell("am","force-stop",PKG)
    launch()
    click("Мой профиль","profile-open")
    settings=wait_for(lambda ui: stats(ui,updated,user["id"]))
    step("Saved Android session, cross-device name and rating passed")
    tap(settings)
    click("Удалить профиль","profile-delete")
    wait_for(lambda ui: field(ui) if element(ui,"Удалить профиль навсегда","", "CheckBox") or
             element(ui,"","","CheckBox") else None)
    tap(wait_for(field))
    type_secret(key)
    tap(wait_for(lambda ui: element(ui,"","","CheckBox") or element(ui,"Удалить профиль навсегда")))
    step("Submitting account deletion through the app")
    click("Удалить профиль","profile-submit")
    wait_for(lambda ui: element(ui,"Войти по ключу","profile-login"))
    require(api("me",session=token)[0]==401)
    step("App deletion passed, external session revoked")

def cleanup(created):
    key,token=created["key"],created["session"]
    for attempt in range(3):
        try:
            if api("me",session=token)[0]!=401:
                print("Android guest test / Fallback deletion via API",flush=True)
                require(api("delete",session=token,key=key)[0] in (200,401))
            require(api("me",session=token)[0]==401)
            require(api("login",key=key)[0]==403)
            print("Android guest test / CLEAN. Deletion, session and recovery key revocation confirmed",flush=True)
            return
        except Exception:
            time.sleep(1.5)
    print("Android guest test / CLEANUP NOT CONFIRMED",flush=True)
    raise RuntimeError()

def main():
    step("Verifying emulator and public leaderboard")
    require(any(shell("getprop",n).strip()==b"1" for n in ("ro.kernel.qemu","ro.boot.qemu")))
    status,data=api("top")
    require(status==200 and isinstance(data["top"],list))
    shell("svc","power","stayon","true")
    shell("input","keyevent","KEYCODE_WAKEUP")
    shell("wm","dismiss-keyguard")
    shell("settings","put","secure","show_ime_with_hard_keyboard","0")
    adb("install","-r","Iron-Joker-0.6.4-beta.apk")
    step("Installed released package, opening guest profile")
    launch()
    click("Профиль","profile-open")
    step("Opening login form before creating any account")
    click("Войти по ключу","profile-login")
    tap(wait_for(challenge))
    wait_for(lambda ui: (field(ui) or {}).get("focused")=="true")
    step("Login field focused, creating one temporary profile")
    status,created=api("create",name="QA"+secrets.token_hex(4))
    try:
        require(status==200)
        flow(created)
    finally:
        if created.get("session") and created.get("key"):
            cleanup(created)

def interrupted(*args):
    raise InterruptedError()
signal.signal(signal.SIGTERM,interrupted)
try:
    main()
    step("PASS. No credentials, screenshots or UI dumps published")
except BaseException:
    print("Android guest test / Failed at static checkpoint:",stage,flush=True)
    sys.exit(1)
finally:
    try:
        shell("pm","clear",PKG)
    except Exception:
        pass
