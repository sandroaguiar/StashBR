const $ = (s) => document.querySelector(s);
const send = (m) => chrome.runtime.sendMessage(m);

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function btn(label, onClick, cls = "small") {
  const b = el("button", cls, label);
  b.addEventListener("click", onClick);
  return b;
}

function videoLabel(container, quality) {
  return (container || "mp4").toUpperCase() + (quality && quality !== "best" ? " " + quality + "p" : "");
}
function kindLabel(kind, container, quality) {
  return kind === "video" || kind === "mp4" ? videoLabel(container || "mp4", quality) : String(kind || "").toUpperCase();
}
const VIDEO_NOTES = {
  mp4: "H.264 + AAC quando disponível (toca em qualquer lugar). Acima de 1080p o YouTube só tem VP9/AV1.",
  mkv: "Melhor qualidade, sem conversão (VP9/AV1 + Opus). Toca no VLC, mpv, MPC.",
  webm: "VP9 + Opus, o formato do próprio YouTube. Bom para navegadores e VLC.",
  avi: "AVI reconverte o vídeo com o ffmpeg: é lento e perde um pouco de qualidade. Use só se algum aparelho exigir.",
};

// ---------------- settings ----------------
async function renderSettings() {
  const s = await chrome.storage.local.get([
    "mode", "folder", "audioFolder", "audioSame", "cookiesSource", "cookiesFile", "cookiesAlways", "lastFormat",
    "videoContainer", "videoQuality", "duplicates",
  ]);
  $("#duplicates").value = s.duplicates || "keep";
  const vc = s.videoContainer || "mp4", vq = s.videoQuality || "best";
  $("#videoContainer").value = vc;
  $("#videoQuality").value = vq;
  $("#videoNote").textContent = VIDEO_NOTES[vc] || "";
  $("#videoNote").classList.toggle("warn", vc === "avi");

  const mode = s.mode || "folder";
  document.querySelectorAll(".seg button").forEach((b) => b.classList.toggle("on", b.dataset.mode === mode));
  $("#folders").hidden = mode !== "folder";
  $("#askNote").hidden = mode !== "ask";

  const vp = $("#videoPath");
  vp.textContent = s.folder || "Não definida: será perguntada uma vez";
  vp.title = s.folder || "";
  vp.classList.toggle("dim", !s.folder);
  $("#pickVideo").textContent = s.folder ? "Alterar" : "Definir";

  const audioSame = s.audioSame !== false || !s.audioFolder;
  const ap = $("#audioPath");
  ap.textContent = audioSame ? "Igual à de vídeo" : s.audioFolder;
  ap.title = audioSame ? "" : s.audioFolder;
  ap.classList.toggle("dim", audioSame);
  $("#pickAudio").textContent = audioSame ? "Definir" : "Alterar";
  $("#resetAudio").hidden = audioSame;

  const src = s.cookiesSource || "none";
  $("#cookieSource").value = src;
  $("#cookieFileRow").hidden = src !== "file";
  $("#cookieFilePath").textContent = s.cookiesFile || "Nenhum arquivo escolhido";
  $("#cookieFilePath").title = s.cookiesFile || "";
  $("#cookieFilePath").classList.toggle("dim", !s.cookiesFile);
  $("#cookieAlwaysRow").hidden = src === "none";
  $("#cookieAlways").checked = !!s.cookiesAlways;
  const chromiumWarn = ["chrome", "edge", "brave", "opera", "vivaldi", "chromium", "whale"].includes(src);
  $("#cookieNote").textContent =
    src === "none"
      ? "Para vídeos com restrição de idade, só para membros ou privados. Desligado: esses downloads vão falhar."
      : chromiumWarn
      ? "Navegadores Chromium bloqueiam e criptografam os cookies no Windows. Se falhar, feche totalmente esse navegador, ou use Firefox / um arquivo cookies.txt."
      : src === "file"
      ? "Exporte um cookies.txt do youtube.com (com uma extensão de cookies.txt) enquanto estiver logado."
      : "Usados só quando o vídeo exige login, a menos que 'todos os downloads' esteja marcado.";
  $("#cookieNote").classList.toggle("warn", chromiumWarn);

  $("#lastFmt").textContent = kindLabel(s.lastFormat || "video", vc, vq);
}

document.querySelectorAll(".seg button").forEach((b) =>
  b.addEventListener("click", async () => {
    await chrome.storage.local.set({ mode: b.dataset.mode });
    renderSettings();
  })
);

async function pickInto(key, title) {
  const cur = (await chrome.storage.local.get(key))[key];
  const res = await send({ type: "pickFolder", initial: cur, title });
  if (res && res.folder) {
    const patch = { [key]: res.folder, mode: "folder" };
    if (key === "audioFolder") patch.audioSame = false;
    await chrome.storage.local.set(patch);
  }
  renderSettings();
}
$("#videoQuality").addEventListener("change", (e) => chrome.storage.local.set({ videoQuality: e.target.value }));
$("#videoContainer").addEventListener("change", (e) => chrome.storage.local.set({ videoContainer: e.target.value }));

$("#duplicates").addEventListener("change", (e) => chrome.storage.local.set({ duplicates: e.target.value }));

$("#pickVideo").addEventListener("click", () => pickInto("folder", "Pasta para vídeos"));
$("#pickAudio").addEventListener("click", () => pickInto("audioFolder", "Pasta para áudio (MP3 / WAV)"));
$("#resetAudio").addEventListener("click", async () => {
  await chrome.storage.local.set({ audioSame: true });
  renderSettings();
});
for (const [id, key] of [["#videoPath", "folder"], ["#audioPath", "audioFolder"]]) {
  $(id).addEventListener("click", async () => {
    const v = (await chrome.storage.local.get(key))[key];
    if (v && !$(id).classList.contains("dim")) send({ type: "reveal", folder: v });
  });
}

$("#cookieSource").addEventListener("change", async (e) => {
  const v = e.target.value;
  await chrome.storage.local.set({ cookiesSource: v });
  if (v === "file" && !(await chrome.storage.local.get("cookiesFile")).cookiesFile) pickCookieFile();
  renderSettings();
});
async function pickCookieFile() {
  const cur = (await chrome.storage.local.get("cookiesFile")).cookiesFile;
  const res = await send({ type: "pickFile", initial: cur });
  if (res && res.file) await chrome.storage.local.set({ cookiesFile: res.file });
  renderSettings();
}
$("#pickCookieFile").addEventListener("click", pickCookieFile);
$("#cookieAlways").addEventListener("change", (e) => chrome.storage.local.set({ cookiesAlways: e.target.checked }));

$("#shortcuts").addEventListener("click", () => send({ type: "openShortcuts" }));
chrome.commands.getAll((cmds) => {
  const c = cmds.find((x) => x.name === "download-last");
  $("#kbd").textContent = (c && c.shortcut) || "Não definido";
});

// ---------------- jobs ----------------
const TAG = (j) => [kindLabel(j.kind, j.container, j.quality), j.playlist ? "LISTA" : "", j.section ? "TRECHO" : ""].filter(Boolean).join(" · ");

function statusText(j) {
  const items = j.total > 1 ? `Item ${j.item || 1} de ${j.total} · ` : "";
  switch (j.status) {
    case "waiting": return "Aguardando você escolher a pasta…";
    case "downloading":
      if (j.stage === "retrying with login cookies") return "Precisa de login: tentando de novo com os cookies…";
      if (j.stage === "converting") return items + "Convertendo…";
      return items + `${Math.round(j.percent || 0)}%`;
    case "done":
      if (j.playlist)
        return `Concluído · ${j.count || 0} arquivo${j.count === 1 ? "" : "s"}` +
          (j.existed ? ` · ${j.existed} já existia${j.existed === 1 ? "" : "m"}` : "") +
          (j.failed ? ` · ${j.failed} indisponíve${j.failed === 1 ? "l" : "is"}` : "");
      return j.existed ? "Já existia: o arquivo anterior foi mantido" : "Concluído";
    case "cancelled": return "Cancelado";
    case "error": return j.error || "Falhou";
  }
  return "";
}

async function renderJobs() {
  const { jobs = [] } = await chrome.storage.local.get("jobs");
  const ul = $("#jobs");
  ul.textContent = "";
  $("#empty").hidden = jobs.length > 0;
  for (const j of jobs) {
    const li = el("li", j.status);
    const t = el("div", "t");
    t.append(el("span", "tag", TAG(j)), el("span", "name", j.title || (j.file ? j.file.split(/[\\/]/).pop() : j.url)));
    t.lastChild.title = j.title || j.url;
    li.append(t, el("div", "sub" + (j.status === "error" ? " err" : ""), statusText(j)));
    if (j.status === "downloading") {
      const bar = el("div", "bar");
      const fill = el("i");
      const overall = j.total > 1 ? (((j.item || 1) - 1) + (j.percent || 0) / 100) / j.total * 100 : j.percent || 0;
      fill.style.width = Math.min(100, overall) + "%";
      bar.append(fill);
      li.append(bar);
    }
    if (j.status === "error" && j.detail) {
      const d = el("details");
      d.append(el("summary", "", "Detalhes"), el("pre", "", j.detail));
      li.append(d);
    }
    const acts = el("div", "acts");
    if (j.status === "downloading" || j.status === "waiting") acts.append(btn("Cancelar", () => send({ type: "cancel", id: j.id })));
    if (j.status === "error" || j.status === "cancelled") acts.append(btn("Tentar de novo", () => send({ type: "retry", id: j.id })));
    if (j.status === "done") {
      if (j.file && !j.playlist) acts.append(btn("Abrir", () => send({ type: "open", path: j.file })));
      acts.append(btn("Mostrar na pasta", () => send({ type: "reveal", path: j.playlist ? null : j.file, folder: j.folder })));
    }
    if (acts.children.length) li.append(acts);
    ul.append(li);
  }
}

$("#clear").addEventListener("click", async () => {
  const { jobs = [] } = await chrome.storage.local.get("jobs");
  await chrome.storage.local.set({ jobs: jobs.filter((j) => j.status === "downloading" || j.status === "waiting") });
});

// ---------------- yt-dlp version ----------------
function renderYtdlp(r) {
  const line = $("#ytdlpLine");
  line.textContent = "";
  if (!r || !r.current) {
    line.append(el("span", "", "yt-dlp: não foi possível verificar a versão"));
    return;
  }
  const state = r.updateAvailable ? "atualização disponível" : r.latest ? "atualizado" : "sem acesso ao GitHub";
  line.append(el("span", "", `yt-dlp ${r.current} (${r.channel}) · ${state}`));
  line.append(btn("Verificar", () => checkYtdlp(true), "link"));
  $("#updateBanner").hidden = !r.updateAvailable;
  $("#updateText").textContent = `Atualização do yt-dlp: ${r.current} → ${r.latest}`;
}
async function checkYtdlp(force) {
  if (force) $("#ytdlpLine").firstChild && ($("#ytdlpLine").firstChild.textContent = "Verificando o yt-dlp…");
  renderYtdlp(await send({ type: "ytdlpStatus", force }));
}
$("#updateBtn").addEventListener("click", async () => {
  const b = $("#updateBtn");
  b.disabled = true;
  b.textContent = "Atualizando…";
  const r = await send({ type: "ytdlpUpdate" });
  b.disabled = false;
  b.textContent = "Atualizar";
  renderYtdlp(r);
  if (r && r.ok === false) $("#updateText").textContent = "A atualização falhou. Feche o Stacher se ele estiver baixando e tente de novo.";
});

// ---------------- init ----------------
chrome.storage.onChanged.addListener((changes) => {
  if (changes.jobs) renderJobs();
  if (Object.keys(changes).some((k) => k !== "jobs" && k !== "ytdlp")) renderSettings();
});
renderSettings();
renderJobs();
checkYtdlp(false);

send({ type: "ping" }).then((r) => {
  const ok = r && r.type === "pong" && r.ytdlp && r.ffmpeg;
  $("#health").className = "dot " + (ok ? "ok" : "bad");
  $("#health").title = ok
    ? "Helper conectado · " + ({ stacher: "usando o yt-dlp do Stacher", own: "usando a pasta tools do StashBR", path: "usando o yt-dlp do PATH" }[r.from] || "pronto")
    : r && r.type === "pong"
    ? "Helper conectado, mas o " + (!r.ytdlp ? "yt-dlp" : "ffmpeg") + " não foi encontrado. Rode o setup.bat de novo."
    : "Helper inacessível: " + ((r && r.error) || "rode o setup.bat");
});
