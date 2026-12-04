const HOST = "com.stashbr.host";
const AUDIO = new Set(["mp3", "wav"]);
const QUALITIES = ["2160", "1440", "1080", "720", "480", "360"];
const YT_PATTERNS = ["*://*.youtube.com/*", "*://youtu.be/*"];
const CTX = ["link", "page", "video", "frame"];
// Firefox exposes the promise-based "browser" namespace too; "chrome" works in both.
const API = typeof browser !== "undefined" ? browser : chrome;
const IS_FIREFOX = /Firefox\//.test(navigator.userAgent);

// "mp4" was the video kind in versions up to 2.2; it is now "video" (container chosen in the popup).
function normKind(k) {
  if (k === "mp4") return "video";
  return k === "video" || AUDIO.has(k) ? k : null;
}
function videoLabel(container, quality) {
  return (container || "mp4").toUpperCase() + (quality && quality !== "best" ? " " + quality + "p" : "");
}
function kindLabel(kind, container, quality) {
  return kind === "video" ? videoLabel(container, quality) : String(kind || "").toUpperCase();
}

// ---------- settings ----------
async function getSettings() {
  const s = await chrome.storage.local.get([
    "mode", "folder", "audioFolder", "audioSame", "lastFolder",
    "cookiesSource", "cookiesFile", "cookiesAlways", "lastFormat",
    "videoContainer", "videoQuality", "duplicates",
  ]);
  return {
    mode: s.mode || "folder",
    folder: s.folder || "",
    audioFolder: s.audioFolder || "",
    audioSame: s.audioSame !== false,
    lastFolder: s.lastFolder || "",
    cookies: { source: s.cookiesSource || "none", file: s.cookiesFile || "", always: !!s.cookiesAlways },
    lastFormat: normKind(s.lastFormat) || "video",
    videoContainer: s.videoContainer || "mp4",
    videoQuality: s.videoQuality || "best",
    duplicates: s.duplicates || "keep",
  };
}

// ---------- context menu ----------
function menuTitles(s) {
  const t = { "sq-video": `Vídeo (${videoLabel(s.videoContainer, s.videoQuality)})`, "sq-pl-video": `Vídeo (${videoLabel(s.videoContainer, s.videoQuality)})` };
  t["sq-q-best"] = `${videoLabel(s.videoContainer, "best")} · melhor disponível`;
  for (const q of QUALITIES) t["sq-q-" + q] = videoLabel(s.videoContainer, q);
  return t;
}

async function buildMenus() {
  const s = await getSettings();
  const t = menuTitles(s);
  chrome.contextMenus.removeAll(() => {
    const add = (o) => chrome.contextMenus.create({ contexts: CTX, documentUrlPatterns: YT_PATTERNS, ...o }, () => void chrome.runtime.lastError);
    add({ id: "sq-root", title: "Baixar" });
    add({ id: "sq-video", parentId: "sq-root", title: t["sq-video"] });
    add({ id: "sq-q", parentId: "sq-root", title: "Vídeo em outra resolução" });
    for (const q of ["best", ...QUALITIES]) add({ id: "sq-q-" + q, parentId: "sq-q", title: t["sq-q-" + q] });
    add({ id: "sq-mp3", parentId: "sq-root", title: "MP3 (áudio)" });
    add({ id: "sq-wav", parentId: "sq-root", title: "WAV (áudio)" });
    add({ id: "sq-sep1", parentId: "sq-root", type: "separator" });
    add({ id: "sq-pl", parentId: "sq-root", title: "Baixar a lista inteira" });
    add({ id: "sq-pl-video", parentId: "sq-pl", title: t["sq-pl-video"] });
    add({ id: "sq-pl-mp3", parentId: "sq-pl", title: "MP3 (áudio)" });
    add({ id: "sq-pl-wav", parentId: "sq-pl", title: "WAV (áudio)" });
    add({ id: "sq-clip", parentId: "sq-root", title: "Recortar um trecho…" });
  });
}

async function refreshMenuTitles() {
  const t = menuTitles(await getSettings());
  for (const [id, title] of Object.entries(t)) chrome.contextMenus.update(id, { title }, () => void chrome.runtime.lastError);
}

chrome.runtime.onInstalled.addListener(buildMenus);
chrome.storage.onChanged.addListener((changes) => {
  if (changes.videoContainer || changes.videoQuality) refreshMenuTitles();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const id = String(info.menuItemId);
  if (id === "sq-clip") {
    const url = pickVideoUrl(info.linkUrl) || pickVideoUrl(info.pageUrl);
    if (!url) return notify("Nenhum vídeo aqui", "Clique com o botão direito em um vídeo, miniatura ou página de vídeo.");
    return chrome.tabs.sendMessage(tab.id, { type: "openClip", url, samePage: !info.linkUrl || pickVideoUrl(info.pageUrl) === url });
  }
  const pl = id.match(/^sq-pl-(\w+)$/);
  if (pl) {
    const url = pickPlaylistUrl(info.linkUrl) || pickPlaylistUrl(info.pageUrl);
    if (!url) return notify("Nenhuma lista aqui", "Clique com o botão direito em um link de lista, ou abra um vídeo que esteja tocando a partir de uma lista.");
    return startDownload({ url, kind: pl[1], playlist: true });
  }
  const url = pickVideoUrl(info.linkUrl) || pickVideoUrl(info.pageUrl);
  const q = id.match(/^sq-q-(\w+)$/);
  if (q) {
    if (!url) return notify("Nenhum vídeo aqui", "Clique com o botão direito em um vídeo, miniatura ou página de vídeo.");
    return startDownload({ url, kind: "video", quality: q[1] });
  }
  const kind = normKind(id.replace("sq-", ""));
  if (!kind) return;
  if (!url) return notify("Nenhum vídeo aqui", "Clique com o botão direito em um vídeo, miniatura ou página de vídeo.");
  startDownload({ url, kind });
});

// ---------- keyboard shortcut ----------
chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab && pickVideoUrl(tab.url);
  if (!url) return notify("Nenhum vídeo nesta aba", "Abra um vídeo do YouTube e use o atalho.");
  const s = await getSettings();
  const kind = command === "download-mp3" ? "mp3" : command === "download-mp4" ? "video" : s.lastFormat;
  startDownload({ url, kind });
});

// Single-video URL (drops playlist/radio params).
function pickVideoUrl(raw) {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.hostname === "youtu.be") return "https://www.youtube.com/watch?v=" + u.pathname.slice(1);
    if (!/youtube\.com$/.test(u.hostname)) return null;
    if (u.pathname === "/watch" && u.searchParams.get("v")) return "https://www.youtube.com/watch?v=" + u.searchParams.get("v");
    const m = u.pathname.match(/^\/(shorts|live|embed)\/([\w-]{6,})/);
    if (m) return "https://www.youtube.com/watch?v=" + m[2];
  } catch (_) {}
  return null;
}

function pickPlaylistUrl(raw) {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (!/youtube\.com$|youtu\.be$/.test(u.hostname)) return null;
    const list = u.searchParams.get("list");
    if (list) return "https://www.youtube.com/playlist?list=" + list;
  } catch (_) {}
  return null;
}

// ---------- messages from page script / popup ----------
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  switch (msg.type) {
    case "download": {
      const url = msg.playlist ? pickPlaylistUrl(msg.url) : pickVideoUrl(msg.url);
      const kind = normKind(msg.format);
      if (url && kind) startDownload({ url, kind, playlist: !!msg.playlist, section: msg.section || null, quality: msg.quality, container: msg.container });
      reply({ ok: !!(url && kind) });
      return;
    }
    case "cancel":
      cancelJob(msg.id);
      reply({ ok: true });
      return;
    case "retry":
      retryJob(msg.id).then(() => reply({ ok: true }));
      return true;
    case "pickFolder":
      oneShot({ action: "pickFolder", initial: msg.initial, title: msg.title }).then(reply);
      return true;
    case "pickFile":
      oneShot({ action: "pickFile", initial: msg.initial }).then(reply);
      return true;
    case "reveal":
      oneShot({ action: "reveal", path: msg.path, folder: msg.folder }).then(reply);
      return true;
    case "open":
      oneShot({ action: "open", path: msg.path }).then(reply);
      return true;
    case "ping":
      oneShot({ action: "ping" }).then(reply);
      return true;
    case "ytdlpStatus":
      ytdlpStatus(msg.force).then(reply);
      return true;
    case "ytdlpUpdate":
      oneShot({ action: "ytdlpUpdate" }).then(async (r) => {
        if (r && r.current) await chrome.storage.local.set({ ytdlp: { ...r, ts: Date.now() } });
        reply(r);
      });
      return true;
    case "openShortcuts":
      openShortcuts();
      reply({ ok: true });
      return;
  }
});

function openShortcuts() {
  if (API.commands && typeof API.commands.openShortcutSettings === "function") {
    try {
      API.commands.openShortcutSettings();
      return;
    } catch (_) {}
  }
  if (IS_FIREFOX) return notify("Alterar o atalho", "Abra about:addons → ícone de engrenagem → Gerenciar atalhos de extensões.");
  chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
}

function oneShot(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendNativeMessage(HOST, payload, (res) => {
      if (chrome.runtime.lastError) resolve({ type: "error", error: chrome.runtime.lastError.message });
      else resolve(res);
    });
  });
}

// yt-dlp version check, cached for 12 hours.
async function ytdlpStatus(force) {
  const { ytdlp } = await chrome.storage.local.get("ytdlp");
  if (!force && ytdlp && Date.now() - ytdlp.ts < 12 * 3600 * 1000) return ytdlp;
  const r = await oneShot({ action: "ytdlpStatus" });
  if (r && r.current) {
    const val = { ...r, ts: Date.now() };
    await chrome.storage.local.set({ ytdlp: val });
    if (r.updateAvailable) chrome.action.setBadgeText({ text: "↑" });
    return val;
  }
  return r;
}

// ---------- download jobs (shown in popup) ----------
const ports = new Map(); // job id -> native port

async function updateJob(id, patch) {
  const { jobs = [] } = await chrome.storage.local.get("jobs");
  const i = jobs.findIndex((j) => j.id === id);
  if (i >= 0) Object.assign(jobs[i], patch);
  else jobs.unshift({ id, ...patch });
  await chrome.storage.local.set({ jobs: jobs.slice(0, 25) });
  updateBadge(jobs);
}

async function getJob(id) {
  const { jobs = [] } = await chrome.storage.local.get("jobs");
  return jobs.find((j) => j.id === id);
}

function updateBadge(jobs) {
  const active = jobs.filter((j) => j.status === "downloading" || j.status === "waiting").length;
  chrome.action.setBadgeBackgroundColor({ color: "#e53935" });
  chrome.action.setBadgeText({ text: active ? String(active) : "" });
}

function folderFor(s, kind) {
  if (s.mode !== "folder") return { folder: null, saveAs: null };
  if (AUDIO.has(kind) && !s.audioSame) return { folder: s.audioFolder || null, saveAs: s.audioFolder ? null : "audioFolder" };
  return { folder: s.folder || null, saveAs: s.folder ? null : "folder" };
}

async function startDownload(job, existingId) {
  const s = await getSettings();
  const kind = normKind(job.kind) || "video";
  const container = job.container || s.videoContainer;
  const quality = job.quality || s.videoQuality;
  const label = kindLabel(kind, container, quality);
  const { folder, saveAs } = folderFor(s, kind);
  const id = existingId || Date.now() + "-" + Math.random().toString(36).slice(2, 6);
  chrome.storage.local.set({ lastFormat: kind });
  const title = job.title || (await fetchTitle(job.url, job.playlist));
  await updateJob(id, {
    url: job.url, kind, container: kind === "video" ? container : "", quality: kind === "video" ? quality : "",
    playlist: !!job.playlist, section: job.section || null, title,
    status: folder ? "downloading" : "waiting", percent: 0, item: 0, total: 0, stage: "",
    error: "", detail: "", file: "", ts: Date.now(),
  });

  let port;
  try {
    port = chrome.runtime.connectNative(HOST);
  } catch (e) {
    return fail(id, String(e));
  }
  ports.set(id, port);
  let finished = false;
  const finish = () => {
    finished = true;
    ports.delete(id);
    try { port.disconnect(); } catch (_) {}
  };
  port.onMessage.addListener((m) => {
    if (m.type === "alive") return; // heartbeat from the helper
    if (m.type === "started") {
      updateJob(id, { status: "downloading", folder: m.folder });
      if (!folder) chrome.storage.local.set({ lastFolder: m.folder });
      // "Set folders" mode but this kind had no folder yet: the first pick becomes it.
      if (saveAs) chrome.storage.local.set({ [saveAs]: m.folder });
    } else if (m.type === "progress") {
      updateJob(id, { percent: m.percent, stage: m.stage || "", item: m.item || 0, total: m.total || 0 });
    } else if (m.type === "done") {
      finish();
      const patch = { status: "done", percent: 100, stage: "", file: m.file || "", folder: m.folder, existed: m.existed || 0 };
      if (job.playlist) Object.assign(patch, { count: m.count, failed: m.failed, total: m.total });
      updateJob(id, patch);
      if (!job.playlist && m.existed) {
        notify(`Já existia: ${m.name || title || ""}`, "O arquivo já estava na pasta e foi mantido. Para baixar de novo, mude 'Se o arquivo já existir' no popup.");
        return;
      }
      const what = job.playlist
        ? `Lista: ${m.count} arquivo${m.count === 1 ? "" : "s"}${m.existed ? `, ${m.existed} já existia${m.existed === 1 ? "" : "m"}` : ""}${m.failed ? `, ${m.failed} falh${m.failed === 1 ? "ou" : "aram"}` : ""}`
        : m.name || title || job.url;
      notify(`Baixado: ${label}${job.section ? " (trecho)" : job.playlist ? " (lista inteira)" : ""}`, what);
    } else if (m.type === "cancelled") {
      finish();
      updateJob(id, { status: "cancelled", stage: "" });
    } else if (m.type === "error") {
      finish();
      fail(id, m.error, m.detail);
    }
  });
  port.onDisconnect.addListener((p) => {
    ports.delete(id);
    if (finished) return;
    // Firefox reports the reason on port.error, Chromium on runtime.lastError.
    const err = (p && p.error && p.error.message) || (chrome.runtime.lastError && chrome.runtime.lastError.message);
    fail(id, err || "O helper fechou inesperadamente.");
  });
  port.postMessage({
    action: "download",
    url: job.url,
    format: kind,
    container,
    quality,
    playlist: !!job.playlist,
    section: job.section || null,
    folder,
    lastFolder: s.lastFolder || s.folder,
    cookies: s.cookies,
    duplicates: s.duplicates,
  });
}

function cancelJob(id) {
  const port = ports.get(id);
  if (port) port.postMessage({ action: "cancel" });
  else updateJob(id, { status: "cancelled" });
}

async function retryJob(id) {
  const j = await getJob(id);
  if (!j) return;
  await startDownload({
    url: j.url, kind: j.kind, playlist: j.playlist, section: j.section, title: j.title,
    container: j.container || undefined, quality: j.quality || undefined,
  }, id);
}

async function fail(id, error, detail) {
  await updateJob(id, { status: "error", error: error || "O download falhou.", detail: detail || "", stage: "" });
  notify("Falha no download", (error || "").slice(0, 200));
}

async function fetchTitle(url, playlist) {
  try {
    const r = await fetch("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent(url));
    if (r.ok) return (await r.json()).title;
  } catch (_) {}
  return playlist ? "Lista" : "";
}

function notify(title, message) {
  chrome.notifications.create({ type: "basic", iconUrl: chrome.runtime.getURL("icons/128.png"), title, message: message || "" });
}

// Check yt-dlp once when the browser starts; make sure the right-click menu exists
// (Firefox can drop menus of a non-persistent background page).
chrome.runtime.onStartup.addListener(() => {
  ytdlpStatus(false);
  buildMenus();
});
