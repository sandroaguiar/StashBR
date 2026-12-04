"""StashBR native messaging host (based on StacherQuick by WolvePlex463).

Talks to the browser extension over stdin/stdout (native messaging framing; same for Chromium and Firefox)
and runs yt-dlp / ffmpeg / deno: Stacher7's copies if installed, else the StashBR tools folder or PATH.

One process per browser port. A download runs in a worker thread so the main loop
can still receive {"action": "cancel"} while it is running.
"""
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import threading
import time
import urllib.request

STACHER = os.path.join(os.path.expanduser("~"), ".stacher")
# Our own tools folder (next to host\), for people without Stacher.
OWN_TOOLS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools")


def find_tool(name):
    """Stacher's copy first, then StashBR's tools folder, then anything on PATH."""
    for d in (STACHER, OWN_TOOLS):
        p = os.path.join(d, name + ".exe")
        if os.path.exists(p):
            return p
    return shutil.which(name)


YTDLP = find_tool("yt-dlp")
FFMPEG = find_tool("ffmpeg")
DENO = find_tool("deno")
TOOLS_FROM = ("stacher" if YTDLP and YTDLP.startswith(STACHER)
              else "own" if YTDLP and YTDLP.startswith(OWN_TOOLS)
              else "path" if YTDLP else None)

# Video: resolution cap ("best" or a height like 1080) and output container.
QUALITIES = {"best", "2160", "1440", "1080", "720", "480", "360", "240", "144"}
CONTAINERS = {"mp4", "mkv", "webm", "avi"}


def video_args(container, quality):
    """yt-dlp options for a video download.

    -S res:H = the largest resolution not above H (or the smallest one, if none is that low).
    """
    res = "res:%s" % quality if quality in QUALITIES and quality != "best" else "res"
    if container == "webm":
        return ["-f", "bv*[ext=webm]+ba[ext=webm]/bv*+ba/b", "-S", res + ",vcodec:vp9,acodec:opus",
                "--merge-output-format", "webm"]
    if container == "mkv":
        return ["-f", "bv*+ba/b", "-S", res, "--merge-output-format", "mkv"]
    if container == "avi":
        # AVI can't hold YouTube's streams as they are: download, then re-encode with ffmpeg.
        return ["-f", "bv*+ba/b", "-S", res + ",vcodec:h264,acodec:aac", "--merge-output-format", "mkv",
                "--recode-video", "avi"]
    # mp4 (default): H.264 + AAC preferred at the chosen resolution (plays everywhere).
    return ["-f", "bv*+ba/b", "-S", res + ",vcodec:h264,acodec:aac", "--merge-output-format", "mp4"]

COOKIE_BROWSERS = {"brave", "chrome", "chromium", "edge", "firefox", "opera", "vivaldi", "whale"}
CREATE_NO_WINDOW = 0x08000000

# In %TEMP%: always writable (Windows "Controlled folder access" can block writes under Documents).
LOG = os.path.join(os.environ.get("TEMP") or os.path.dirname(os.path.abspath(__file__)), "stashbr-last-download.log")
_out_lock = threading.Lock()


def log(*parts):
    """Plain-text log of the most recent download (%TEMP%\\stashbr-last-download.log), for troubleshooting."""
    try:
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(" ".join(str(p) for p in parts) + "\n")
    except OSError:
        pass
_current = {"proc": None, "cancelled": False}


# ---------------------------------------------------------------- messaging
def send(msg):
    data = json.dumps(msg).encode("utf-8")
    with _out_lock:
        sys.stdout.buffer.write(struct.pack("<I", len(data)))
        sys.stdout.buffer.write(data)
        sys.stdout.buffer.flush()


def read():
    raw = sys.stdin.buffer.read(4)
    if len(raw) < 4:
        return None
    (n,) = struct.unpack("<I", raw)
    return json.loads(sys.stdin.buffer.read(n).decode("utf-8"))


# ---------------------------------------------------------------- dialogs
def _tk_root():
    import tkinter

    root = tkinter.Tk()
    root.withdraw()
    root.attributes("-topmost", True)
    root.update()
    return root


def pick_folder(initial=None, title="Escolha a pasta de download"):
    from tkinter import filedialog

    root = _tk_root()
    path = filedialog.askdirectory(
        parent=root,
        title=title,
        initialdir=initial if initial and os.path.isdir(initial) else os.path.expanduser("~\\Downloads"),
        mustexist=True,
    )
    root.destroy()
    return os.path.normpath(path) if path else None


def pick_file(initial=None):
    from tkinter import filedialog

    root = _tk_root()
    path = filedialog.askopenfilename(
        parent=root,
        title="Escolha um arquivo cookies.txt",
        initialdir=os.path.dirname(initial) if initial else os.path.expanduser("~\\Downloads"),
        filetypes=[("Arquivo de cookies", "*.txt"), ("Todos os arquivos", "*.*")],
    )
    root.destroy()
    return os.path.normpath(path) if path else None


# ---------------------------------------------------------------- friendly errors
ERRORS = [
    # (pattern, message, needs_login)
    (r"Failed to decrypt with DPAPI|app.bound|AppBound", "Este navegador criptografa os cookies e o yt-dlp não consegue lê-los. Escolha Firefox ou um arquivo cookies.txt em Cookies de login.", False),
    (r"could not copy .*cookie database|cookie database is locked|database is locked", "Não foi possível ler os cookies desse navegador enquanto ele está aberto. Feche-o totalmente (veja a bandeja) ou escolha Firefox / um arquivo cookies.txt.", False),
    (r"could not find .* cookies database|no cookies found|failed to find .*profile", "Nenhum cookie encontrado para esse navegador. Ele está instalado e com login no YouTube?", False),
    (r"Private video", "Este vídeo é privado. Se a sua conta tem acesso, configure os Cookies de login.", True),
    (r"confirm your age|age.restricted|inappropriate for some users", "Vídeo com restrição de idade: precisa do seu login no YouTube. Configure os Cookies de login no popup.", True),
    (r"members.only|Join this channel|available to this channel's members", "Vídeo só para membros: precisa dos Cookies de login de uma conta que seja membro.", True),
    (r"not a bot|confirm you.re not a bot", "O YouTube pediu uma verificação anti-robô. Configure os Cookies de login ou atualize o yt-dlp.", True),
    (r"Sign in to|login required|account.*required", "Este vídeo exige login. Configure os Cookies de login no popup.", True),
    (r"live event will begin|Premieres in|This live stream recording is not available", "Esta transmissão ou estreia ainda não começou (ou não foi salva).", False),
    (r"Video unavailable|video is unavailable|This video has been removed|no longer available|not available in your country|Incomplete YouTube ID", "Vídeo indisponível: removido, bloqueado na sua região, ou o link está errado.", False),
    (r"Unsupported URL|is not a valid URL", "O yt-dlp não consegue baixar esse link.", False),
    (r"Requested format is not available", "Esse formato não está disponível para este vídeo. Tente outro formato ou atualize o yt-dlp.", False),
    (r"HTTP Error 403", "O YouTube recusou o download (403). Atualizar o yt-dlp costuma resolver.", False),
    (r"HTTP Error 429|Too Many Requests", "O YouTube está limitando seus downloads. Espere um pouco ou configure os Cookies de login.", False),
    (r"Errno 28|No space left", "O disco está cheio.", False),
    (r"Errno 13|Permission denied|being used by another process", "Não foi possível gravar o arquivo: sem permissão, ou o arquivo está aberto em outro programa.", False),
    (r"ffmpeg not found|ffprobe and ffmpeg not found|ffmpeg is not installed", "O ffmpeg não foi encontrado. Abra o Stacher uma vez para ele reinstalar, ou coloque o ffmpeg.exe na pasta tools do StashBR.", False),
    (r"timed out|getaddrinfo|Connection reset|ConnectionError|Network is unreachable|Temporary failure", "Problema de rede. Verifique a conexão e clique em Tentar de novo.", False),
    (r"Conversion failed|Error while (?:opening|initializing) encoder|recode", "A conversão para AVI falhou. Tente MKV ou MP4.", False),
    (r"download-sections|Invalid start time|Invalid end time", "Os tempos do trecho não são válidos para este vídeo.", False),
]


def explain(text):
    for pat, msg, auth in ERRORS:
        if re.search(pat, text, re.I):
            return msg, auth
    return "O download falhou.", False


# ---------------------------------------------------------------- yt-dlp
def _secs_label(s):
    s = int(float(s))
    h, rem = divmod(s, 3600)
    m, sec = divmod(rem, 60)
    return ("%dh%02dm%02ds" % (h, m, sec)) if h else ("%dm%02ds" % (m, sec))


def build_args(msg, folder, tempdir, cookies):
    kind = msg.get("format", "video")
    if kind == "mp4":  # older extension versions
        kind = "video"
    container = msg.get("container") or "mp4"
    if container not in CONTAINERS:
        container = "mp4"
    quality = str(msg.get("quality") or "best")
    url = msg["url"]
    playlist = bool(msg.get("playlist"))
    section = msg.get("section")  # {"start": secs, "end": secs}

    # Videos carry YouTube's own quality label of the stream actually downloaded ("[1080p]",
    # "[720p60]"). It counts the SHORT side, like the resolution picker, so a vertical Short of
    # 360x640 is "[360p]" (its height would say 640). The same video in another resolution is a
    # different file, so "keep existing" only skips an identical download.
    # "& [{}]|" = the bracketed label only when YouTube gave one; otherwise nothing at all.
    res_tag = "%(requested_formats.0.format_note,format_note& [{}]|)s" if kind == "video" else ""
    if playlist:
        out = "%(playlist_title|Playlist)s/%(playlist_index|0)03d - %(title)s" + res_tag + ".%(ext)s"
    elif section:
        out = "%(title)s [trecho " + _secs_label(section["start"]) + "-" + _secs_label(section["end"]) + "]" + res_tag + ".%(ext)s"
    else:
        out = "%(title)s" + res_tag + ".%(ext)s"

    args = [
        YTDLP,
        "--encoding", "utf-8", "--newline", "--no-colors", "--no-simulate", "--progress",
        "--progress-template", "download:SQPROG %(progress._percent_str)s",
        "--print", "before_dl:SQITEM %(playlist_index|0)s/%(n_entries|0)s",
        "--print", "after_move:SQFILE %(filepath)s",
        "-P", folder,
        "-P", "temp:" + tempdir,
        "-o", out,
    ]
    args += ["--yes-playlist", "--ignore-errors"] if playlist else ["--no-playlist"]
    if FFMPEG:
        args[1:1] = ["--ffmpeg-location", FFMPEG]
    if DENO:
        args += ["--js-runtimes", "deno:" + DENO]
    if msg.get("duplicates") == "overwrite":
        args += ["--force-overwrites"]
    if section:
        args += ["--download-sections", "*%s-%s" % (section["start"], section["end"]), "--force-keyframes-at-cuts"]
    if kind == "video":
        args += video_args(container, quality)
    elif kind == "mp3":
        args += ["-f", "ba/b", "-x", "--audio-format", "mp3", "--audio-quality", "0"]
    elif kind == "wav":
        args += ["-f", "ba/b", "-x", "--audio-format", "wav"]
    else:
        raise ValueError("unknown format " + kind)
    if cookies:
        src, path = cookies.get("source"), cookies.get("file")
        if src == "file" and path:
            args += ["--cookies", path]
        elif src in COOKIE_BROWSERS:
            args += ["--cookies-from-browser", src]
    args.append(url)
    return args


def kill_tree(proc):
    try:
        subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=CREATE_NO_WINDOW)
    except Exception:
        try:
            proc.kill()
        except Exception:
            pass


def run_once(msg, folder, tempdir, cookies, playlist):
    """Run yt-dlp once. Returns (ok, info dict)."""
    # On Windows yt-dlp writes to a pipe in the old ANSI code page (cp1252), so titles with
    # accents ("É") came back garbled and the file paths it printed didn't exist. Force UTF-8.
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUTF8="1")
    args = build_args(msg, folder, tempdir, cookies)
    log("ARGS:", subprocess.list2cmdline(args))
    proc = subprocess.Popen(
        args,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
        creationflags=CREATE_NO_WINDOW, text=True, encoding="utf-8", errors="replace", env=env,
    )
    _current["proc"] = proc
    # Heartbeat: keeps Firefox's background page (and Chrome's service worker) awake during
    # long silent steps such as merging or re-encoding to AVI.
    stop_beat = threading.Event()

    def beat():
        while not stop_beat.wait(10):
            try:
                send({"type": "alive"})
            except Exception:
                return

    threading.Thread(target=beat, daemon=True).start()
    files, errors, tail, existed = [], [], [], []
    last_pct, item, total = -5.0, 0, 0
    for line in proc.stdout:
        line = line.rstrip()
        if not line:
            continue
        if not line.startswith("SQPROG"):
            log("  |", line)
        tail = (tail + [line])[-25:]
        if line.startswith("SQPROG"):
            m = re.search(r"([\d.]+)%", line)
            if m:
                pct = float(m.group(1))
                if abs(pct - last_pct) >= 2 or pct >= 100:
                    last_pct = pct
                    send({"type": "progress", "percent": pct, "item": item, "total": total,
                          "stage": "converting" if pct >= 100 else ""})
            continue
        if line.startswith("SQFILE "):
            files.append(line[7:].strip())
            continue
        if line.startswith("SQITEM "):
            m = re.match(r"SQITEM (\d+)/(\d+)", line)
            if m:
                item, total, last_pct = int(m.group(1)), int(m.group(2)), -5.0
                send({"type": "progress", "percent": 0, "item": item, "total": total})
            continue
        m = re.match(r"\[download\] (.+) has already been downloaded", line)
        if m:
            existed.append(m.group(1).strip())
            continue
        if line.startswith("ERROR"):
            errors.append(line)
    proc.wait()
    log("EXIT CODE:", proc.returncode)
    stop_beat.set()
    _current["proc"] = None
    text = "\n".join(errors) or "\n".join(tail[-6:])
    # A file that already existed is reported too (yt-dlp may also print it as SQFILE).
    for f in existed:
        if os.path.exists(f) and f not in files:
            files.append(f)
    files = list(dict.fromkeys(files))
    ok = proc.returncode == 0 or (playlist and files)
    return ok, {"files": files, "errors": errors, "text": text, "code": proc.returncode, "total": total,
                "existed": len(set(existed))}


def download(msg):
    _current["cancelled"] = False
    try:
        open(LOG, "w", encoding="utf-8").close()
    except OSError:
        pass
    log("MSG:", json.dumps({k: v for k, v in msg.items() if k != "cookies"}, ensure_ascii=False))
    sweep_old_temp()
    kind = msg.get("format", "video")
    playlist = bool(msg.get("playlist"))
    folder = msg.get("folder")
    if not folder:
        title = "Escolha onde salvar o %s" % ("áudio" if kind in ("mp3", "wav") else "vídeo")
        folder = pick_folder(msg.get("lastFolder"), title)
        if not folder:
            send({"type": "cancelled", "reason": "no-folder"})
            return
    try:
        os.makedirs(folder, exist_ok=True)
    except OSError as e:
        send({"type": "error", "error": "Não é possível usar essa pasta: %s" % e.strerror, "detail": str(e)})
        return
    send({"type": "started", "folder": folder})

    # "Save as a copy": download into a staging folder, then move out with " (2)", " (3)"… if needed.
    stage = os.path.join(folder, ".stashbr-%d" % os.getpid()) if msg.get("duplicates") == "rename" else None
    run_folder = stage or folder
    tempdir = os.path.join(os.environ.get("TEMP", folder), "stashbr-%d" % os.getpid())
    cookies = msg.get("cookies") or {}
    use_cookies_now = cookies.get("always") and cookies.get("source") not in (None, "", "none")
    started_at = time.time()
    try:
        ok, info = run_once(msg, run_folder, tempdir, cookies if use_cookies_now else None, playlist)
        if _current["cancelled"]:
            send({"type": "cancelled"})
            return
        friendly, needs_login = explain(info["text"])
        # Retry once with login cookies when the video needs sign-in.
        if not ok and needs_login and not use_cookies_now and cookies.get("source") not in (None, "", "none"):
            send({"type": "progress", "percent": 0, "stage": "retrying with login cookies"})
            ok, info = run_once(msg, run_folder, tempdir, cookies, playlist)
            if _current["cancelled"]:
                send({"type": "cancelled"})
                return
            friendly, needs_login = explain(info["text"])

        if ok:
            if stage:
                log("STAGE CONTENTS:", os.listdir(stage) if os.path.isdir(stage) else "(stage folder missing)")
            files = move_out(stage, folder) if stage else info["files"]
            if msg.get("duplicates", "keep") == "keep":
                # yt-dlp skips a file that is already there, but with --print it does so silently
                # (no "has already been downloaded" line). A file created before this run started
                # was already on disk: count it as "already existed", not as a new download.
                old = [f for f in files if created_before(f, started_at)]
                info["existed"] = max(info["existed"], len(old))
            log("FILES:", files, "| EXISTED:", info["existed"])
            last = files[-1] if files else None
            result = {"type": "done", "file": last, "name": os.path.basename(last) if last else None, "folder": folder,
                      "existed": info["existed"]}
            if playlist:
                result.update({
                    "folder": os.path.dirname(last) if last else folder,
                    "count": len(files),
                    "failed": len(info["errors"]),
                    "total": info["total"],
                })
            send(result)
        else:
            send({"type": "error", "error": friendly, "detail": info["text"][-1500:], "needsLogin": needs_login})
    finally:
        remove_dir(tempdir)
        if stage:
            remove_stage(stage)


def created_before(path, moment):
    """True if the file was created before `moment` (with a 2 s margin). A file yt-dlp just
    downloaded is created during the run, also when it is moved from the temp folder."""
    try:
        st = os.stat(path)
    except OSError:
        return False
    born = getattr(st, "st_birthtime", None) or st.st_ctime  # creation time on Windows
    return born < moment - 2


def unique_path(p):
    """p, or "name (2).ext", "name (3).ext"… if p is taken."""
    if not os.path.exists(p):
        return p
    base, ext = os.path.splitext(p)
    n = 2
    while os.path.exists("%s (%d)%s" % (base, n, ext)):
        n += 1
    return "%s (%d)%s" % (base, n, ext)


def stage_files(stage):
    """Finished files in the staging folder (yt-dlp's .part/.ytdl leftovers excluded)."""
    found = []
    for root, _, names in os.walk(stage):
        for n in names:
            if not n.endswith((".part", ".ytdl", ".temp")):
                found.append(os.path.join(root, n))
    return sorted(found)


def move_out(stage, folder):
    """Move everything yt-dlp finished in the staging folder into the real one, never overwriting.

    Works from what is on disk, not from the paths yt-dlp printed, so odd characters in a
    title can't make a file get lost.
    """
    out = []
    for f in stage_files(stage):
        rel = os.path.relpath(f, stage)
        dest = unique_path(os.path.join(folder, rel))
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        shutil.move(f, dest)
        out.append(dest)
    return out


def remove_stage(stage):
    """Delete the staging folder only if no finished file is left in it."""
    if not os.path.isdir(stage):
        return
    if stage_files(stage):
        return  # something couldn't be moved: leave it for the user rather than delete a video
    remove_dir(stage)


def remove_dir(path):
    import time
    for _ in range(10):  # ffmpeg can hold files for a moment after a cancel
        shutil.rmtree(path, ignore_errors=True)
        if not os.path.exists(path):
            return
        time.sleep(0.5)


def sweep_old_temp():
    import time
    base = os.environ.get("TEMP")
    if not base:
        return
    try:
        for name in os.listdir(base):
            p = os.path.join(base, name)
            if name.startswith(("stashbr-", "stacherquick-")) and os.path.isdir(p) and time.time() - os.path.getmtime(p) > 6 * 3600:
                shutil.rmtree(p, ignore_errors=True)
    except OSError:
        pass


# ---------------------------------------------------------------- yt-dlp updates
def _ver_tuple(v):
    return tuple(int(x) for x in re.findall(r"\d+", v or ""))


def ytdlp_status():
    if not YTDLP:
        return {"type": "ytdlp", "current": None, "latest": None, "channel": None, "checkError": "yt-dlp not found"}
    cur = subprocess.run([YTDLP, "--version"], capture_output=True, text=True,
                         creationflags=CREATE_NO_WINDOW, timeout=60).stdout.strip()
    nightly = bool(re.match(r"^\d{4}\.\d{2}\.\d{2}\.\d+$", cur))
    repo = "yt-dlp/yt-dlp-nightly-builds" if nightly else "yt-dlp/yt-dlp"
    latest = None
    try:
        req = urllib.request.Request(
            "https://api.github.com/repos/%s/releases/latest" % repo,
            headers={"User-Agent": "StashBR", "Accept": "application/vnd.github+json"},
        )
        with urllib.request.urlopen(req, timeout=15) as r:
            latest = json.load(r).get("tag_name")
    except Exception as e:
        return {"type": "ytdlp", "current": cur, "channel": "nightly" if nightly else "stable", "latest": None, "checkError": str(e)}
    return {
        "type": "ytdlp", "current": cur, "latest": latest, "channel": "nightly" if nightly else "stable",
        "updateAvailable": bool(latest) and _ver_tuple(latest) > _ver_tuple(cur),
    }


def ytdlp_update():
    r = subprocess.run([YTDLP, "-U"], capture_output=True, text=True, creationflags=CREATE_NO_WINDOW, timeout=300)
    out = (r.stdout + r.stderr).strip()
    st = ytdlp_status()
    st["type"] = "ytdlpUpdated"
    st["ok"] = r.returncode == 0
    st["log"] = out[-800:]
    return st


# ---------------------------------------------------------------- main loop
def main():
    worker = None
    while True:
        msg = read()
        if msg is None:
            # Browser closed the port: stop any running download.
            if _current["proc"]:
                _current["cancelled"] = True
                kill_tree(_current["proc"])
            if worker:
                worker.join(timeout=10)
            return
        action = msg.get("action")
        try:
            if action == "ping":
                send({"type": "pong", "ytdlp": bool(YTDLP), "ffmpeg": bool(FFMPEG), "deno": bool(DENO), "from": TOOLS_FROM})
            elif action == "pickFolder":
                send({"type": "folder", "folder": pick_folder(msg.get("initial"), msg.get("title") or "Escolha a pasta de download")})
            elif action == "pickFile":
                send({"type": "file", "file": pick_file(msg.get("initial"))})
            elif action == "reveal":
                path = msg.get("path")
                if path and os.path.exists(path):
                    subprocess.Popen(["explorer", "/select,", path])
                elif msg.get("folder") and os.path.isdir(msg["folder"]):
                    os.startfile(msg["folder"])
                send({"type": "ok"})
            elif action == "open":
                path = msg.get("path")
                if path and os.path.exists(path):
                    os.startfile(path)
                    send({"type": "ok"})
                else:
                    send({"type": "error", "error": "Esse arquivo não existe mais."})
            elif action == "ytdlpStatus":
                send(ytdlp_status())
            elif action == "ytdlpUpdate":
                send(ytdlp_update())
            elif action == "download":
                worker = threading.Thread(target=_safe_download, args=(msg,), daemon=True)
                worker.start()
            elif action == "cancel":
                _current["cancelled"] = True
                if _current["proc"]:
                    kill_tree(_current["proc"])
                else:
                    send({"type": "cancelled"})
            else:
                send({"type": "error", "error": "unknown action"})
        except Exception as e:  # report instead of dying silently
            send({"type": "error", "error": "%s: %s" % (type(e).__name__, e)})


def _safe_download(msg):
    try:
        download(msg)
    except Exception as e:
        send({"type": "error", "error": "Erro no helper: %s" % e, "detail": repr(e)})


if __name__ == "__main__":
    main()
