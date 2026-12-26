const express = require("express");
const session = require("express-session");
const multer = require("multer");
const fs = require("fs");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");

const { spawn } = require("child_process");
const { S3Client, GetObjectCommand, DeleteObjectCommand } = require("@aws-sdk/client-s3");
const { Upload } = require("@aws-sdk/lib-storage");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
const ffmpegPath = process.env.FFMPEG_PATH || "ffmpeg";
let externalBroadcastState = { mode: "Standby", autoDjRunning: false, dwRelayOnAir: false, recordingActive: false };
let autoDjProcess = null;
let autoDjStarting = false;
let autoDjRestartTimer = null;
let autoDjRetryTimer = null;
let liveHostProcess = null;
let liveHostSocket = null;
let dwBroadcastProcess = null;
let dwRecordingProcess = null;
let dwRecordingFilePath = null;
let dwRecordingFinalizing = false;
let dwBroadcastTimer = null;
let dwBroadcastSlotKey = null;
let dwTrafficPollTimer = null;
let dwTrafficPolling = false;
let dwTrafficCurrentSessionId = null;
const liveTokens = new Map();
const ICECAST_HOST = process.env.ICECAST_HOST || "hi5tz-radio-icecast-stream.railway.internal";
const ICECAST_PORT = Number(process.env.ICECAST_PORT || 8000);
const ICECAST_MOUNT = process.env.ICECAST_MOUNT || "/stream";
const s3Ready = () => !!(process.env.S3_ENDPOINT && process.env.S3_BUCKET && process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY);
const s3 = new S3Client({
  region: process.env.S3_REGION || "auto",
  endpoint: process.env.S3_ENDPOINT,
  forcePathStyle: false,
  credentials: process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY ? {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
  } : undefined
});
const musicObjectUrl = async track => {
  if (!track.storageKey) return "/music/" + encodeURIComponent(track.filename);
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: track.storageKey }), { expiresIn: 3600 });
};
function stopAutoDj() {
  if ( autoDjRetryTimer) clearTimeout(autoDjRetryTimer);
  autoDjRetryTimer = null;
  if (autoDjProcess) { const old = autoDjProcess; autoDjProcess = null; old.kill("SIGTERM"); }
}
function scheduleAutoDjRestart() {
  if (autoDjRestartTimer) clearTimeout(autoDjRestartTimer);
  if (process.env.BROADCAST_ENGINE_ENABLED === "true") {
    // The independent engine owns the live Icecast source. Tell it explicitly
    // whenever the Admin library, ON AIR flags, or playlist order changes.
    if (!process.env.BROADCAST_ENGINE_URL || !process.env.BROADCAST_ENGINE_TOKEN) {
      console.error("AutoDJ refresh skipped: independent broadcast engine connection is not configured.");
      return;
    }
    autoDjRestartTimer = setTimeout(async () => {
      autoDjRestartTimer = null;
      try {
        const response = await fetch(process.env.BROADCAST_ENGINE_URL.replace(/\/$/, "") + "/control/refresh", {
          method: "POST",
          headers: { authorization: "Bearer " + process.env.BROADCAST_ENGINE_TOKEN },
          signal: AbortSignal.timeout(10000)
        });
        if (!response.ok) throw new Error("Broadcast engine returned HTTP " + response.status);
        console.log("Admin music/playlist change delivered to the independent broadcast engine.");
      } catch (error) {
        console.error("Could not notify broadcast engine about the Admin playlist change:", error.message);
      }
    }, 300);
    return;
  }
  autoDjRestartTimer = setTimeout(() => { stopAutoDj(); startAutoDj(); }, 1200);
}
async function startAutoDj() {
  if (process.env.BROADCAST_ENGINE_ENABLED === "true" || liveHostProcess || dwBroadcastProcess || autoDjProcess || autoDjStarting) return;
  autoDjStarting = true;
  try {
    const settings = readJson(SETTINGS_FILE);
    const tracks = readTracks().filter(t => t.onAir !== false && (t.storageKey ? s3Ready() : fs.existsSync(path.join(MUSIC_DIR, t.filename))));
    const password = process.env.ICECAST_SOURCE_PASSWORD;
    if (!settings.autoDj || !tracks.length || !password || !ffmpegPath) {
      if (!password) console.log("AutoDJ waiting: ICECAST_SOURCE_PASSWORD is not configured.");
      else if (!ffmpegPath) console.log("AutoDJ waiting: ffmpeg binary unavailable.");
      else if (!tracks.length) console.log("AutoDJ waiting: upload audio to the station library.");
      return;
    }
    const playlistFile = path.join(__dirname, "storage", "autodj-playlist.txt");
    const escapeConcatPath = p => p.replace(/\\/g, "/").replace(/'/g, "'\\''");
    const shuffle = list => {
      const copy = list.slice();
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    };
    const run = [];
    let previousLast = null;
    const rounds = tracks.length > 1 ? 100 : 1;
    for (let round = 0; round < rounds; round++) {
      const order = shuffle(tracks);
      if (order.length > 1 && order[0].id === previousLast) [order[0], order[1]] = [order[1], order[0]];
      if (round === rounds - 1 && order.length > 1 && order[order.length - 1].id === run[0]?.id) {
        const swapAt = order.findIndex((track, index) => index < order.length - 1 && track.id !== run[0].id);
        if (swapAt >= 0) [order[swapAt], order[order.length - 1]] = [order[order.length - 1], order[swapAt]];
      }
      run.push(...order);
      previousLast = order[order.length - 1]?.id || null;
    }
    const entries = await Promise.all(run.map(async t => {
      const source = t.storageKey ? await musicObjectUrl(t) : path.join(MUSIC_DIR, t.filename);
      return "file '" + escapeConcatPath(source) + "'";
    }));
    fs.writeFileSync(playlistFile, entries.join("\n") + "\n");
    const target = "icecast://source:" + encodeURIComponent(password) + "@" + ICECAST_HOST + ":" + ICECAST_PORT + ICECAST_MOUNT;
    console.log("Starting HI5TZ server-side AutoDJ with " + tracks.length + " tracks.");
    const child = spawn(ffmpegPath, [
      "-hide_banner", "-loglevel", "warning", "-protocol_whitelist", "file,http,https,tcp,tls,crypto,data",
      "-re", "-stream_loop", "-1", "-f", "concat", "-safe", "0", "-i", playlistFile,
      "-vn", "-af", "loudnorm=I=-18:TP=-2:LRA=11", "-c:a", "libmp3lame", "-b:a", "128k",
      "-content_type", "audio/mpeg", "-f", "mp3", target
    ], { stdio: ["ignore", "ignore", "pipe"] });
    autoDjProcess = child;
    child.stderr.on("data", chunk => console.log("AutoDJ:", String(chunk).trim().slice(0, 500)));
    child.on("error", err => { console.error("AutoDJ process error:", err.message); if (autoDjProcess === child) autoDjProcess = null; });
    child.on("exit", (code, signal) => {
      console.log("AutoDJ stopped:", code, signal);
      if (autoDjProcess !== child) return;
      autoDjProcess = null;
      if (readJson(SETTINGS_FILE).autoDj && !liveHostProcess && !dwBroadcastProcess) autoDjRetryTimer = setTimeout(startAutoDj, 10000);
    });
  } catch (error) {
    console.error("AutoDJ setup failed:", error.message);
  } finally {
    autoDjStarting = false;
  }
}

const app = express();
// Railway terminates HTTPS at its proxy; trust it so secure session cookies persist.
app.set("trust proxy", 1);
// Admin assets and session endpoints must never be served from a stale browser or service-worker cache.
app.use((req, res, next) => {
  if (req.path.startsWith("/api/") || ["/admin-app.html", "/admin-app.js", "/admin-app.css", "/admin-app-sw.js"].includes(req.path)) {
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.set("Pragma", "no-cache");
    res.set("Expires", "0");
  }
  next();
});
const PORT = process.env.PORT || 3000;
const ADMIN_USER = process.env.ADMIN_USER || "admin";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "change-this-password";
const MAX_LIBRARY_BYTES = 3 * 1024 * 1024 * 1024;
const MUSIC_DIR = path.join(__dirname, "storage", "music");
const MEDIA_DIR = path.join(__dirname, "storage", "media");
fs.mkdirSync(MEDIA_DIR, { recursive: true });
const DB_FILE = path.join(__dirname, "storage", "tracks.json");
fs.mkdirSync(MUSIC_DIR, { recursive: true });
if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, "[]");

app.use(express.json());
app.use(session({
  secret: process.env.SESSION_SECRET || "change-this-session-secret",
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" }
}));
app.use((req, res, next) => {
  // Android TV devices, smart-TV browsers and QA browsers use different user agents.
  // Do not hide the app or catalogue based on a user-agent string.
  if (req.path.startsWith("/tv-app/") || req.path === "/tv-catalog.json") {
    res.set("Cache-Control", "no-store, no-cache, must-revalidate");
  }
  next();
});

// Store aggregate daily audience counts, country codes and referrer categories only.
const ANALYTICS_FILE = path.join(__dirname, "storage", "audience-stats.json");
if (!fs.existsSync(ANALYTICS_FILE)) fs.writeFileSync(ANALYTICS_FILE, JSON.stringify({ days: {} }));
const SEO_FILE = path.join(__dirname, "storage", "seo-settings.json");
const DEFAULT_SEO = {
  title: "HI5TZ Radio — Live Radio & Swahili Music from Tanzania",
  description: "Listen to HI5TZ Radio live online from Tanzania. Enjoy Swahili music, Bongo Flava, gospel, East African sounds and Kiswahili updates.",
  keywords: ["HI5TZ Radio","HI5TZ Radio Tanzania","HI5TZ live radio","live radio Tanzania","online radio Tanzania","radio ya Tanzania","habari za Kiswahili","muziki wa Tanzania","Bongo Flava","gospel music Tanzania","East African music","Swahili music radio"]
};
if (!fs.existsSync(SEO_FILE)) fs.writeFileSync(SEO_FILE, JSON.stringify(DEFAULT_SEO, null, 2));
const readSeo = () => {
  const saved = JSON.parse(fs.readFileSync(SEO_FILE, "utf8"));
  return { ...DEFAULT_SEO, ...saved, keywords: Array.isArray(saved.keywords) ? saved.keywords : DEFAULT_SEO.keywords };
};
const DW_TRAFFIC_FILE = path.join(__dirname, "storage", "dw-traffic.json");
if (!fs.existsSync(DW_TRAFFIC_FILE)) fs.writeFileSync(DW_TRAFFIC_FILE, JSON.stringify({ sessions: [] }));
const RADIO_JAMBO_HISTORY_FILE = path.join(__dirname, "storage", "radio-jambo-history.json");
if (!fs.existsSync(RADIO_JAMBO_HISTORY_FILE)) fs.writeFileSync(RADIO_JAMBO_HISTORY_FILE, JSON.stringify({ sessions: [] }));
const countryFromHeaders = req => {
  const raw = req.get("cf-ipcountry") || req.get("x-vercel-ip-country") || req.get("x-country-code") || "Unknown";
  const code = String(raw).trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) && code !== "XX" ? code : "Unknown";
};
const sourceFromHeaders = req => {
  const raw = req.get("referer") || req.get("referrer");
  if (!raw) return "Direct";
  try {
    const host = new URL(raw).hostname.toLowerCase().replace(/^www\\./, "");
    if (/(^|\\.)google\\./.test(host) || /(^|\\.)bing\\.com$|(^|\\.)yahoo\\.com$|(^|\\.)duckduckgo\\.com$/.test(host)) return "Search engines";
    if (/(^|\\.)facebook\\.com$|(^|\\.)fb\\.com$/.test(host)) return "Facebook";
    if (/(^|\\.)instagram\\.com$/.test(host)) return "Instagram";
    if (/(^|\\.)whatsapp\\.com$|(^|\\.)wa\\.me$/.test(host)) return "WhatsApp";
    if (/(^|\\.)tiktok\\.com$/.test(host)) return "TikTok";
    if (/(^|\\.)youtube\\.com$|(^|\\.)youtu\\.be$/.test(host)) return "YouTube";
    if (/(^|\\.)x\\.com$|(^|\\.)twitter\\.com$/.test(host)) return "X";
    return host.slice(0, 100);
  } catch { return "Other websites"; }
};
app.use((req, res, next) => {
  if (req.method === "GET" && (req.path === "/" || req.path === "/index.html") && !req.session.admin && !req.session.audienceCounted) {
    const stats = JSON.parse(fs.readFileSync(ANALYTICS_FILE, "utf8"));
    const day = new Date().toISOString().slice(0, 10);
    const country = countryFromHeaders(req);
    const source = sourceFromHeaders(req);
    if (!stats.days[day]) stats.days[day] = { visits: 0, countries: {}, sources: {} };
    const entry = stats.days[day];
    if (!entry.countries) entry.countries = {};
    if (!entry.sources) entry.sources = {};
    entry.visits++;
    entry.countries[country] = (entry.countries[country] || 0) + 1;
    entry.sources[source] = (entry.sources[source] || 0) + 1;
    const days = Object.keys(stats.days).sort().slice(-90);
    stats.days = Object.fromEntries(days.map(key => [key, stats.days[key]]));
    fs.writeFileSync(ANALYTICS_FILE, JSON.stringify(stats));
    req.session.audienceCounted = true;
  }
  next();
});
// Render current admin-managed SEO metadata into the HTML response so search crawlers can read it.
app.use((req, res, next) => {
  if (req.method !== "GET" || (req.path !== "/" && req.path !== "/index.html")) return next();
  try {
    const seo = readSeo();
    let html = fs.readFileSync(path.join(__dirname, "public", "index.html"), "utf8");
    const escAttr = value => String(value || "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
    html = html.replace(/<title>[^<]*<\/title>/i, "<title>" + escAttr(seo.title) + "</title>");
    html = html.replace(/<meta name="description" content="[^"]*">/i, '<meta name="description" content="' + escAttr(seo.description) + '">');
    html = html.replace(/<meta name="keywords" content="[^"]*">/i, '<meta name="keywords" content="' + escAttr(seo.keywords.join(", ")) + '">');
    res.type("html").send(html);
  } catch (error) { console.error("SEO rendering:", error.message); next(); }
});
app.get("/sitemap.xml", (req, res) => {
  const base = (process.env.PUBLIC_SITE_URL || "https://hi5tz-radio-website-production.up.railway.app").replace(/\/$/, "");
  const urls = ["/", "/about.html", "/contact.html", "/privacy.html", "/stories.html", "/how-to-listen.html", "/swahili-music-guide.html", "/listener-guide.html"].map(route => "<url><loc>" + base + route + "</loc><changefreq>weekly</changefreq><priority>" + (route === "/" ? "1.0" : "0.5") + "</priority></url>").join("");
  res.type("application/xml").send('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls + "</urlset>");
});
app.get("/admin", (req, res) => res.sendFile(path.join(__dirname, "public", "admin.html")));

// HI5TZ TV catalogue lives on Railway's persistent volume. Merge every newly
// deployed public-directory channel into that volume at startup so deployments
// cannot leave the app stuck on an older catalogue. Preserve admin-added entries.
const TV_CATALOG_FILE = path.join(__dirname, "storage", "tv-catalog.json");
const TV_PUBLIC_CATALOG = path.join(__dirname, "public", "tv-catalog.json");
const readTvCatalog = () => JSON.parse(fs.readFileSync(TV_CATALOG_FILE, "utf8"));
const writeTvCatalog = value => fs.writeFileSync(TV_CATALOG_FILE, JSON.stringify(value, null, 2));
function syncPublishedTvCatalog() {
  const published = JSON.parse(fs.readFileSync(TV_PUBLIC_CATALOG, "utf8"));
  const stored = fs.existsSync(TV_CATALOG_FILE) ? readTvCatalog() : { categories: [] };
  const groups = new Map((stored.categories || []).map(category => [category.id, category]));
  for (const incoming of published.categories || []) {
    let target = groups.get(incoming.id);
    if (!target) {
      target = { id: incoming.id, label: incoming.label || incoming.id, channels: [] };
      groups.set(incoming.id, target);
    }
    if (!Array.isArray(target.channels)) target.channels = [];
    // Never expose feeds explicitly identified as geo-blocked. The public
    // directory's "*" territory marker is not proof of Tanzania availability.
    target.channels = target.channels.filter(channel => !/geo.?blocked/i.test(String(channel.name || "")));
    const known = new Map(target.channels.map(channel => [channel.streamUrl || channel.id, channel]).filter(([key]) => Boolean(key)));
    for (const channel of incoming.channels || []) {
      if (/geo.?blocked/i.test(String(channel.name || ""))) continue;
      const key = channel.streamUrl || channel.id;
      if (!key) continue;
      const existing = known.get(key);
      if (!existing) {
        target.channels.push(channel);
        known.set(key, channel);
      } else {
        // Refresh published audit metadata on existing persistent-volume entries.
        // Keep admin-only fields not present in the public channel record.
        Object.assign(existing, channel);
      }
    }
  }
  const order = (published.categories || []).map(category => category.id);
  for (const category of stored.categories || []) if (!order.includes(category.id)) order.push(category.id);
  stored.categories = order.map(id => groups.get(id)).filter(Boolean);
  stored.updatedAt = published.updatedAt || stored.updatedAt || new Date().toISOString().slice(0, 10);
  stored.policy = { ...(stored.policy || {}), ...(published.policy || {}) };
  writeTvCatalog(stored);
  console.log("HI5TZ TV catalogue synchronized:", stored.categories.reduce((n, c) => n + (c.channels || []).length, 0), "channels across", stored.categories.length, "categories.");
}
syncPublishedTvCatalog();
app.get("/tv-catalog.json", (req, res) => {
  res.set("Cache-Control", "no-store").json(readTvCatalog());
});

const HI5TZ_EPG_CACHE_MS = 5 * 60 * 1000;
let hi5tzEpgCache = { at: 0, programmes: [], error: null };
function decodeXmltvText(value) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/<[^>]*>/g, "").trim();
}
function xmltvDateToIso(value) {
  const match = String(value || "").match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4})?/);
  if (!match) return null;
  const offset = match[7] || "+0000";
  const offsetMinutes = (offset[0] === "-" ? -1 : 1) * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(3, 5)));
  const utc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]), Number(match[6] || 0)) - offsetMinutes * 60000;
  return new Date(utc).toISOString();
}
function parseHi5tzXmltv(xml) {
  const channelNames = new Map();
  const channelPattern = /<channel\b([^>]*)>([\s\S]*?)<\/channel>/gi;
  let match;
  while ((match = channelPattern.exec(xml))) {
    const id = (match[1].match(/\bid=["']([^"']+)["']/i) || [])[1];
    const name = (match[2].match(/<display-name\b[^>]*>([\s\S]*?)<\/display-name>/i) || [])[1];
    if (id) channelNames.set(id, decodeXmltvText(name) || id);
  }
  const programmes = [];
  const programmePattern = /<programme\b([^>]*)>([\s\S]*?)<\/programme>/gi;
  while ((match = programmePattern.exec(xml)) && programmes.length < 2000) {
    const attrs = match[1];
    const body = match[2];
    const attr = name => { const found = attrs.match(/[a-zA-Z-]+=("([^"]*)"|'([^']*)')/g) || []; const item = found.find(value => value.slice(0, value.indexOf("=")).toLowerCase() === name); return item ? item.slice(item.indexOf("=") + 2, -1) : ""; };
    const start = xmltvDateToIso(attr("start"));
    const stop = xmltvDateToIso(attr("stop"));
    const channelId = attr("channel");
    const titleMatch = body.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const descMatch = body.match(/<desc\b[^>]*>([\s\S]*?)<\/desc>/i);
    const title = decodeXmltvText(titleMatch && titleMatch[1]);
    if (!start || !title) continue;
    programmes.push({ channel: channelNames.get(channelId) || channelId || "TV channel", title, description: decodeXmltvText(descMatch && descMatch[1]), start, stop });
  }
  return programmes.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}
app.get("/epg.json", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const source = String(process.env.EPG_SOURCE_URL || "").trim();
  if (!source) return res.json({ configured: false, updatedAt: null, programmes: [], message: "Set EPG_SOURCE_URL to an XMLTV programme guide feed." });
  if (Date.now() - hi5tzEpgCache.at < HI5TZ_EPG_CACHE_MS) return res.json({ configured: true, updatedAt: new Date(hi5tzEpgCache.at).toISOString(), programmes: hi5tzEpgCache.programmes, error: hi5tzEpgCache.error });
  try {
    const parsed = new URL(source);
    if (parsed.protocol !== "https:") throw new Error("EPG_SOURCE_URL must use HTTPS.");
    const response = await fetch(parsed, { headers: { "User-Agent": "HI5TZ-TV/1.0" }, signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error("EPG provider returned HTTP " + response.status);
    const xml = await response.text();
    if (xml.length > 8 * 1024 * 1024) throw new Error("EPG feed exceeds the 8 MB safety limit.");
    const programmes = parseHi5tzXmltv(xml);
    hi5tzEpgCache = { at: Date.now(), programmes, error: null };
    return res.json({ configured: true, updatedAt: new Date(hi5tzEpgCache.at).toISOString(), programmes });
  } catch (error) {
    if (hi5tzEpgCache.programmes.length) return res.json({ configured: true, updatedAt: new Date(hi5tzEpgCache.at).toISOString(), programmes: hi5tzEpgCache.programmes, error: error.message, stale: true });
    return res.status(502).json({ configured: true, programmes: [], error: error.message });
  }
});
const HI5TZ_SCORE_LEAGUES = [
  ["eng.1","English Premier League"],["esp.1","Spanish La Liga"],
  ["ger.1","German Bundesliga"],["ita.1","Italian Serie A"],
  ["fra.1","French Ligue 1"],["uefa.champions","UEFA Champions League"],
  ["africa.caf.nations","Africa Cup of Nations"]
];
let hi5tzScoreCache = { at: 0, events: [], sources: [], errors: [] };
app.get("/api/sports/scores", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const now = Date.now();
  if (now - hi5tzScoreCache.at < 60000) return res.json({ ...hi5tzScoreCache, cached: true });
  const settled = await Promise.allSettled(HI5TZ_SCORE_LEAGUES.map(async ([league, name]) => {
    const response = await fetch("https://site.api.espn.com/apis/site/v2/sports/soccer/" + league + "/scoreboard", {
      headers: { "User-Agent": "HI5TZ-TV/1.0" }, signal: AbortSignal.timeout(9000)
    });
    if (!response.ok) throw new Error(name + " returned HTTP " + response.status);
    const data = await response.json();
    return (data.events || []).map(event => {
      const comp = (event.competitions || [])[0] || {};
      const teams = comp.competitors || [];
      const home = teams.find(team => team.homeAway === "home") || teams[0] || {};
      const away = teams.find(team => team.homeAway === "away") || teams[1] || {};
      return {
        id: String(event.id || ""), league: name, name: String(event.name || ""),
        date: event.date || null, status: comp.status?.type?.detail || comp.status?.type?.description || "Scheduled",
        state: comp.status?.type?.state || "pre",
        home: String(home.team?.displayName || home.team?.name || "Home"),
        away: String(away.team?.displayName || away.team?.name || "Away"),
        homeScore: home.score == null ? null : String(home.score),
        awayScore: away.score == null ? null : String(away.score)
      };
    });
  }));
  const events = [], sources = [], errors = [];
  settled.forEach((result, index) => {
    if (result.status === "fulfilled") { sources.push(HI5TZ_SCORE_LEAGUES[index][1]); events.push(...result.value); }
    else errors.push(result.reason?.message || HI5TZ_SCORE_LEAGUES[index][1] + " unavailable");
  });
  events.sort((a,b) => {
    const rank = x => x.state === "in" ? 0 : x.state === "pre" ? 1 : 2;
    return rank(a)-rank(b) || String(a.date||"").localeCompare(String(b.date||""));
  });
  hi5tzScoreCache = { at: now, events: events.slice(0, 100), sources, errors };
  res.json({ ...hi5tzScoreCache, cached: false });
});

app.use(express.static(path.join(__dirname, "public")));

const readTracks = () => JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
const saveTracks = tracks => fs.writeFileSync(DB_FILE, JSON.stringify(tracks, null, 2));
const usedBytes = () => readTracks().reduce((n, t) => n + (t.onlineSourceUrl ? 0 : Number(t.size || 0)), 0);

// Seed one short, original synthesized instrumental so the player can be tested
// without using copyrighted recordings. It is generated locally on first boot.
function seedOriginalDemoTrack() {
  const tracks = readTracks();
  const filename = "hi5tz-original-demo.wav";
  const filePath = path.join(MUSIC_DIR, filename);
  if (tracks.length || fs.existsSync(filePath)) return;
  const sampleRate = 22050;
  const seconds = 18;
  const samples = sampleRate * seconds;
  const dataBytes = samples * 2;
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + dataBytes, 4);
  wav.write("WAVE", 8); wav.write("fmt ", 12); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24); wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write("data", 36); wav.writeUInt32LE(dataBytes, 40);
  const melody = [392, 440, 523.25, 440, 392, 329.63, 392, 440, 587.33, 523.25, 440, 392];
  for (let i = 0; i < samples; i++) {
    const t = i / sampleRate;
    const beat = Math.floor(t / 1.5);
    const note = melody[beat % melody.length];
    const local = (t % 1.5) / 1.5;
    const envelope = Math.min(1, local * 12) * Math.min(1, (1 - local) * 8);
    const pad = Math.sin(2 * Math.PI * 130.81 * t) * 0.12 +
      Math.sin(2 * Math.PI * 196 * t) * 0.09;
    const lead = Math.sin(2 * Math.PI * note * t) * 0.22 * envelope;
    const value = Math.max(-1, Math.min(1, pad + lead));
    wav.writeInt16LE(Math.round(value * 32767), 44 + i * 2);
  }
  fs.writeFileSync(filePath, wav);
  tracks.push({ id: "hi5tz-demo-original", name: "HI5TZ Original Instrumental (Demo)", filename,
    size: wav.length, url: "/music/" + filename });
  saveTracks(tracks);
}
seedOriginalDemoTrack();
app.get("/api/seo", (req, res) => res.set("Cache-Control", "no-store").json(readSeo()));
const requireAdmin = (req, res, next) =>
  (req.session.admin || req.session.staffRole) ? next() : res.status(401).json({ error: "Admin login required" });

// HI5TZ TV channel intake and rights-review workflow. New entries remain drafts until
// an administrator records separate playback evidence for TZ and US and approves them.
const TV_CATEGORIES = ["sports","movies","entertainment","news","kids","documentary","music","african"];
const isHttpsUrl = value => { try { return new URL(String(value || "")).protocol === "https:"; } catch { return false; } };
app.get("/api/admin/tv/catalog", requireAdmin, (req,res) => {
  res.set("Cache-Control","no-store").json(readTvCatalog());
});
app.post("/api/admin/tv/channels", requireAdmin, (req,res) => {
  const body=req.body||{};
  const name=String(body.name||"").trim().slice(0,100);
  const category=String(body.category||"");
  const streamUrl=String(body.streamUrl||"").trim();
  const language=String(body.language||"").trim().slice(0,60);
  const quality=String(body.quality||"Adaptive").trim().slice(0,40);
  const rightsHolder=String(body.rightsHolder||"").trim().slice(0,160);
  const licensee=String(body.licensee||"").trim().slice(0,160);
  const licenseEvidence=String(body.licenseEvidence||"").trim();
  if(!name||!TV_CATEGORIES.includes(category)||!isHttpsUrl(streamUrl)||!language||!rightsHolder||!licensee||!isHttpsUrl(licenseEvidence))
    return res.status(400).json({error:"Complete all fields and provide HTTPS stream and written-rights evidence links."});
  const catalog=readTvCatalog(),group=catalog.categories.find(x=>x.id===category);
  if(!group)return res.status(400).json({error:"Unknown channel category."});
  const item={id:crypto.randomUUID(),name,category,streamUrl,language,quality,rightsHolder,licensee,licenseEvidence,
    territories:["TZ","US"],status:"draft",rightsStatus:"pending",playbackChecks:{TZ:{status:"pending"},US:{status:"pending"}},
    createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
  group.channels.push(item);writeTvCatalog(catalog);
  res.status(201).json({ok:true,channel:item,message:"Channel saved as a draft. It is not visible to viewers until rights and playback checks are approved."});
});
app.put("/api/admin/tv/channels/:id/check", requireAdmin, (req,res) => {
  const region=String(req.body?.region||"").toUpperCase();
  const result=String(req.body?.result||"");
  const evidenceUrl=String(req.body?.evidenceUrl||"").trim();
  const note=String(req.body?.note||"").trim().slice(0,300);
  if(!["TZ","US"].includes(region)||!["passed","failed"].includes(result)||!isHttpsUrl(evidenceUrl))
    return res.status(400).json({error:"Choose TZ or US, a test result, and an HTTPS link to the playback-test evidence."});
  const catalog=readTvCatalog(),group=catalog.categories.find(x=>(x.channels||[]).some(y=>y.id===req.params.id));
  const item=group?.channels.find(y=>y.id===req.params.id);
  if(!item)return res.status(404).json({error:"Channel not found."});
  item.playbackChecks=item.playbackChecks||{};
  item.playbackChecks[region]={status:result,verifiedAt:new Date().toISOString(),evidenceUrl,note};
  item.status="draft";item.rightsStatus="pending";item.updatedAt=new Date().toISOString();
  writeTvCatalog(catalog);
  res.json({ok:true,channel:item,message:region+" playback evidence recorded. Approval is still required."});
});
app.put("/api/admin/tv/channels/:id/approve", requireAdmin, (req,res) => {
  const catalog=readTvCatalog(),group=catalog.categories.find(x=>(x.channels||[]).some(y=>y.id===req.params.id));
  const item=group?.channels.find(y=>y.id===req.params.id);
  if(!item)return res.status(404).json({error:"Channel not found."});
  const rightsComplete=item.rightsHolder&&item.licensee&&isHttpsUrl(item.licenseEvidence)&&isHttpsUrl(item.streamUrl);
  const testsPassed=["TZ","US"].every(code=>item.playbackChecks?.[code]?.status==="passed"&&item.playbackChecks?.[code]?.verifiedAt&&isHttpsUrl(item.playbackChecks?.[code]?.evidenceUrl));
  if(!rightsComplete||!testsPassed)return res.status(409).json({error:"Approval blocked. Written distribution rights and successful, evidenced playback checks for both Tanzania and the USA are required."});
  item.status="approved";item.rightsStatus="licensed";item.updatedAt=new Date().toISOString();
  writeTvCatalog(catalog);
  res.json({ok:true,channel:item,message:"Channel approved and published to HI5TZ TV."});
});
app.delete("/api/admin/tv/channels/:id", requireAdmin, (req,res) => {
  const catalog=readTvCatalog();let removed=false;
  for(const group of catalog.categories){const before=(group.channels||[]).length;group.channels=(group.channels||[]).filter(x=>x.id!==req.params.id);if(group.channels.length!==before)removed=true;}
  if(!removed)return res.status(404).json({error:"Channel not found."});
  writeTvCatalog(catalog);res.json({ok:true});
});

const STAFF_ACCOUNTS_FILE = path.join(__dirname, "storage", "staff-accounts.json");
if (!fs.existsSync(STAFF_ACCOUNTS_FILE)) fs.writeFileSync(STAFF_ACCOUNTS_FILE, "[]");
const staffAccounts = () => readJson(STAFF_ACCOUNTS_FILE);
const hashStaffPassword = (password, salt = crypto.randomBytes(16).toString("hex")) => ({
  salt, hash: crypto.scryptSync(password, salt, 64).toString("hex")
});
const staffRoleAllows = (role, method, route) => {
  if (method === "GET" && [
    "/api/status","/api/settings","/api/tracks","/api/audience","/api/news","/api/news/feeds",
    "/api/news/feeds/status","/api/shows","/api/dw-schedule","/api/admin/dw-traffic","/api/requests","/api/polls/manage",
    "/api/announcements","/api/admin/profile","/api/admin/staff","/api/admin/promotions",
    "/api/admin/audit","/api/admin/operations/overview","/api/admin/calendar",
    "/api/admin/audience/report","/api/admin/audience.csv","/api/admin/media"
  ].includes(route)) return true;
  const rules = {
    Presenter: [/^POST \/api\/live\/(token|stop)$/,/^GET \/api\/admin\/operations\/overview$/],
    Producer: [/^(GET|POST|DELETE) \/api\/(shows|calendar|announcements|polls)(\/.*)?$/,/^(GET|PUT) \/api\/dw-schedule$/],
    "News editor": [/^(GET|POST|DELETE) \/api\/news(\/.*)?$/,/^POST \/api\/news\/media$/],
    "Music coordinator": [/^(GET|POST|PUT|DELETE) \/api\/(tracks|upload|autodj|music)(\/.*)?$/,/^POST \/api\/admin\/broadcast\/track$/, /^GET \/api\/settings$/,/^PUT \/api\/settings$/],
    "Community moderator": [/^(GET|POST|PUT|DELETE) \/api\/(requests|polls|announcements)(\/.*)?$/]
  };
  return (rules[role] || []).some(rule => rule.test(method + " " + route));
};
app.use((req, res, next) => {
  if (!req.session?.staffRole || req.session.admin || !req.path.startsWith("/api/")) return next();
  if (req.path === "/api/logout" || staffRoleAllows(req.session.staffRole, req.method, req.path)) return next();
  return res.status(403).json({ error: "Your staff role does not have permission for this action." });
});

const UPLOAD_TEMP_DIR = "/tmp/hi5tz-radio-uploads";
fs.mkdirSync(UPLOAD_TEMP_DIR, { recursive: true });
const storage = multer.diskStorage({
  destination: UPLOAD_TEMP_DIR,
  filename: (req, file, cb) => {
    const safe = path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, "_");
    cb(null, Date.now() + "-" + crypto.randomBytes(5).toString("hex") + "-" + safe);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: MAX_LIBRARY_BYTES, files: 200 },
  fileFilter: (req, file, cb) => {
    const ok = /^audio\//.test(file.mimetype) || /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(file.originalname);
    cb(ok ? null : new Error("Please upload an audio file"), ok);
  }
});

const auditAdminAction = (req, res, next) => {
  if (req.path === "/api/admin/audit" || !["POST","PUT","PATCH","DELETE"].includes(req.method) || !req.path.startsWith("/api/")) return next();
  res.on("finish", () => {
    if (!req.session?.admin || res.statusCode >= 400) return;
    try {
      const rows = readJson(AUDIT_FILE);
      rows.unshift({ id: crypto.randomUUID(), at: new Date().toISOString(), method: req.method, action: req.path });
      writeJson(AUDIT_FILE, rows.slice(0, 300));
    } catch (error) { console.error("Admin audit log:", error.message); }
  });
  next();
};
app.use(auditAdminAction);

app.get("/api/admin/seo", requireAdmin, (req, res) => res.set("Cache-Control", "no-store").json(readSeo()));
app.put("/api/admin/seo", requireAdmin, (req, res) => {
  const title = String(req.body.title || "").trim().slice(0, 120);
  const description = String(req.body.description || "").trim().slice(0, 300);
  const keywords = [...new Set((Array.isArray(req.body.keywords) ? req.body.keywords : [])
    .map(value => String(value).trim().replace(/\s+/g, " ").slice(0, 80))
    .filter(value => value.length >= 2))].slice(0, 100);
  if (!title || !description || !keywords.length) return res.status(400).json({ error: "Enter an SEO title, description and at least one keyword." });
  writeJson(SEO_FILE, { title, description, keywords, updatedAt: new Date().toISOString() });
  res.json({ ok: true, seo: readSeo(), message: "SEO settings saved. Homepage metadata and sitemap are now updated." });
});
app.post("/api/login", (req, res) => {
  const username = String(req.body.username || "").trim().slice(0,80);
  if (username === ADMIN_USER && req.body.password === ADMIN_PASSWORD) {
    req.session.regenerate(err => {
      if (err) return res.status(500).json({ error: "Could not start secure session." });
      req.session.admin = true;
      if (typeof recordSecurityEvent === "function") recordSecurityEvent({ type: "login_success", username });
      // Persist the regenerated session before telling the Android WebView login succeeded.
      req.session.save(saveErr => {
        if (saveErr) return res.status(500).json({ error: "Could not save the secure admin session. Please try again." });
        res.set("Cache-Control", "no-store");
        res.json({ ok: true, role: "Administrator" });
      });
    });
    return;
  }
  const account = staffAccounts().find(row => row.username.toLowerCase() === username.toLowerCase() && row.active !== false);
  if (account && typeof req.body.password === "string") {
    const candidate = crypto.scryptSync(req.body.password, account.salt, 64);
    const expected = Buffer.from(account.hash, "hex");
    if (expected.length === candidate.length && crypto.timingSafeEqual(candidate, expected)) {
      req.session.regenerate(err => {
        if (err) return res.status(500).json({ error: "Could not start secure session." });
        req.session.staffRole = account.role;
        req.session.staffUsername = account.username;
        req.session.save(saveErr => {
          if (saveErr) return res.status(500).json({ error: "Could not save the secure staff session. Please try again." });
          res.set("Cache-Control", "no-store");
          res.json({ ok: true, role: account.role });
        });
      });
      return;
    }
  }
  if (typeof recordSecurityEvent === "function") recordSecurityEvent({ type: "login_failed", username });
  res.status(401).json({ error: "Incorrect username or password" });
});
app.get("/api/admin/staff-accounts", requireAdmin, (req,res) => {
  if (!req.session.admin) return res.status(403).json({error:"Only the station administrator can manage accounts."});
  res.json(staffAccounts().map(({id,username,role,active,createdAt})=>({id,username,role,active,createdAt})));
});
app.post("/api/admin/staff-accounts", requireAdmin, (req,res) => {
  if (!req.session.admin) return res.status(403).json({error:"Only the station administrator can create staff accounts."});
  const username=String(req.body.username||"").trim();
  const password=String(req.body.password||"");
  const role=String(req.body.role||"");
  const allowed=["Presenter","Producer","News editor","Music coordinator","Community moderator"];
  if(!/^[a-zA-Z0-9._-]{3,32}$/.test(username) || password.length<12 || !allowed.includes(role))
    return res.status(400).json({error:"Use a 3–32 character username, a password of at least 12 characters, and a valid staff role."});
  const rows=staffAccounts();
  if(rows.some(x=>x.username.toLowerCase()===username.toLowerCase())) return res.status(409).json({error:"That username already exists."});
  const credentials=hashStaffPassword(password);
  const item={id:crypto.randomUUID(),username,role,active:true,createdAt:new Date().toISOString(),...credentials};
  rows.push(item); writeJson(STAFF_ACCOUNTS_FILE,rows);
  res.json({ok:true,account:{id:item.id,username:item.username,role:item.role,active:true}});
});
app.put("/api/admin/staff-accounts/:id", requireAdmin, (req,res) => {
  if (!req.session.admin) return res.status(403).json({error:"Only the station administrator can manage accounts."});
  const rows=staffAccounts(), item=rows.find(x=>x.id===req.params.id);
  if(!item) return res.status(404).json({error:"Account not found."});
  item.active=!!req.body.active; writeJson(STAFF_ACCOUNTS_FILE,rows); res.json({ok:true});
});
app.delete("/api/admin/staff-accounts/:id", requireAdmin, (req,res) => {
  if (!req.session.admin) return res.status(403).json({error:"Only the station administrator can manage accounts."});
  writeJson(STAFF_ACCOUNTS_FILE,staffAccounts().filter(x=>x.id!==req.params.id)); res.json({ok:true});
});
app.post("/api/logout", (req, res) => req.session.destroy(() => res.json({ ok: true })));
app.get("/api/status", (req, res) => res.json({
  admin: !!req.session.admin || !!req.session.staffRole,
  role: req.session.admin ? "Administrator" : (req.session.staffRole || null),
  username: req.session.staffUsername || (req.session.admin ? ADMIN_USER : null),
  usedBytes: usedBytes(),
  maxBytes: MAX_LIBRARY_BYTES,
  liveStreamUrl: process.env.LIVE_STREAM_URL || "https://hi5tz-radio-icecast-stream-production.up.railway.app/stream",
  hostLive: !!liveHostProcess, dwNewsLive: externalBroadcastState.dwRelayOnAir || !!dwBroadcastProcess, autoDjRunning: externalBroadcastState.autoDjRunning || !!autoDjProcess,
  broadcastMode: externalBroadcastState.mode || "Standby", broadcastRequestId: externalBroadcastState.priorityRequestId || ""
}));

app.post("/api/live/token", requireAdmin, (req, res) => {
  if (!process.env.ICECAST_SOURCE_PASSWORD) return res.status(503).json({ error: "Live source is not configured on the radio server." });
  if (liveHostProcess || dwBroadcastProcess || externalBroadcastState.dwRelayOnAir) return res.status(409).json({ error: "Another broadcast source is already on air." });
  const token = crypto.randomBytes(32).toString("hex");
  liveTokens.set(token, Date.now() + 60000);
  res.json({ token });
});

app.post("/api/live/stop", requireAdmin, (req, res) => {
  if (liveHostSocket && liveHostSocket.readyState === 1) {
    liveHostSocket.close(1000, "Broadcast ended by station administrator.");
    return res.json({ ok: true, message: "Live microphone broadcast stop requested." });
  }
  if (liveHostProcess) {
    const child = liveHostProcess;
    liveHostProcess = null;
    child.kill("SIGTERM");
    if (readJson(SETTINGS_FILE).autoDj) setTimeout(startAutoDj, 1500);
    return res.json({ ok: true, message: "Live broadcast stopped; Auto DJ is restarting." });
  }
  res.json({ ok: true, message: "No live microphone broadcast is active." });
});


// Online catalogue integrations are intentionally disabled. Use the station's own authorised music library.
app.get("/api/tracks", requireAdmin, (req, res) => res.set("Cache-Control", "no-store").json(readTracks().map(t => ({ id: t.id, name: t.name, artist: t.artist || t.metadata?.artist || "", album: t.album || t.metadata?.album || "", size: t.size, url: t.url, onAir: t.onAir !== false }))));

app.get("/api/music/playlists", requireAdmin, (req,res) => {
  const settings=readJson(SETTINGS_FILE);
  res.set("Cache-Control","no-store").json({playlists:readPlaylists(),activePlaylistId:settings.activePlaylistId||"",repeatMode:settings.repeatMode||"normal"});
});
app.post("/api/music/playlists", requireAdmin, (req,res) => {
  const name=String(req.body?.name||"").trim().slice(0,80),trackIds=req.body?.trackIds;
  if(!name)return res.status(400).json({error:"Enter a playlist name."});
  if(!Array.isArray(trackIds)||!trackIds.length||trackIds.length>500||new Set(trackIds).size!==trackIds.length||!trackIds.every(id=>readTracks().some(t=>t.id===id)))return res.status(400).json({error:"Select at least one valid song for the playlist."});
  const rows=readPlaylists(),item={id:crypto.randomUUID(),name,trackIds,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
  rows.push(item);savePlaylists(rows);res.status(201).json({ok:true,playlist:item});
});
app.put("/api/music/playlists/:id", requireAdmin, (req,res) => {
  const rows=readPlaylists(),item=rows.find(x=>x.id===req.params.id);
  if(!item)return res.status(404).json({error:"Playlist not found."});
  if(typeof req.body?.name==="string"){const name=req.body.name.trim().slice(0,80);if(!name)return res.status(400).json({error:"Playlist name cannot be empty."});item.name=name;}
  if(req.body?.trackIds!==undefined){
    const ids=req.body.trackIds;
    if(!Array.isArray(ids)||!ids.length||ids.length>500||new Set(ids).size!==ids.length||!ids.every(id=>readTracks().some(t=>t.id===id)))return res.status(400).json({error:"Select at least one valid song for the playlist."});
    item.trackIds=ids;
  }
  item.updatedAt=new Date().toISOString();savePlaylists(rows);scheduleAutoDjRestart();res.json({ok:true,playlist:item});
});
app.delete("/api/music/playlists/:id", requireAdmin, (req,res) => {
  const rows=readPlaylists();if(!rows.some(x=>x.id===req.params.id))return res.status(404).json({error:"Playlist not found."});
  savePlaylists(rows.filter(x=>x.id!==req.params.id));
  const settings=readJson(SETTINGS_FILE);if(settings.activePlaylistId===req.params.id){settings.activePlaylistId="";writeJson(SETTINGS_FILE,settings);}
  scheduleAutoDjRestart();res.json({ok:true});
});
app.put("/api/music/automation", requireAdmin, (req,res) => {
  const settings=readJson(SETTINGS_FILE),mode=String(req.body?.repeatMode||"");
  if(!["normal","shuffle","repeat-all","repeat-one"].includes(mode))return res.status(400).json({error:"Choose Normal, Shuffle, Repeat All or Repeat One."});
  const activeId=settings.activePlaylistId||"",playlist=readPlaylists().find(x=>x.id===activeId);
  if(mode!=="normal"&&!playlist)return res.status(409).json({error:"Create and activate a playlist before choosing a repeat mode."});
  settings.repeatMode=mode;writeJson(SETTINGS_FILE,settings);scheduleAutoDjRestart();
  res.json({ok:true,repeatMode:mode,activePlaylistId:activeId});
});
app.put("/api/music/active-playlist", requireAdmin, (req,res) => {
  const id=String(req.body?.playlistId||""),settings=readJson(SETTINGS_FILE);
  if(id&&!readPlaylists().some(x=>x.id===id))return res.status(404).json({error:"Playlist not found."});
  if(id){
    const playlist=readPlaylists().find(x=>x.id===id),tracks=readTracks();
    playlist.trackIds.forEach(trackId=>{const track=tracks.find(t=>t.id===trackId);if(track)track.onAir=true;});
    saveTracks(tracks);
  }
  settings.activePlaylistId=id;writeJson(SETTINGS_FILE,settings);scheduleAutoDjRestart();
  res.json({ok:true,activePlaylistId:id});
});

app.get("/api/audience", requireAdmin, (req, res) => {
  const stats = JSON.parse(fs.readFileSync(ANALYTICS_FILE, "utf8"));
  const today = new Date().toISOString().slice(0, 10);
  const todayStats = stats.days[today] || { visits: 0, countries: {}, sources: {} };
  const all = Object.values(stats.days).reduce((acc, day) => {
    acc.visits += day.visits || 0;
    for (const [country, count] of Object.entries(day.countries || {})) acc.countries[country] = (acc.countries[country] || 0) + count;
    for (const [source, count] of Object.entries(day.sources || {})) acc.sources[source] = (acc.sources[source] || 0) + count;
    return acc;
  }, { visits: 0, countries: {}, sources: {} });
  res.json({ today: todayStats, total: all, daysTracked: Object.keys(stats.days).length });
});
app.post("/api/upload", requireAdmin, (req, res) => {
  if (!s3Ready()) return res.status(503).json({ error: "Music cloud storage is not configured yet. Existing station storage remains available." });
  if (usedBytes() >= MAX_LIBRARY_BYTES) return res.status(413).json({ error: "The 3GB music library limit has been reached." });
  upload.array("audio", 200)(req, res, async err => {
    const files = req.files || [];
    const removeTemps = () => files.forEach(file => { try { fs.unlinkSync(file.path); } catch {} });
    if (err) { removeTemps(); return res.status(400).json({ error: err.message }); }
    if (!files.length) return res.status(400).json({ error: "Choose one or more audio files." });
    const incomingBytes = files.reduce((sum, file) => sum + file.size, 0);
    if (usedBytes() + incomingBytes > MAX_LIBRARY_BYTES) {
      removeTemps();
      return res.status(413).json({ error: "These files would exceed the 3GB total music library limit." });
    }
    const added = [];
    try {
      for (const [index, file] of files.entries()) {
        const id = Date.now().toString() + "-" + index + "-" + crypto.randomBytes(3).toString("hex");
        const storageKey = "audio/" + id + "-" + path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, "_");
        const task = new Upload({
          client: s3,
          params: { Bucket: process.env.S3_BUCKET, Key: storageKey, Body: fs.createReadStream(file.path), ContentType: file.mimetype || "application/octet-stream" },
          queueSize: 4, partSize: 10 * 1024 * 1024, leavePartsOnError: false
        });
        await task.done();
        added.push({ id, name: file.originalname, filename: path.basename(storageKey), storageKey, size: file.size,
          url: "/music/" + encodeURIComponent(id), onAir: true });
      }
      const tracks = readTracks();
      tracks.push(...added);
      saveTracks(tracks);
      scheduleAutoDjRestart();
      res.json({ ok: true, tracks: added });
    } catch (error) {
      await Promise.all(added.map(t => s3.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: t.storageKey })).catch(() => {})));
      res.status(502).json({ error: "Cloud upload failed: " + error.message });
    } finally { removeTemps(); }
  });
});
app.get("/api/admin/radio-jambo", requireAdmin, (req,res) => {
  const history=readJson(RADIO_JAMBO_HISTORY_FILE);
  const active=externalBroadcastState.mode==="Scheduled Radio Jambo relay";
  res.set("Cache-Control","no-store").json({active,mode:externalBroadcastState.mode||"Standby",sessions:history.sessions||[]});
});
app.post("/api/admin/radio-jambo/control", requireAdmin, (req,res) => {
  const action=String(req.body?.action||"");
  const settings=readJson(SETTINGS_FILE);
  if(action==="autoDj"){
    settings.autoDj=true;settings.manualBroadcast={mode:"autoDj",label:"Auto DJ",requestId:crypto.randomUUID()};
  }else if(action==="show"){
    const streamUrl=String(req.body?.streamUrl||"").trim(),label=String(req.body?.label||"").trim().slice(0,80)||"Other show";
    try{const u=new URL(streamUrl);if(u.protocol!=="https:")throw new Error();}catch{return res.status(400).json({error:"Enter a valid HTTPS audio stream URL for the other show."});}
    settings.manualBroadcast={mode:"show",label,streamUrl,requestId:crypto.randomUUID()};
  }else if(action==="resumeSchedule"){settings.manualBroadcast=null;}
  else return res.status(400).json({error:"Choose Auto DJ, another show, or resume the schedule."});
  writeJson(SETTINGS_FILE,settings);
  res.json({ok:true,message:action==="autoDj"?"Radio Jambo handover requested; Auto DJ will take over.":action==="show"?"The selected show has been queued for broadcast.":"Automatic broadcast scheduling has been resumed."});
});
app.get("/api/admin/broadcast/status", requireAdmin, (req,res) => { const settings=readJson(SETTINGS_FILE); const pending=!!settings.priorityRequestId && settings.priorityRequestId!==externalBroadcastState.priorityRequestId; res.set("Cache-Control","no-store").json({mode:externalBroadcastState.mode||"Standby",autoDjEnabled:!!settings.autoDj,autoDjRunning:!!externalBroadcastState.autoDjRunning,priorityTrackId:settings.priorityTrackId||"",priorityPending:pending,priorityRequestId:settings.priorityRequestId||""}); });
app.post("/api/admin/broadcast/track", requireAdmin, (req, res) => {
  const trackId = String(req.body?.trackId || "");
  const tracks = readTracks();
  const track = tracks.find(item => item.id === trackId);
  if (!track) return res.status(404).json({ error: "Track not found in the music library." });
  track.onAir = true;
  saveTracks(tracks);
  const settings = readJson(SETTINGS_FILE);
  settings.autoDj = true;
  settings.priorityTrackId = track.id;
  settings.priorityRequestId = crypto.randomUUID();
  settings.priorityRequestAt = Date.now();
  writeJson(SETTINGS_FILE, settings);
  scheduleAutoDjRestart();
  res.json({ ok: true, message: track.name + " has been sent to the broadcast engine as Play Now." });
});
app.get("/api/admin/broadcast/queue", requireAdmin, (req,res) => {
  const settings=readJson(SETTINGS_FILE),byId=new Map(readTracks().map(t=>[t.id,t]));
  const queue=(Array.isArray(settings.upNextQueue)?settings.upNextQueue:[]).map(id=>byId.get(id)).filter(Boolean).map(t=>({id:t.id,name:t.name,artist:t.artist||t.metadata?.artist||"",size:t.size||0}));
  res.set("Cache-Control","no-store").json({queue,currentMode:externalBroadcastState.mode||"Standby"});
});
app.post("/api/admin/broadcast/queue", requireAdmin, (req,res) => {
  const trackId=String(req.body?.trackId||""),tracks=readTracks(),track=tracks.find(t=>t.id===trackId);
  if(!track)return res.status(404).json({error:"Track not found in the music library."});
  const settings=readJson(SETTINGS_FILE),queue=Array.isArray(settings.upNextQueue)?settings.upNextQueue:[];
  if(queue.includes(trackId))return res.status(409).json({error:"This song is already in the Up Next queue."});
  if(queue.length>=100)return res.status(400).json({error:"The Up Next queue is full (100 songs maximum)."});
  track.onAir=true;saveTracks(tracks);queue.push(trackId);settings.upNextQueue=queue;settings.autoDj=true;writeJson(SETTINGS_FILE,settings);
  scheduleAutoDjRestart();res.status(201).json({ok:true,message:track.name+" added to the end of Up Next.",queue});
});
app.put("/api/admin/broadcast/queue", requireAdmin, (req,res) => {
  const ids=req.body?.ids,tracks=readTracks(),valid=new Set(tracks.map(t=>t.id));
  if(!Array.isArray(ids)||ids.length>100||new Set(ids).size!==ids.length||!ids.every(id=>typeof id==="string"&&valid.has(id)))return res.status(400).json({error:"Queue order must contain up to 100 unique songs from the library."});
  const settings=readJson(SETTINGS_FILE);settings.upNextQueue=ids;writeJson(SETTINGS_FILE,settings);scheduleAutoDjRestart();res.json({ok:true,queue:ids});
});
app.delete("/api/admin/broadcast/queue/:id", requireAdmin, (req,res) => {
  const settings=readJson(SETTINGS_FILE),queue=Array.isArray(settings.upNextQueue)?settings.upNextQueue:[];
  if(!queue.includes(req.params.id))return res.status(404).json({error:"Song not found in Up Next queue."});
  settings.upNextQueue=queue.filter(id=>id!==req.params.id);writeJson(SETTINGS_FILE,settings);scheduleAutoDjRestart();res.json({ok:true});
});
app.put("/api/tracks/order", requireAdmin, (req, res) => {
  const ids = req.body && req.body.ids;
  const tracks = readTracks();
  if (!Array.isArray(ids) || ids.length !== tracks.length || new Set(ids).size !== tracks.length || !ids.every(id => tracks.some(t => t.id === id))) {
    return res.status(400).json({ error: "Playlist order must include every track exactly once." });
  }
  const byId = new Map(tracks.map(t => [t.id, t]));
  saveTracks(ids.map(id => byId.get(id)));
  scheduleAutoDjRestart();
  res.json({ ok: true });
});
app.put("/api/tracks/:id", requireAdmin, (req, res) => {
  const tracks = readTracks();
  const track = tracks.find(t => t.id === req.params.id);
  if (!track) return res.status(404).json({ error: "Track not found" });
  if (typeof req.body.onAir === "boolean") track.onAir = req.body.onAir;
  saveTracks(tracks);
  scheduleAutoDjRestart();
  res.json({ ok: true, track: { id: track.id, onAir: track.onAir !== false } });
});
app.delete("/api/tracks", requireAdmin, async (req, res) => {
  const ids = req.body && req.body.ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 200 || ids.some(id => typeof id !== "string") || new Set(ids).size !== ids.length) return res.status(400).json({ error: "Select between 1 and 200 unique songs to delete." });
  const tracks = readTracks(), settings = readJson(SETTINGS_FILE);
  if (settings.priorityTrackId && ids.includes(settings.priorityTrackId)) return res.status(409).json({ error: "A selected song is queued for an Admin broadcast. Wait until it finishes before deleting it." });
  const selected = tracks.filter(t => ids.includes(t.id));
  if (selected.length !== ids.length) return res.status(404).json({ error: "One or more songs were not found. Refresh the library and try again." });
  const deleted = [], failed = [];
  for (const track of selected) {
    try {
      if (track.storageKey) await s3.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: track.storageKey }));
      else await fs.promises.unlink(path.join(MUSIC_DIR, track.filename)).catch(error => { if (error.code !== "ENOENT") throw error; });
      deleted.push(track.id);
    } catch (error) { console.error("Music deletion failed:", error.message); failed.push(track.id); }
  }
  if (deleted.length) { saveTracks(tracks.filter(t => !deleted.includes(t.id))); pruneMusicPlaylists(deleted); scheduleAutoDjRestart(); }
  res.status(failed.length ? 502 : 200).json({ ok: failed.length === 0, deletedCount: deleted.length, failedCount: failed.length, error: failed.length ? deleted.length + " deleted; " + failed.length + " failed. Retry after refreshing." : undefined });
});
app.delete("/api/tracks/:id", requireAdmin, async (req, res) => {
  const tracks = readTracks(), track = tracks.find(t => t.id === req.params.id);
  if (!track) return res.status(404).json({ error: "Track not found" });
  if (readJson(SETTINGS_FILE).priorityTrackId === track.id) return res.status(409).json({ error: "This song is queued for an Admin broadcast and cannot be deleted until that request finishes." });
  try {
    if (track.storageKey) await s3.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: track.storageKey }));
    else await fs.promises.unlink(path.join(MUSIC_DIR, track.filename)).catch(error => { if (error.code !== "ENOENT") throw error; });
    saveTracks(tracks.filter(t => t.id !== track.id)); pruneMusicPlaylists([track.id]); scheduleAutoDjRestart(); res.json({ ok: true });
  } catch (error) { console.error("Music deletion failed:", error.message); res.status(502).json({ error: "Could not delete the audio file. The song remains in the library." }); }
});
app.get("/music/:id", async (req, res) => {
  const onlineTrack = readTracks().find(t => t.id === req.params.id && t.onlineSourceUrl);
  if (onlineTrack) {
    try { const source = new URL(onlineTrack.onlineSourceUrl); if (source.protocol !== "https:") return res.status(403).end(); return res.redirect(302, source.href); }
    catch { return res.status(502).end(); }
  }
  const track = readTracks().find(t => t.id === req.params.id || (!t.storageKey && t.filename === req.params.id));
  if (!track) return res.status(404).end();
  try {
    if (track.storageKey) {
      const url = await musicObjectUrl(track);
      return res.redirect(302, url);
    }
    return res.sendFile(path.join(MUSIC_DIR, track.filename));
  } catch (error) { console.error("Music delivery failed:", error.message); res.status(502).end(); }
});

const NEWS_FILE = path.join(__dirname, "storage", "news.json");
const SHOWS_FILE = path.join(__dirname, "storage", "shows.json");
const SETTINGS_FILE = path.join(__dirname, "storage", "settings.json");
for (const [f, initial] of [[NEWS_FILE, "[]"], [SHOWS_FILE, "[]"], [SETTINGS_FILE, JSON.stringify({ autoDj: true })]]) {
  if (!fs.existsSync(f)) fs.writeFileSync(f, initial);
}
const readJson = f => JSON.parse(fs.readFileSync(f, "utf8"));
const writeJson = (f, value) => fs.writeFileSync(f, JSON.stringify(value, null, 2));
const PLAYLISTS_FILE = path.join(__dirname, "storage", "music-playlists.json");
if (!fs.existsSync(PLAYLISTS_FILE)) fs.writeFileSync(PLAYLISTS_FILE, "[]");
const readPlaylists = () => readJson(PLAYLISTS_FILE);
const savePlaylists = rows => writeJson(PLAYLISTS_FILE, rows);
function pruneMusicPlaylists(deletedIds) {
  const rows=readPlaylists();
  rows.forEach(item=>{item.trackIds=(item.trackIds||[]).filter(id=>!deletedIds.includes(id));});
  savePlaylists(rows);
  const settings=readJson(SETTINGS_FILE),active=rows.find(item=>item.id===settings.activePlaylistId);
  settings.upNextQueue=(Array.isArray(settings.upNextQueue)?settings.upNextQueue:[]).filter(id=>!deletedIds.includes(id));
  if(settings.activePlaylistId&&(!active||!active.trackIds.length)){settings.activePlaylistId="";settings.repeatMode="normal";}
  writeJson(SETTINGS_FILE,settings);
}

const validTrackIds = ids => Array.isArray(ids) && ids.length > 0 && ids.length <= 500 &&
  new Set(ids).size === ids.length && ids.every(id => typeof id === "string" && readTracks().some(track => track.id === id));


function beginDwTrafficSession(slot, slotKey) {
  const data = readJson(DW_TRAFFIC_FILE);
  const session = {
    id: crypto.randomUUID(), slot: slot.label, slotKey,
    startedAt: new Date().toISOString(), endedAt: null, endReason: null,
    currentListeners: null, peakListeners: 0, listenerMinutes: 0,
    sampleCount: 0, trackingAvailable: false, lastSampleAt: null,
    lastListenerCount: null
  };
  data.sessions = [session, ...(data.sessions || [])].slice(0, 90);
  writeJson(DW_TRAFFIC_FILE, data);
  dwTrafficCurrentSessionId = session.id;
}
function updateDwTrafficSample(listenerCount) {
  const data = readJson(DW_TRAFFIC_FILE);
  const session = (data.sessions || []).find(x => x.id === dwTrafficCurrentSessionId);
  if (!session) return;
  const now = Date.now();
  const previousAt = session.lastSampleAt ? Date.parse(session.lastSampleAt) : null;
  if (previousAt && Number.isFinite(session.lastListenerCount)) {
    const minutes = Math.min(1, Math.max(0, now - previousAt) / 60000);
    session.listenerMinutes += ((session.lastListenerCount + listenerCount) / 2) * minutes;
  }
  session.currentListeners = listenerCount;
  session.peakListeners = Math.max(session.peakListeners || 0, listenerCount);
  session.sampleCount = (session.sampleCount || 0) + 1;
  session.trackingAvailable = true;
  session.lastSampleAt = new Date(now).toISOString();
  session.lastListenerCount = listenerCount;
  writeJson(DW_TRAFFIC_FILE, data);
}
function markDwTrafficUnavailable() {
  const data = readJson(DW_TRAFFIC_FILE);
  const session = (data.sessions || []).find(x => x.id === dwTrafficCurrentSessionId);
  if (!session) return;
  session.trackingAvailable = false;
  session.currentListeners = null;
  writeJson(DW_TRAFFIC_FILE, data);
}
function finishDwTrafficSession(reason) {
  if (dwTrafficPollTimer) clearInterval(dwTrafficPollTimer);
  dwTrafficPollTimer = null;
  dwTrafficPolling = false;
  if (!dwTrafficCurrentSessionId) return;
  const data = readJson(DW_TRAFFIC_FILE);
  const session = (data.sessions || []).find(x => x.id === dwTrafficCurrentSessionId);
  if (session && !session.endedAt) {
    session.endedAt = new Date().toISOString();
    session.endReason = reason;
    session.currentListeners = 0;
  }
  writeJson(DW_TRAFFIC_FILE, data);
  dwTrafficCurrentSessionId = null;
}
function readIcecastListenerCount() {
  return new Promise(resolve => {
    const request = http.get({
      hostname: ICECAST_HOST, port: ICECAST_PORT, path: "/status-json.xsl",
      timeout: 3000, headers: { Accept: "application/json" }
    }, response => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", chunk => { body += chunk; if (body.length > 1024 * 1024) request.destroy(); });
      response.on("end", () => {
        try {
          const root = JSON.parse(body);
          let sources = root?.icestats?.source || [];
          if (!Array.isArray(sources)) sources = [sources];
          const source = sources.find(item =>
            String(item.mount || "").replace(/\/$/, "") === ICECAST_MOUNT.replace(/\/$/, "") ||
            String(item.listenurl || "").endsWith(ICECAST_MOUNT)
          ) || (sources.length === 1 ? sources[0] : null);
          if (!source || source.listeners === undefined) return resolve(null);
          const count = Number(source.listeners);
          resolve(Number.isFinite(count) && count >= 0 ? count : null);
        } catch { resolve(null); }
      });
    });
    request.on("timeout", () => request.destroy());
    request.on("error", () => resolve(null));
  });
}
async function pollDwTraffic() {
  if (!dwTrafficCurrentSessionId || dwTrafficPolling) return;
  dwTrafficPolling = true;
  try {
    const count = await readIcecastListenerCount();
    if (count === null) markDwTrafficUnavailable();
    else updateDwTrafficSample(count);
  } catch { markDwTrafficUnavailable(); }
  finally { dwTrafficPolling = false; }
}
function startDwTrafficPolling() {
  if (dwTrafficPollTimer) clearInterval(dwTrafficPollTimer);
  pollDwTraffic();
  dwTrafficPollTimer = setInterval(pollDwTraffic, 15000);
}

// DW Kiswahili daily relay schedule in Tanzania time (Africa/Dar_es_Salaam).
// The authorized HTTPS audio source is supplied by the station administrator.
const DW_NEWS_SLOTS = [
  { hour: 6, minute: 0, durationMinutes: 30, label: "06:00 AM" },
  { hour: 13, minute: 0, durationMinutes: 60, label: "01:00 PM" },
  { hour: 18, minute: 0, durationMinutes: 30, label: "06:00 PM" }
];
function darEsSalaamParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(p => p.type !== "literal").map(p => [p.type, p.value]));
}
function stopDwBroadcast(reason = "DW Kiswahili slot ended") {
  stopDwRecording(reason);
  if (dwBroadcastTimer) clearTimeout(dwBroadcastTimer);
  dwBroadcastTimer = null;
  const child = dwBroadcastProcess;
  if (!child) return;
  dwBroadcastProcess = null;
  finishDwTrafficSession(reason);
  console.log(reason);
  child.kill("SIGTERM");
  if (readJson(SETTINGS_FILE).autoDj && !liveHostProcess) setTimeout(startAutoDj, 1500);
}
const DW_RECORDINGS_FILE = path.join(__dirname, "storage", "dw-recordings.json");
if (!fs.existsSync(DW_RECORDINGS_FILE)) fs.writeFileSync(DW_RECORDINGS_FILE, JSON.stringify({ recordings: [] }));
const readDwRecordings = () => readJson(DW_RECORDINGS_FILE).recordings || [];
const MUSIC_RECORDINGS_FILE = path.join(__dirname, "storage", "music-recordings.json");
if (!fs.existsSync(MUSIC_RECORDINGS_FILE)) fs.writeFileSync(MUSIC_RECORDINGS_FILE, JSON.stringify({ recordings: [] }));
const readMusicRecordings = () => readJson(MUSIC_RECORDINGS_FILE).recordings || [];
const requireFullAdmin = (req, res, next) => req.session?.admin ? next() : res.status(401).json({ error: "Station administrator login required." });

function startDwRecording(sourceUrl, slot, slotKey) {
  if (!s3Ready() || dwRecordingProcess) {
    console.log("DW recording unavailable: cloud object storage is not configured or a recording is already active.");
    return;
  }
  const safeSlot = String(slotKey).replace(/[^a-zA-Z0-9_-]/g, "-");
  const filePath = path.join("/tmp", "hi5tz-dw-" + safeSlot + "-" + Date.now() + ".mp3");
  const child = spawn(ffmpegPath, [
    "-hide_banner", "-loglevel", "warning",
    "-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "5",
    "-i", sourceUrl, "-vn", "-c:a", "libmp3lame", "-b:a", "128k",
    "-f", "mp3", filePath
  ], { stdio: ["ignore", "ignore", "pipe"] });
  dwRecordingProcess = child;
  dwRecordingFilePath = filePath;
  dwRecordingFinalizing = false;
  child.stderr.on("data", chunk => console.log("DW recorder:", String(chunk).trim().slice(0, 400)));
  child.on("error", error => {
    console.error("DW recorder process error:", error.message);
    if (dwRecordingProcess === child) dwRecordingProcess = null;
    finalizeDwRecording(filePath, slot, slotKey, "Recorder process error");
  });
  child.on("exit", (code, signal) => {
    if (dwRecordingProcess === child) dwRecordingProcess = null;
    finalizeDwRecording(filePath, slot, slotKey, "DW recording finished");
    console.log("DW recorder stopped:", code, signal);
  });
}
async function finalizeDwRecording(filePath, slot, slotKey, reason) {
  if (dwRecordingFinalizing) return;
  dwRecordingFinalizing = true;
  if (dwRecordingFilePath === filePath) dwRecordingFilePath = null;
  try {
    if (!fs.existsSync(filePath)) return;
    const size = fs.statSync(filePath).size;
    if (size < 4096 || !s3Ready()) {
      console.log("DW recording discarded: file was empty or cloud storage unavailable.");
      return;
    }
    const id = crypto.randomUUID();
    const storageKey = "dw-recordings/" + id + ".mp3";
    const task = new Upload({
      client: s3,
      params: { Bucket: process.env.S3_BUCKET, Key: storageKey, Body: fs.createReadStream(filePath), ContentType: "audio/mpeg" },
      queueSize: 2, partSize: 10 * 1024 * 1024, leavePartsOnError: false
    });
    await task.done();
    const now = Date.now();
    const recordings = readDwRecordings();
    recordings.unshift({
      id, name: "DW Kiswahili · " + slot.label,
      slot: slot.label, slotKey, storageKey, size,
      recordedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 12 * 60 * 60 * 1000).toISOString(),
      status: "ready"
    });
    writeJson(DW_RECORDINGS_FILE, { recordings: recordings.slice(0, 100) });
    console.log("Saved DW recording to cloud storage; it expires in 12 hours.", reason);
  } catch (error) {
    console.error("Could not save DW recording:", error.message);
  } finally {
    try { fs.unlinkSync(filePath); } catch {}
    dwRecordingFinalizing = false;
  }
}
function stopDwRecording(reason) {
  const child = dwRecordingProcess;
  if (!child) return;
  dwRecordingProcess = null;
  console.log("Stopping DW recording:", reason);
  child.kill("SIGTERM");
}
async function cleanupExpiredDwRecordings() {
  if (!s3Ready()) return;
  const recordings = readDwRecordings();
  const now = Date.now();
  const expired = recordings.filter(item => Date.parse(item.expiresAt) <= now);
  if (!expired.length) return;
  await Promise.all(expired.map(item => s3.send(new DeleteObjectCommand({
    Bucket: process.env.S3_BUCKET, Key: item.storageKey
  })).catch(error => console.error("DW recording expiry cleanup:", error.message))));
  const expiredIds = new Set(expired.map(item => item.id));
  writeJson(DW_RECORDINGS_FILE, { recordings: recordings.filter(item => !expiredIds.has(item.id)) });
  const tracks = readTracks();
  const kept = tracks.filter(track => !expiredIds.has(track.dwRecordingId));
  if (kept.length !== tracks.length) {
    saveTracks(kept);
    scheduleAutoDjRestart();
  }
}
setInterval(() => cleanupExpiredDwRecordings().catch(error => console.error("DW recording cleanup failed:", error.message)), 60000);
cleanupExpiredDwRecordings().catch(error => console.error("DW recording cleanup failed:", error.message));

function startDwBroadcast(slot, slotKey) {
  const settings = readJson(SETTINGS_FILE);
  const sourceUrl = String(settings.dwKiswahiliStreamUrl || process.env.DW_KISWAHILI_STREAM_URL || "").trim();
  if (!sourceUrl || !/^https:\/\//i.test(sourceUrl) || liveHostProcess || dwBroadcastProcess) return false;
  if (!process.env.ICECAST_SOURCE_PASSWORD) {
    console.log("DW schedule waiting: ICECAST_SOURCE_PASSWORD is not configured.");
    return false;
  }
  stopAutoDj();
  const target = "icecast://source:" + encodeURIComponent(process.env.ICECAST_SOURCE_PASSWORD) +
    "@" + ICECAST_HOST + ":" + ICECAST_PORT + ICECAST_MOUNT;
  console.log("Starting scheduled DW Kiswahili relay for " + slot.label + " Tanzania time.");
  const child = spawn(ffmpegPath, [
    "-hide_banner", "-loglevel", "warning",
    "-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "5",
    "-i", sourceUrl, "-vn", "-af", "highpass=f=35,lowpass=f=16000,afftdn=nf=-35:tn=1,loudnorm=I=-18:TP=-2:LRA=11", "-c:a", "libmp3lame", "-b:a", "128k",
    "-content_type", "audio/mpeg", "-f", "mp3", target
  ], { stdio: ["ignore", "ignore", "pipe"] });
  dwBroadcastProcess = child;
  // DW archive policy: retain the complete scheduled programme, including presenters, news and adverts.
  // Recording is stored in object storage and automatically expires after 12 hours.
  startDwRecording(sourceUrl, slot, slotKey);
  beginDwTrafficSession(slot, slotKey);
  startDwTrafficPolling();
  child.stderr.on("data", chunk => console.log("DW relay:", String(chunk).trim().slice(0, 500)));
  child.on("error", err => {
    console.error("DW relay process error:", err.message);
    if (dwBroadcastProcess === child) dwBroadcastProcess = null;
    stopDwRecording("DW relay process error");
    finishDwTrafficSession("DW relay process error");
    if (readJson(SETTINGS_FILE).autoDj && !liveHostProcess) setTimeout(startAutoDj, 1500);
  });
  child.on("exit", (code, signal) => {
    if (dwBroadcastProcess !== child) return;
    dwBroadcastProcess = null;
    stopDwRecording("DW relay process ended");
    finishDwTrafficSession("DW relay process ended");
    console.log("DW relay ended:", code, signal);
    if (readJson(SETTINGS_FILE).autoDj && !liveHostProcess) setTimeout(startAutoDj, 1500);
  });
  const now = darEsSalaamParts();
  const elapsedMs = (Number(now.minute) * 60000) + (Number(now.second) * 1000);
  const remainingMs = Math.max(1000, slot.durationMinutes * 60000 - elapsedMs);
  dwBroadcastTimer = setTimeout(() => {
    if (dwBroadcastSlotKey === slotKey) stopDwBroadcast("Scheduled DW Kiswahili slot completed; returning to Auto DJ.");
  }, remainingMs);
  return true;
}
function checkDwSchedule() {
  if (process.env.BROADCAST_ENGINE_ENABLED === "true") return;
  try {
    const settings = readJson(SETTINGS_FILE);
    const parts = darEsSalaamParts();
    const hour = Number(parts.hour), minute = Number(parts.minute);
    const today = parts.year + "-" + parts.month + "-" + parts.day;
    const slot = DW_NEWS_SLOTS.find(item => {
      const elapsed = (hour * 60 + minute) - (item.hour * 60 + item.minute);
      return elapsed >= 0 && elapsed < item.durationMinutes;
    });
    if (settings.dwKiswahiliScheduleEnabled === false || !slot) {
      if (!slot) dwBroadcastSlotKey = null;
      return;
    }
    const slotKey = today + "-" + slot.hour;
    if (dwBroadcastSlotKey === slotKey) return;
    const sourceUrl = String(settings.dwKiswahiliStreamUrl || process.env.DW_KISWAHILI_STREAM_URL || "").trim();
    if (!sourceUrl || !/^https:\/\//i.test(sourceUrl) || liveHostProcess || dwBroadcastProcess) return;
    if (startDwBroadcast(slot, slotKey)) dwBroadcastSlotKey = slotKey;
  } catch (error) {
    console.error("DW schedule check failed:", error.message);
  }
}

const mediaStorage = multer.diskStorage({
  destination: MEDIA_DIR,
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, "");
    cb(null, Date.now() + "-" + crypto.randomBytes(6).toString("hex") + ext);
  }
});
const mediaUpload = multer({
  storage: mediaStorage,
  limits: { fileSize: 200 * 1024 * 1024, files: 2 },
  fileFilter: (req, file, cb) => {
    const imageOk = file.fieldname === "image" && /^image\/(jpeg|png|webp|gif)$/.test(file.mimetype);
    const videoOk = file.fieldname === "video" && /^video\/(mp4|webm|quicktime)$/.test(file.mimetype);
    cb(imageOk || videoOk ? null : new Error("Use JPG, PNG, WEBP or GIF images and MP4, WEBM or MOV videos."), imageOk || videoOk);
  }
});
app.post("/api/news/media", requireAdmin, (req, res) => {
  mediaUpload.fields([{ name: "image", maxCount: 1 }, { name: "video", maxCount: 1 }])(req, res, err => {
    if (err) return res.status(400).json({ error: err.message });
    const image = req.files?.image?.[0];
    const video = req.files?.video?.[0];
    res.json({
      imageUrl: image ? "/media/" + encodeURIComponent(image.filename) : "",
      videoUrl: video ? "/media/" + encodeURIComponent(video.filename) : ""
    });
  });
});
app.use("/media", express.static(MEDIA_DIR, { acceptRanges: true }));

// External Kiswahili news feeds. The server discovers RSS/Atom links from each
// publisher page and only stores headlines, short descriptions and source links.
const NEWS_FEED_SOURCES = [
  { id: "bbc", name: "BBC Swahili", page: "https://www.bbc.com/swahili", feedUrls: ["https://feeds.bbci.co.uk/swahili/rss.xml", "https://news.google.com/rss/search?q=site%3Abbc.com%2Fswahili+OR+site%3Abbc.co.uk%2Fswahili&hl=sw&gl=TZ&ceid=TZ%3Asw"], feedPages: ["https://www.bbc.com/swahili"] },
  { id: "voa", name: "VOA Swahili", page: "https://www.voaswahili.com/", feedUrls: ["https://www.voaswahili.com/api/z-_ktl-vomx-tperr-r", "https://www.voaswahili.com/api/zrykql-vomx-tpeor-o", "https://news.google.com/rss/search?q=site%3Avoaswahili.com&hl=sw&gl=TZ&ceid=TZ%3Asw"], feedPages: ["https://www.voaswahili.com/rssfeeds", "https://www.voaswahili.com/"] },
  { id: "dw", name: "DW Kiswahili", page: "https://www.dw.com/sw/", feedUrls: ["https://www.youtube.com/feeds/videos.xml?channel_id=UCA_Fjr6R2D8BCPENte67Paw", "https://rsshub.app/dw/news/sw", "https://rsshub.app/dw/rss/rss-sw-all", "https://news.google.com/rss/search?q=%22DW+Kiswahili%22+OR+site%3Adw.com%2Fsw&hl=sw&gl=TZ&ceid=TZ%3Asw"], feedPages: ["https://www.dw.com/sw/"] },
  { id: "trt", name: "TRT Kiswahili", page: "https://www.trt.net.tr/kiswahili", feedUrls: ["https://news.google.com/rss/search?q=site%3Atrt.net.tr%2Fkiswahili+OR+site%3Atrt.global%2Fswahili&hl=sw&gl=TZ&ceid=TZ%3Asw"], feedPages: ["https://www.trt.net.tr/kiswahili"] },
  { id: "nhk", name: "NHK WORLD-JAPAN Kiswahili", page: "https://www3.nhk.or.jp/nhkworld/sw/", feedUrls: ["https://www3.nhk.or.jp/rj/podcast/rss/swahili.xml", "https://news.google.com/rss/search?q=site%3Anhk.or.jp%2Fnhkworld%2Fsw&hl=sw&gl=TZ&ceid=TZ%3Asw"], feedPages: ["https://www3.nhk.or.jp/nhkworld/sw/"] },
  { id: "bbc-culture", name: "BBC Culture & Entertainment", page: "https://www.bbc.com/culture", feedUrls: ["https://www.bbc.com/culture/feed.rss"], feedPages: ["https://www.bbc.com/culture"] },
  { id: "tz-football", name: "Ligi Kuu Tanzania — Habari za Michezo", page: "https://news.google.com/", feedUrls: ["https://news.google.com/rss/search?q=(%22Ligi+Kuu+Tanzania%22+OR+Simba+OR+Yanga+OR+%22Azam+FC%22)+football&hl=sw&gl=TZ&ceid=TZ%3Asw"], feedPages: [] },
  { id: "uk-football", name: "Soka la Uingereza — Habari za Michezo", page: "https://news.google.com/", feedUrls: ["https://news.google.com/rss/search?q=(%22Premier+League%22+OR+%22FA+Cup%22+OR+Championship)+football&hl=sw&gl=TZ&ceid=TZ%3Asw"], feedPages: [] }
];
let syndicatedNews = [];
let newsFeedStatus = NEWS_FEED_SOURCES.map(s => ({ id:s.id, name:s.name, status:"Waiting for first refresh", count:0 }));
let newsRefreshPromise = null;
const decodeXml = value => String(value || "")
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/<[^>]*>/g, " ")
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/\s+/g, " ").trim();
const tagValue = (xml, tag) => {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, ch => "\\" + ch);
  const match = xml.match(new RegExp("<(?:[\\w.-]+:)?"+escaped+"(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?"+escaped+"\\s*>", "i"));
  return match ? decodeXml(match[1]) : "";
};
function imageCandidate(value) {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return value.map(imageCandidate).find(Boolean) || "";
  if (value && typeof value === "object") return value.url || value.contentUrl || value["@id"] || value.src || "";
  return "";
}
function extractImageFromMarkup(markup, baseUrl) {
  const html = String(markup || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'");
  const tags = html.match(/<(?:img|meta|source)\b[^>]*>/gi) || [];
  const attr = (tag, name) => tag.match(new RegExp("\\b" + name + "\\s*=\\s*[\"']([^\"']+)", "i"))?.[1] || "";
  for (const tag of tags) {
    const value = ["src","data-src","data-lazy-src","data-original","data-original-src","data-image","data-img","content","href"]
      .map(name => attr(tag,name)).find(Boolean) || "";
    const srcset = attr(tag,"srcset") || attr(tag,"data-srcset") || "";
    for (const candidate of [value, srcset ? srcset.split(",").map(x=>x.trim().split(/\s+/)[0]).filter(Boolean).pop() : ""]) {
      try {
        const url = new URL(candidate, baseUrl);
        if (candidate && url.protocol === "https:" && !/\.(?:svg|gif)(?:[?#]|$)/i.test(url.pathname)) return url.href;
      } catch {}
    }
  }
  return "";
}
function normalizeExternalItem(raw, source, baseUrl) {
  const title = String(raw.title || raw.headline || raw.name || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  const body = String(raw.description || raw.summary || raw.abstract || raw.content_text || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  const rawLink = raw.link || raw.url || raw.guid || raw.external_url || "";
  const rawDate = raw.pubDate || raw.published || raw.datePublished || raw.date_published || raw.updated || raw.dateModified || raw.date || raw.created_at || "";
  let link;
  try { link = new URL(rawLink, baseUrl).href; const u = new URL(link); if (!/^https?:$/.test(u.protocol)) return null; } catch { return null; }
  const time = Date.parse(rawDate);
  if (!title || !Number.isFinite(time)) return null;
  // Keep only genuinely recent publisher items, but allow a little clock skew between feeds.
  if (Date.now() - time > 10 * 24 * 60 * 60 * 1000 || time > Date.now() + 2 * 60 * 60 * 1000) return null;
  const safeMediaUrl = value => {
    try {
      const parsed = new URL(String(value || ""), baseUrl);
      if (parsed.protocol !== "https:") return "";
      const host = parsed.hostname.toLowerCase();
      const pathName = decodeURIComponent(parsed.pathname).toLowerCase();
      // Reject generic search-engine/publisher branding and station artwork as story photos.
      if (/(^|\\.)gstatic\\.com$/.test(host) && /branding|googlelogo|favicon|icon/.test(pathName)) return "";
      if (/(^|\\.)google\\.com$/.test(host) && /logo|branding|favicon|icon/.test(pathName)) return "";
      if (/(^|[\\/_-])(logo|logotype|favicon|icon|avatar|sprite|placeholder|default-image)([\\/_-]|\\.)/.test(pathName)) return "";
      return parsed.href;
    } catch { return ""; }
  };
  const imageUrl = safeMediaUrl(imageCandidate(raw.imageUrl || raw.image || raw.thumbnail || raw.enclosure?.image || raw.enclosure?.url || ""));
  const videoCandidate = raw.videoUrl || raw.video || (raw.enclosure?.type && /^video\//i.test(raw.enclosure.type) ? raw.enclosure.url : "") || "";
  const videoUrl = safeMediaUrl(videoCandidate);
  return { id: source.id + ":" + Buffer.from(link).toString("base64url").slice(0,48), title:title.slice(0,220),
    body:body.slice(0,420), createdAt:new Date(time).toISOString(), sourceName:source.name,
    sourceUrl:link, publishedAtText:String(rawDate), imageUrl, videoUrl, external:true };
}
function parseSyndication(xml, source, baseUrl) {
  const trimmed = String(xml || "").trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const data = JSON.parse(trimmed);
      const rows = Array.isArray(data) ? data : (data.items || data.articles || data.entries || data.results || []);
      return rows.map(item => normalizeExternalItem(item, source, baseUrl)).filter(Boolean)
        .sort((a,b) => Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,20);
    } catch {}
  }
  const entries = trimmed.match(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)>/gi) || [];
  return entries.map(entry => {
    const title = tagValue(entry, "title");
    const description = tagValue(entry, "description") || tagValue(entry, "summary") || tagValue(entry, "content");
    let link = tagValue(entry, "link");
    if (!link) { const atomLink = entry.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*>/i); if (atomLink) link = atomLink[1]; }
    const published = tagValue(entry, "pubDate") || tagValue(entry, "published") || tagValue(entry, "updated") || tagValue(entry, "date") || tagValue(entry, "datePublished");
    const enclosure = entry.match(/<enclosure\b[^>]*url=["']([^"']+)["'][^>]*type=["']([^"']+)["'][^>]*>/i);
    const mediaContent = entry.match(/<media:content\b[^>]*url=["']([^"']+)["'][^>]*medium=["'](image|video)["'][^>]*>/i);
    const mediaThumb = entry.match(/<media:thumbnail\b[^>]*url=["']([^"']+)["']/i);
    const rawDescription = entry.match(/<(?:description|summary|content:encoded)\b[^>]*>([\s\S]*?)<\/(?:description|summary|content:encoded)\s*>/i)?.[1] || "";
    const imageInDescription = extractImageFromMarkup(rawDescription, baseUrl);
    const imageTag = entry.match(/<(?:itunes:)?image\b[^>]*>/i)?.[0] || "";
    const imageAttr = imageTag.match(/\b(?:href|url|src)=["']([^"']+)["']/i)?.[1] || "";
    const rssImage = entry.match(/<image\b[^>]*>[\s\S]*?<url>([\s\S]*?)<\/url>[\s\S]*?<\/image>/i)?.[1] || "";
    return normalizeExternalItem({title,description,link,pubDate:published,
      imageUrl: mediaThumb?.[1] || (mediaContent?.[2] === "image" ? mediaContent[1] : "") || imageInDescription || imageAttr || decodeXml(rssImage),
      videoUrl: mediaContent?.[2] === "video" ? mediaContent[1] : (enclosure && /^video\//i.test(enclosure[2]) ? enclosure[1] : ""),
      enclosure: enclosure ? {url:enclosure[1],type:enclosure[2]} : null
    }, source, baseUrl);
  }).filter(Boolean).sort((a,b) => Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,20);
}
function extractPublisherImage(html, pageUrl) {
  const source = String(html || "");
  const candidates = [];
  const metaTags = source.match(/<meta\b[^>]*>/gi) || [];
  const attr = (tag, name) => tag.match(new RegExp("\\b" + name + "\\s*=\\s*[\"']([^\"']+)", "i"))?.[1] || "";
  for (const tag of metaTags) {
    const property = (attr(tag,"property") || attr(tag,"name") || attr(tag,"itemprop")).toLowerCase();
    const content = attr(tag,"content");
    if (content && ["og:image","og:image:url","twitter:image","twitter:image:src","image"].includes(property)) candidates.push(content);
  }
  const jsonBlocks = source.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi) || [];
  for (const block of jsonBlocks) {
    try {
      const data = JSON.parse(block.replace(/^<script[^>]*>/i, "").replace(/<\/script>$/i, "").trim());
      const visit = value => {
        if (!value || typeof value !== "object") return;
        if (Array.isArray(value)) return value.forEach(visit);
        if (value.image) candidates.push(imageCandidate(value.image));
        if (value.thumbnailUrl) candidates.push(imageCandidate(value.thumbnailUrl));
        visit(value["@graph"]); visit(value.itemListElement); visit(value.mainEntity);
      };
      visit(data);
    } catch {}
  }
  const markupImage = extractImageFromMarkup(source, pageUrl);
  if (markupImage) candidates.push(markupImage);
  const seen = new Set();
  for (const candidate of candidates) {
    try {
      const image = new URL(candidate, pageUrl);
      if (image.protocol !== "https:" || seen.has(image.href)) continue;
      seen.add(image.href);
      const host = image.hostname.toLowerCase();
      const pathname = decodeURIComponent(image.pathname).toLowerCase();
      if (/(^|\\.)gstatic\\.com$/.test(host) && /branding|googlelogo|favicon|icon/.test(pathname)) continue;
      if (/(^|\\.)google\\.com$/.test(host) && /logo|branding|favicon|icon/.test(pathname)) continue;
      if (/(^|[\\/_-])(logo|logotype|favicon|icon|avatar|sprite|placeholder|default-image)([\\/_-]|\\.)/.test(pathname)) continue;
      return image.href;
    } catch {}
  }
  return "";
}
async function enrichPublisherImages(items, source) {
  // Check publisher metadata for every feed, not just football: BBC/DW and
  // Google News items can omit the article photo from their RSS payload.
  const targets = items.slice(0, 4);
  await Promise.allSettled(targets.map(async item => {
    try {
      const page = await fetchText(item.sourceUrl);
      const image = extractPublisherImage(page.text, page.url);
      if (image) item.imageUrl = image;
    } catch (error) {
      console.log("Publisher image lookup skipped (" + source.name + "):", error.message);
    }
  }));
  return items.filter(item => !!item.imageUrl);
}
function parsePublisherPage(html, source, pageUrl) {
  const found = new Map();
  const add = raw => { const item = normalizeExternalItem(raw, source, pageUrl); if (item) found.set(item.sourceUrl,item); };
  const blocks = String(html).match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi) || [];
  for (const block of blocks) {
    const payload = block.replace(/^<script[^>]*>/i,"").replace(/<\/script>$/i,"").trim();
    try {
      const parsed = JSON.parse(payload);
      const visit = node => {
        if (!node || typeof node !== "object") return;
        if (Array.isArray(node)) return node.forEach(visit);
        const types = Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]];
        if (types.some(t => /NewsArticle|Article|ReportageNewsArticle/i.test(String(t)))) {
          const main = typeof node.mainEntityOfPage === "string" ? node.mainEntityOfPage : node.mainEntityOfPage?.["@id"];
          add({title:node.headline || node.name, description:node.description, url:node.url || node["@id"] || main,
            datePublished:node.datePublished || node.dateCreated || node.dateModified, imageUrl:imageCandidate(node.image || node.thumbnailUrl || node.thumbnail)});
        }
        visit(node["@graph"]); visit(node.itemListElement);
      };
      visit(parsed);
    } catch {}
  }
  const articles = String(html).match(/<article\b[\s\S]*?<\/article>/gi) || [];
  for (const article of articles) {
    const anchor = article.match(/<a\b[^>]*href=["']([^"']+)["'][^>]*>/i);
    const heading = article.match(/<(?:h[1-6]|title)[^>]*>([\s\S]*?)<\/(?:h[1-6]|title)>/i);
    const timeTag = article.match(/<time\b[^>]*datetime=["']([^"']+)["'][^>]*>/i);
    const desc = article.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    const articleImage = extractImageFromMarkup(article, pageUrl);
    if (anchor && heading && timeTag) add({title:heading[1].replace(/<[^>]*>/g," "), description:desc?.[1] || "", url:anchor[1], datePublished:timeTag[1], imageUrl:articleImage});
  }
  return [...found.values()].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,20);
}
async function fetchText(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "HI5TZ-Radio-NewsReader/1.0", "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.9, */*;q=0.5" }
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return { text: await response.text(), url: response.url };
  } finally { clearTimeout(timer); }
}
async function discoverFeed(source) {
  // Prefer known RSS endpoints and a publisher-domain filtered RSS fallback.
  // The latter keeps the listener feed working when a publisher changes its page markup.
  for (const feedUrl of source.feedUrls || []) {
    try {
      const result = await fetchText(feedUrl);
      const items = parseSyndication(result.text, source, result.url);
      if (items.length) return { url: result.url, items: await enrichPublisherImages(items, source) };
    } catch (error) {
      console.log("Direct news feed unavailable (" + source.name + "):", error.message);
    }
  }
  const pages = [...new Set(source.feedPages || [source.page])];
  const candidates = [];
  const pageResults = [];
  for (const pageUrl of pages) {
    try {
      const page = await fetchText(pageUrl);
      pageResults.push(page);
      const alternate = /<link\b(?=[^>]*\brel=["'][^"']*alternate[^"']*["'])(?=[^>]*\btype=["'][^"']*(?:rss|atom|xml|json)[^"']*["'])[^>]*>/gi;
      for (const match of page.text.matchAll(alternate)) {
        const href = match[0].match(/\bhref=["']([^"']+)["']/i);
        if (href) candidates.push(new URL(href[1], page.url).href);
      }
      const anchors = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
      for (const match of page.text.matchAll(anchors)) {
        if (/rss|atom|feed|subscribe/i.test(decodeXml(match[2]) + " " + match[1])) candidates.push(new URL(match[1], page.url).href);
      }
    } catch (error) { console.log("News page unavailable (" + source.name + "):", error.message); }
  }
  const unique = [...new Set(candidates)].filter(url => { try { return /^https?:$/.test(new URL(url).protocol); } catch { return false; } });
  for (const url of unique) {
    try {
      const result = await fetchText(url);
      const items = parseSyndication(result.text, source, result.url);
      if (items.length) return {url,items:await enrichPublisherImages(items,source)};
    } catch (error) { console.log("News feed candidate failed (" + source.name + "):", error.message); }
  }
  for (const page of pageResults) {
    const items = parsePublisherPage(page.text, source, page.url);
    if (items.length) return {url:page.url,items:await enrichPublisherImages(items,source),scraped:true};
  }
  throw new Error("Publisher page returned no current dated RSS or article headlines.");
}
async function refreshExternalNews() {
  if (newsRefreshPromise) return newsRefreshPromise;
  newsRefreshPromise = (async () => {
    const results = await Promise.all(NEWS_FEED_SOURCES.map(async source => {
      try {
        const feed = await discoverFeed(source);
        const items = feed.items || [];
        if (!items.length) throw new Error("Publisher returned no current dated headlines.");
        return { source, items, status: { id:source.id, name:source.name, status:feed.scraped ? "Connected (publisher page)" : "Connected (RSS/Atom)", count:items.length, feedUrl:feed.url, checkedAt:new Date().toISOString() } };
      } catch (error) {
        return { source, items:[], status:{ id:source.id, name:source.name, status:"Unavailable: " + String(error.message || error).slice(0,150), count:0, checkedAt:new Date().toISOString() } };
      }
    }));
    const byId = new Map();
    for (const result of results) {
      newsFeedStatus = newsFeedStatus.filter(s => s.id !== result.source.id).concat(result.status);
      for (const item of result.items) byId.set(item.sourceUrl, item);
    }
    syndicatedNews = [...byId.values()].sort((a,b) => Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,80);
    return { items:syndicatedNews.length, sources:newsFeedStatus };
  })();
  try { return await newsRefreshPromise; } finally { newsRefreshPromise = null; }
}
setTimeout(() => refreshExternalNews().catch(err => console.error("News refresh:", err.message)), 2500);
setInterval(() => refreshExternalNews().catch(err => console.error("News refresh:", err.message)), 15 * 60 * 1000);
app.get("/api/news/feeds", requireAdmin, (req,res) => res.json({ sources:newsFeedStatus, itemCount:syndicatedNews.length }));
app.get("/api/news/feeds/status", (req,res) => res.json({ sources:newsFeedStatus.map(({id,name,status,count,checkedAt}) => ({id,name,status,count,checkedAt})), itemCount:syndicatedNews.length }));
app.post("/api/news/feeds/refresh", requireAdmin, async (req,res) => {
  try { res.json(await refreshExternalNews()); }
  catch (error) { res.status(502).json({ error:"News refresh failed: " + error.message }); }
});

app.get("/api/news", async (req, res) => {
  // Wait for a first feed refresh if the listener arrives before startup refresh finishes.
  if (!syndicatedNews.length) {
    try { await (newsRefreshPromise || refreshExternalNews()); }
    catch (error) { console.error("On-demand news refresh:", error.message); }
  }
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const manual = readJson(NEWS_FILE).filter(item => {
    const published = Date.parse(item.createdAt || "");
    return Number.isFinite(published) && published >= cutoff && published <= Date.now() + 60 * 60 * 1000 && (String(item.imageUrl || "").startsWith("/media/") || /^https:\/\//i.test(item.imageUrl || ""));
  });
  res.set("Cache-Control", "no-store");
  res.json([...manual, ...syndicatedNews]
    .filter(item => Number.isFinite(Date.parse(item.createdAt || "")) && (String(item.imageUrl || "").startsWith("/media/") || /^https:\/\//i.test(item.imageUrl || "")))
    .sort((a,b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0,100));
});

const SEO_SITE_URL = process.env.PUBLIC_SITE_URL || "https://hi5tz-radio-website-production.up.railway.app";
const escapeHtml = value => String(value || "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
app.get("/robots.txt", (req, res) => {
  res.type("text/plain").send("User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nSitemap: " + SEO_SITE_URL + "/sitemap.xml\\n");
});
app.get("/sitemap.xml", async (req, res) => {
  if (!syndicatedNews.length) { try { await (newsRefreshPromise || refreshExternalNews()); } catch {} }
  const urls = [
    { loc: SEO_SITE_URL + "/", modified: new Date().toISOString() },
    { loc: SEO_SITE_URL + "/news", modified: new Date().toISOString() }
  ];
  const xml = '<?xml version="1.0" encoding="UTF-8"?>' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    urls.map(item => '<url><loc>' + escapeHtml(item.loc) + '</loc><lastmod>' + item.modified + '</lastmod></url>').join("") +
    '</urlset>';
  res.type("application/xml").send(xml);
});
app.get("/news", async (req, res) => {
  if (!syndicatedNews.length) { try { await (newsRefreshPromise || refreshExternalNews()); } catch {} }
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const manual = readJson(NEWS_FILE).filter(item => {
    const time = Date.parse(item.createdAt || "");
    return Number.isFinite(time) && time >= cutoff && time <= Date.now() + 60 * 60 * 1000 && (String(item.imageUrl || "").startsWith("/media/") || /^https:\/\//i.test(item.imageUrl || ""));
  });
  const items = [...manual, ...syndicatedNews].filter(item => String(item.imageUrl || "").startsWith("/media/") || /^https:\/\//i.test(item.imageUrl || "")).sort((a,b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0,50);
  const cards = items.map(item => {
    const published = new Date(item.createdAt).toISOString();
    let source = ""; try { if (new URL(item.sourceUrl).protocol === "https:") source = item.sourceUrl; } catch {}
    const image = /^https:\/\//i.test(item.imageUrl || "") ? '<img class="news-image" src="' + escapeHtml(item.imageUrl) + '" alt="' + escapeHtml(item.title) + '" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest(\'article\')?.remove()">' : "";
    const video = /^https:\/\//i.test(item.videoUrl || "") && /\.(mp4|webm|mov)(\?|$)/i.test(item.videoUrl) ? '<video class="news-video" controls preload="metadata" src="' + escapeHtml(item.videoUrl) + '"></video>' : "";
    return '<article>' + image + '<h2>' + escapeHtml(item.title) + '</h2><p>' + escapeHtml(item.body) + '</p>' + video + '<p><small>' + escapeHtml(item.sourceName || "HI5TZ Radio") + ' · <time datetime="' + published + '">' + published.slice(0,10) + '</time></small></p>' +
      (source ? '<p><a href="' + escapeHtml(source) + '" rel="nofollow noopener noreferrer">Read the full report at the original publisher</a></p>' : '') + '</article>';
  }).join("");
  const structured = JSON.stringify({"@context":"https://schema.org","@type":"CollectionPage","name":"Latest Swahili News | HI5TZ Radio","description":"Recent Swahili news headlines and brief summaries from trusted publishers, including BBC Swahili, VOA Swahili, DW Kiswahili, TRT Kiswahili and NHK.","url":SEO_SITE_URL+"/news","mainEntity":{"@type":"ItemList","itemListElement":items.map((item,index)=>({"@type":"ListItem","position":index+1,"name":item.title,"url":item.sourceUrl || SEO_SITE_URL+"/news"}))}});
  res.type("html").send('<!doctype html><html lang="sw"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Habari za Kiswahili za Hivi Punde | HI5TZ Radio</title><meta name="description" content="Soma vichwa vya habari vya Kiswahili na muhtasari mfupi kutoka BBC, VOA, DW, TRT na NHK kupitia HI5TZ Radio."><link rel="canonical" href="' + SEO_SITE_URL + '/news"><meta name="robots" content="index,follow"><script type="application/ld+json">' + structured.replace(/</g,"\\u003c") + '</script><style>body{font:16px/1.6 system-ui,sans-serif;max-width:900px;margin:2rem auto;padding:0 1rem;color:#182033}a{color:#9b741f}article{padding:1rem 0;border-bottom:1px solid #ddd}h1{line-height:1.2}</style></head><body><p><a href="/">HI5TZ Radio</a></p><h1>Habari za Kiswahili za Hivi Punde</h1><p>Vichwa vya habari na muhtasari mfupi; fungua kiungo cha chanzo kusoma taarifa kamili.</p>' + (cards || '<p>Habari mpya zitapatikana hivi karibuni.</p>') + '<p><a href="/">Rudi HI5TZ Radio na usikilize mubashara</a></p></body></html>');
});

app.get("/api/shows", (req, res) => res.json(readJson(SHOWS_FILE)));
app.get("/api/settings", (req, res) => res.json({ autoDj: !!readJson(SETTINGS_FILE).autoDj, liveStreamConfigured: !!process.env.ICECAST_SOURCE_PASSWORD }));
app.get("/api/admin/music-recordings", requireFullAdmin, async (req,res) => {
  const recordings=await Promise.all(readMusicRecordings().map(async item=>({
    id:item.id,name:item.name,size:item.size,recordedAt:item.recordedAt,
    playUrl:await getSignedUrl(s3,new GetObjectCommand({Bucket:process.env.S3_BUCKET,Key:item.storageKey}),{expiresIn:300})
  })));
  res.set("Cache-Control","no-store").json({recordingActive:!!externalBroadcastState.musicRecordingActive,storageReady:s3Ready(),recordings});
});
app.post("/api/admin/music-recordings/:id/broadcast", requireFullAdmin, (req,res) => {
  const item=readMusicRecordings().find(row=>row.id===req.params.id);
  if(!item)return res.status(404).json({error:"Saved music recording not found."});
  const tracks=readTracks();
  const trackId="music-rec-"+item.id;
  let track=tracks.find(row=>row.id===trackId);
  if(!track){track={id:trackId,musicRecordingId:item.id,name:item.name,filename:item.id+".mp3",storageKey:item.storageKey,size:item.size,url:"/music/"+encodeURIComponent(trackId),onAir:true};tracks.push(track);}
  else track.onAir=true;
  saveTracks(tracks);
  const settings=readJson(SETTINGS_FILE);
  settings.autoDj=true;settings.priorityTrackId=track.id;settings.priorityRequestId=crypto.randomUUID();
  writeJson(SETTINGS_FILE,settings);
  res.json({ok:true,message:item.name+" queued to play once. Auto DJ will resume afterwards."});
});
app.delete("/api/admin/music-recordings/:id", requireFullAdmin, async (req,res) => {
  const rows=readMusicRecordings(),item=rows.find(row=>row.id===req.params.id);
  if(!item)return res.status(404).json({error:"Saved music recording not found."});
  await s3.send(new DeleteObjectCommand({Bucket:process.env.S3_BUCKET,Key:item.storageKey}));
  writeJson(MUSIC_RECORDINGS_FILE,{recordings:rows.filter(row=>row.id!==item.id)});
  const tracks=readTracks().filter(row=>row.musicRecordingId!==item.id);saveTracks(tracks);
  res.json({ok:true});
});
app.get("/api/admin/dw-recordings", requireAdmin, async (req, res) => {
  const rows = readDwRecordings().filter(item => Date.parse(item.expiresAt) > Date.now());
  const recordings = await Promise.all(rows.map(async item => ({
    id: item.id, name: item.name, slot: item.slot, size: item.size,
    recordedAt: item.recordedAt, expiresAt: item.expiresAt,
    playUrl: await getSignedUrl(s3, new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: item.storageKey }), { expiresIn: 300 })
  })));
  res.json({ recordingActive: externalBroadcastState.recordingActive || !!dwRecordingProcess, storageReady: s3Ready(), recordings });
});
app.post("/api/admin/dw-recordings/:id/add-to-autodj", requireAdmin, (req, res) => {
  const item = readDwRecordings().find(row => row.id === req.params.id && Date.parse(row.expiresAt) > Date.now());
  if (!item) return res.status(404).json({ error: "Recording has expired or is unavailable." });
  const tracks = readTracks();
  let track = tracks.find(row => row.dwRecordingId === item.id);
  if (!track) {
    track = {
      id: "dw-" + item.id, dwRecordingId: item.id, name: item.name,
      filename: item.id + ".mp3", storageKey: item.storageKey, size: item.size,
      url: "/music/" + encodeURIComponent("dw-" + item.id), onAir: true
    };
    tracks.push(track);
  } else {
    track.onAir = true;
  }
  saveTracks(tracks);
  const settings = readJson(SETTINGS_FILE);
  const sameTrackRequest = settings.priorityTrackId === track.id && !!settings.priorityRequestId;
  const sameTrackPending = sameTrackRequest && externalBroadcastState.priorityRequestId !== settings.priorityRequestId;
  const sameTrackOnAir = sameTrackRequest &&
    externalBroadcastState.priorityRequestId === settings.priorityRequestId &&
    externalBroadcastState.mode === "Admin track broadcast";
  if (sameTrackPending || sameTrackOnAir) {
    return res.json({
      ok: true,
      alreadyQueuedOrOnAir: true,
      message: item.name + (sameTrackOnAir
        ? " is already broadcasting. It will finish once; Auto DJ will resume automatically. It was not restarted."
        : " is already queued for broadcast. Please wait; it will take over the music and then Auto DJ will resume.")
    });
  }
  settings.autoDj = true;
  settings.priorityTrackId = track.id;
  settings.priorityRequestId = crypto.randomUUID();
  writeJson(SETTINGS_FILE, settings);
  res.json({ ok: true, message: item.name + " is being sent to air now. Current music will stop, the DW recording will play once, then Auto DJ will resume automatically." });
});
app.delete("/api/admin/dw-recordings/:id", requireAdmin, async (req, res) => {
  const rows = readDwRecordings();
  const item = rows.find(row => row.id === req.params.id);
  if (!item) return res.status(404).json({ error: "Recording not found." });
  await s3.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: item.storageKey }));
  writeJson(DW_RECORDINGS_FILE, { recordings: rows.filter(row => row.id !== item.id) });
  const tracks = readTracks();
  const kept = tracks.filter(track => track.dwRecordingId !== item.id);
  if (kept.length !== tracks.length) { saveTracks(kept); scheduleAutoDjRestart(); }
  res.json({ ok: true });
});
app.get("/api/admin/dw-traffic", requireAdmin, (req, res) => {
  const data = readJson(DW_TRAFFIC_FILE);
  const sessions = (data.sessions || []).slice(0, 30).map(({lastListenerCount, ...row}) => row);
  const total = sessions.reduce((sum, row) => ({
    sessions: sum.sessions + 1,
    peakListeners: Math.max(sum.peakListeners, Number(row.peakListeners || 0)),
    listenerMinutes: sum.listenerMinutes + Number(row.listenerMinutes || 0)
  }), {sessions: 0, peakListeners: 0, listenerMinutes: 0});
  const active = sessions.find(row => !row.endedAt) || null;
  res.json({
    active: externalBroadcastState.dwRelayOnAir || !!dwBroadcastProcess, currentListeners: active?.currentListeners ?? null,
    trackingAvailable: !!active?.trackingAvailable, peakListeners: active?.peakListeners || 0,
    listenerMinutes: Number(total.listenerMinutes.toFixed(1)),
    sessionCount: total.sessions, totalPeakListeners: total.peakListeners,
    sessions: sessions.slice(0, 10)
  });
});
app.get("/api/dw-schedule", requireAdmin, (req, res) => {
  const settings = readJson(SETTINGS_FILE);
  res.json({
    enabled: settings.dwKiswahiliScheduleEnabled !== false,
    streamUrl: settings.dwKiswahiliStreamUrl || "",
    streamConfigured: !!(settings.dwKiswahiliStreamUrl || process.env.DW_KISWAHILI_STREAM_URL),
    live: externalBroadcastState.dwRelayOnAir || !!dwBroadcastProcess,
    timezone: "Africa/Dar_es_Salaam",
    slots: DW_NEWS_SLOTS
  });
});
app.put("/api/dw-schedule", requireAdmin, (req, res) => {
  const current = readJson(SETTINGS_FILE);
  if (typeof req.body.enabled === "boolean") current.dwKiswahiliScheduleEnabled = req.body.enabled;
  if (typeof req.body.streamUrl === "string") {
    const value = req.body.streamUrl.trim();
    if (value && !/^https:\/\//i.test(value)) return res.status(400).json({ error: "Use the authorized HTTPS DW audio stream URL." });
    current.dwKiswahiliStreamUrl = value;
  }
  writeJson(SETTINGS_FILE, current);
  if (current.dwKiswahiliScheduleEnabled === false && dwBroadcastProcess) stopDwBroadcast("DW Kiswahili schedule disabled by admin.");
  checkDwSchedule();
  res.json({ ok: true, enabled: current.dwKiswahiliScheduleEnabled !== false,
    streamConfigured: !!(current.dwKiswahiliStreamUrl || process.env.DW_KISWAHILI_STREAM_URL) });
});
app.post("/api/autodj/restart", requireAdmin, (req, res) => { if (liveHostProcess) return res.status(409).json({ error: "Auto DJ cannot restart while another broadcast source is active." }); scheduleAutoDjRestart(); res.json({ ok: true, message: "Auto DJ restart requested." }); });
app.put("/api/settings", requireAdmin, async (req, res) => {
  const current = readJson(SETTINGS_FILE);
  const autoDjChanged = typeof req.body.autoDj === "boolean" && current.autoDj !== req.body.autoDj;
  if (typeof req.body.autoDj === "boolean") current.autoDj = req.body.autoDj;
  writeJson(SETTINGS_FILE, current);
  scheduleAutoDjRestart();

  // Apply Admin Auto DJ changes immediately to the independent engine instead
  // of waiting for its next 15-second configuration poll.
  if (autoDjChanged && process.env.BROADCAST_ENGINE_ENABLED === "true" &&
      process.env.BROADCAST_ENGINE_URL && process.env.BROADCAST_ENGINE_TOKEN) {
    const action = current.autoDj ? "release" : "hold";
    try {
      const response = await fetch(process.env.BROADCAST_ENGINE_URL.replace(/\/$/, "") + "/control/" + action, {
        method: "POST",
        headers: { authorization: "Bearer " + process.env.BROADCAST_ENGINE_TOKEN }
      });
      if (!response.ok && response.status !== 409) {
        console.error("Admin Auto DJ " + action + " request failed:", response.status);
        return res.status(502).json({ error: "The broadcast engine did not confirm the Auto DJ control change." });
      }
    } catch (error) {
      console.error("Admin Auto DJ control request failed:", error.message);
      return res.status(502).json({ error: "Could not reach the broadcast engine. Auto DJ setting was saved; check the engine connection." });
    }
  }
  res.json({ ok: true, ...current });
});
app.post("/api/news", requireAdmin, (req, res) => {
  const title = String(req.body.title || "").trim().slice(0, 120);
  const body = String(req.body.body || "").trim().slice(0, 3000);
  if (!title || !body) return res.status(400).json({ error: "Enter a headline and news text." });
  const items = readJson(NEWS_FILE);
  const imageUrl = typeof req.body.imageUrl === "string" && req.body.imageUrl.startsWith("/media/") ? req.body.imageUrl : "";
  const videoUrl = typeof req.body.videoUrl === "string" && req.body.videoUrl.startsWith("/media/") ? req.body.videoUrl : "";
  const item = { id: Date.now().toString(), title, body, imageUrl, videoUrl, createdAt: new Date().toISOString() };
  items.unshift(item); writeJson(NEWS_FILE, items.slice(0, 100)); res.json({ ok: true, item });
});
app.delete("/api/news/:id", requireAdmin, (req, res) => {
  writeJson(NEWS_FILE, readJson(NEWS_FILE).filter(x => x.id !== req.params.id)); res.json({ ok: true });
});
app.post("/api/shows", requireAdmin, (req, res) => {
  const title = String(req.body.title || "").trim().slice(0, 120);
  const time = String(req.body.time || "").trim().slice(0, 100);
  const description = String(req.body.description || "").trim().slice(0, 1000);
  if (!title) return res.status(400).json({ error: "Enter a programme name." });
  const items = readJson(SHOWS_FILE);
  const item = { id: Date.now().toString(), title, time, description };
  items.push(item); writeJson(SHOWS_FILE, items); res.json({ ok: true, item });
});
app.delete("/api/shows/:id", requireAdmin, (req, res) => {
  writeJson(SHOWS_FILE, readJson(SHOWS_FILE).filter(x => x.id !== req.params.id)); res.json({ ok: true });
});


const REQUESTS_FILE = path.join(__dirname, "storage", "song-requests.json");
const POLLS_FILE = path.join(__dirname, "storage", "polls.json");
const ANNOUNCEMENTS_FILE = path.join(__dirname, "storage", "announcements.json");
for (const [file, initial] of [[REQUESTS_FILE, "[]"], [POLLS_FILE, "[]"], [ANNOUNCEMENTS_FILE, "[]"]]) {
  if (!fs.existsSync(file)) fs.writeFileSync(file, initial);
}
app.post("/api/requests", (req, res) => {
  const name = String(req.body.name || "Listener").trim().slice(0, 60);
  const song = String(req.body.song || "").trim().slice(0, 120);
  const artist = String(req.body.artist || "").trim().slice(0, 120);
  const message = String(req.body.message || "").trim().slice(0, 300);
  if (!song) return res.status(400).json({ error: "Enter a song request." });
  const items = readJson(REQUESTS_FILE);
  const item = { id: crypto.randomUUID(), name, song, artist, message, status: "pending", createdAt: new Date().toISOString() };
  items.unshift(item); writeJson(REQUESTS_FILE, items.slice(0, 300));
  res.json({ ok: true, message: "Your request was sent to the HI5TZ Radio team." });
});
app.get("/api/requests", requireAdmin, (req, res) => res.json(readJson(REQUESTS_FILE)));
app.put("/api/requests/:id", requireAdmin, (req, res) => {
  const items = readJson(REQUESTS_FILE);
  const item = items.find(x => x.id === req.params.id);
  if (!item) return res.status(404).json({ error: "Request not found." });
  if (!["pending", "approved", "played", "rejected"].includes(req.body.status)) return res.status(400).json({ error: "Invalid request status." });
  item.status = req.body.status; writeJson(REQUESTS_FILE, items); res.json({ ok: true, item });
});
app.delete("/api/requests/:id", requireAdmin, (req, res) => {
  writeJson(REQUESTS_FILE, readJson(REQUESTS_FILE).filter(x => x.id !== req.params.id)); res.json({ ok: true });
});
app.get("/api/polls", (req, res) => res.json(readJson(POLLS_FILE).filter(p => p.active).map(p => ({ id:p.id, question:p.question, options:p.options, votes:p.votes || {} }))));
app.get("/api/polls/manage", requireAdmin, (req, res) => res.json(readJson(POLLS_FILE)));
app.post("/api/polls", requireAdmin, (req, res) => {
  const question = String(req.body.question || "").trim().slice(0, 180);
  const options = Array.isArray(req.body.options) ? req.body.options.map(x => String(x).trim().slice(0, 80)).filter(Boolean).slice(0, 5) : [];
  if (!question || options.length < 2) return res.status(400).json({ error: "Enter a question and at least two choices." });
  const items = readJson(POLLS_FILE);
  const poll = { id: crypto.randomUUID(), question, options, votes: {}, active: true, createdAt: new Date().toISOString() };
  items.unshift(poll); writeJson(POLLS_FILE, items.slice(0, 50)); res.json({ ok: true, poll });
});
app.post("/api/polls/:id/vote", (req, res) => {
  const items = readJson(POLLS_FILE), poll = items.find(p => p.id === req.params.id && p.active);
  if (!poll) return res.status(404).json({ error: "This poll is no longer active." });
  const option = String(req.body.option || "");
  if (!poll.options.includes(option)) return res.status(400).json({ error: "Choose one of the listed options." });
  req.session.pollVotes = req.session.pollVotes || {};
  if (req.session.pollVotes[poll.id]) return res.status(409).json({ error: "You have already voted in this poll on this browser." });
  poll.votes = poll.votes || {}; poll.votes[option] = (poll.votes[option] || 0) + 1;
  req.session.pollVotes[poll.id] = true; writeJson(POLLS_FILE, items); res.json({ ok: true });
});
app.put("/api/polls/:id", requireAdmin, (req, res) => {
  const items = readJson(POLLS_FILE), poll = items.find(p => p.id === req.params.id);
  if (!poll) return res.status(404).json({ error: "Poll not found." });
  poll.active = !!req.body.active; writeJson(POLLS_FILE, items); res.json({ ok: true });
});
app.delete("/api/polls/:id", requireAdmin, (req, res) => {
  writeJson(POLLS_FILE, readJson(POLLS_FILE).filter(p => p.id !== req.params.id)); res.json({ ok: true });
});
app.get("/api/announcements", (req, res) => res.json(readJson(ANNOUNCEMENTS_FILE).slice(0, 5)));
app.post("/api/announcements", requireAdmin, (req, res) => {
  const text = String(req.body.text || "").trim().slice(0, 300);
  if (!text) return res.status(400).json({ error: "Enter an announcement." });
  const items = readJson(ANNOUNCEMENTS_FILE);
  const item = { id: crypto.randomUUID(), text, createdAt: new Date().toISOString() };
  items.unshift(item); writeJson(ANNOUNCEMENTS_FILE, items.slice(0, 20)); res.json({ ok: true, item });
});
app.delete("/api/announcements/:id", requireAdmin, (req, res) => {
  writeJson(ANNOUNCEMENTS_FILE, readJson(ANNOUNCEMENTS_FILE).filter(x => x.id !== req.params.id)); res.json({ ok: true });
});


// Admin operations: staff roster, house-promotion planner, station profile and audit trail.
const STAFF_FILE = path.join(__dirname, "storage", "staff-roster.json");
const PROMOS_FILE = path.join(__dirname, "storage", "promotions.json");
const PROFILE_FILE = path.join(__dirname, "storage", "station-profile.json");
const AUDIT_FILE = path.join(__dirname, "storage", "admin-audit.json");
for (const [file, initial] of [
  [STAFF_FILE, "[]"], [PROMOS_FILE, "[]"],
  [PROFILE_FILE, JSON.stringify({ stationName: "HI5TZ Radio", location: "Dar es Salaam, Tanzania", timezone: "Africa/Dar_es_Salaam" })],
  [AUDIT_FILE, "[]"]
]) if (!fs.existsSync(file)) fs.writeFileSync(file, initial);
app.get("/api/admin/profile", requireAdmin, (req,res) => res.json(readJson(PROFILE_FILE)));
app.put("/api/admin/profile", requireAdmin, (req,res) => {
  const current = readJson(PROFILE_FILE);
  for (const key of ["stationName","location","contactEmail","whatsapp","tagline"]) {
    if (typeof req.body[key] === "string") current[key] = req.body[key].trim().slice(0, key === "tagline" ? 180 : 120);
  }
  if (!current.stationName) return res.status(400).json({error:"Station name is required."});
  writeJson(PROFILE_FILE,current); res.json({ok:true,profile:current});
});
app.get("/api/admin/staff", requireAdmin, (req,res) => res.json(readJson(STAFF_FILE)));
app.post("/api/admin/staff", requireAdmin, (req,res) => {
  const name=String(req.body.name||"").trim().slice(0,80);
  const role=String(req.body.role||"Presenter");
  const contact=String(req.body.contact||"").trim().slice(0,120);
  if(!name || !["Presenter","Producer","News editor","Music coordinator","Community moderator"].includes(role))
    return res.status(400).json({error:"Enter a name and choose a valid staff role."});
  const rows=readJson(STAFF_FILE); const item={id:crypto.randomUUID(),name,role,contact,createdAt:new Date().toISOString()};
  rows.unshift(item); writeJson(STAFF_FILE,rows.slice(0,100)); res.json({ok:true,item});
});
app.delete("/api/admin/staff/:id", requireAdmin, (req,res) => {
  writeJson(STAFF_FILE,readJson(STAFF_FILE).filter(x=>x.id!==req.params.id)); res.json({ok:true});
});
app.get("/api/admin/promotions", requireAdmin, (req,res) => res.json(readJson(PROMOS_FILE)));
app.post("/api/admin/promotions", requireAdmin, (req,res) => {
  const title=String(req.body.title||"").trim().slice(0,120);
  const sponsor=String(req.body.sponsor||"").trim().slice(0,100);
  const details=String(req.body.details||"").trim().slice(0,500);
  const start=String(req.body.start||"").slice(0,10), end=String(req.body.end||"").slice(0,10);
  if(!title || !sponsor) return res.status(400).json({error:"Campaign title and sponsor are required."});
  if(start && end && end<start) return res.status(400).json({error:"End date must be on or after the start date."});
  const rows=readJson(PROMOS_FILE); const item={id:crypto.randomUUID(),title,sponsor,details,start,end,status:"Planned",createdAt:new Date().toISOString()};
  rows.unshift(item); writeJson(PROMOS_FILE,rows.slice(0,100)); res.json({ok:true,item});
});
app.put("/api/admin/promotions/:id", requireAdmin, (req,res) => {
  const rows=readJson(PROMOS_FILE), item=rows.find(x=>x.id===req.params.id);
  if(!item) return res.status(404).json({error:"Campaign not found."});
  if(!["Planned","Active","Paused","Completed"].includes(req.body.status)) return res.status(400).json({error:"Invalid campaign status."});
  item.status=req.body.status; writeJson(PROMOS_FILE,rows); res.json({ok:true,item});
});
app.delete("/api/admin/promotions/:id", requireAdmin, (req,res) => {
  writeJson(PROMOS_FILE,readJson(PROMOS_FILE).filter(x=>x.id!==req.params.id)); res.json({ok:true});
});
app.get("/api/admin/audit", requireAdmin, (req,res) => res.json(readJson(AUDIT_FILE).slice(0,100)));

// Public station information: expose only fields the station intentionally publishes.
app.get("/api/public/station", (req,res) => {
  const profile = readJson(PROFILE_FILE);
  const staff = readJson(STAFF_FILE).map(({name,role}) => ({name,role}));
  res.set("Cache-Control","public, max-age=60");
  res.json({
    stationName: profile.stationName || "HI5TZ Radio",
    location: profile.location || "",
    tagline: profile.tagline || "",
    contactEmail: profile.contactEmail || "",
    whatsapp: profile.whatsapp || "",
    staff
  });
});

// Admin-only JSON backup of station records. Uploaded media/audio files are not included.
app.get("/api/admin/backup", requireAdmin, (req,res) => {
  const backup = {
    product: "HI5TZ Radio",
    backupType: "station-data-only",
    createdAt: new Date().toISOString(),
    tracks: readTracks(),
    news: readJson(NEWS_FILE),
    shows: readJson(SHOWS_FILE),
    settings: readJson(SETTINGS_FILE),
    audience: readJson(ANALYTICS_FILE),
    requests: readJson(REQUESTS_FILE),
    polls: readJson(POLLS_FILE),
    announcements: readJson(ANNOUNCEMENTS_FILE),
    profile: readJson(PROFILE_FILE),
    staff: readJson(STAFF_FILE),
    promotions: readJson(PROMOS_FILE),
    audit: readJson(AUDIT_FILE)
  };
  res.set("Content-Type","application/json");
  res.set("Content-Disposition",'attachment; filename="hi5tz-radio-backup-'+new Date().toISOString().slice(0,10)+'.json"');
  res.send(JSON.stringify(backup,null,2));
});



// Station operations centre: calendar, audience exports, media inventory and security events.
const CALENDAR_FILE = path.join(__dirname, "storage", "content-calendar.json");
const SECURITY_FILE = path.join(__dirname, "storage", "security-events.json");
for (const [file, initial] of [[CALENDAR_FILE, "[]"], [SECURITY_FILE, "[]"]]) {
  if (!fs.existsSync(file)) fs.writeFileSync(file, initial);
}
const recordSecurityEvent = (event) => {
  try {
    const rows = readJson(SECURITY_FILE);
    rows.unshift({ id: crypto.randomUUID(), at: new Date().toISOString(), ...event });
    writeJson(SECURITY_FILE, rows.slice(0, 200));
  } catch (error) { console.error("Security event log:", error.message); }
};
app.get("/api/admin/operations/overview", requireAdmin, async (req,res) => {
  const mode = liveHostProcess ? "Live presenter" : (externalBroadcastState.mode || (dwBroadcastProcess ? "Scheduled DW relay" : autoDjProcess ? "Auto DJ" : "Standby"));
  let streamConnected = false, listenerCount = null, currentTrack = null;
  let streamStatus = "UNAVAILABLE";
  let streamHealthNote = "The Icecast status endpoint could not be reached.";
  try {
    const statusUrl = "http://" + ICECAST_HOST + ":" + ICECAST_PORT + "/status-json.xsl";
    const response = await fetch(statusUrl, { signal: AbortSignal.timeout(5000), headers: { "cache-control": "no-cache" } });
    if (!response.ok) throw new Error("Icecast status returned HTTP " + response.status);
    const payload = await response.json();
    const rawSources = payload?.icestats?.source;
    const sources = Array.isArray(rawSources) ? rawSources : (rawSources ? [rawSources] : []);
    const source = sources.find(item => String(item.listenurl || item.mount || "").includes(ICECAST_MOUNT)) || (sources.length === 1 ? sources[0] : null);
    if (source) {
      streamConnected = true;
      listenerCount = Number.isFinite(Number(source.listeners)) ? Number(source.listeners) : null;
      currentTrack = String(source.title || "").trim() || null;
      streamStatus = "SOURCE CONNECTED";
      streamHealthNote = "Icecast confirms an active source on the station stream.";
    } else {
      streamStatus = "NO SOURCE";
      streamHealthNote = "Icecast is reachable, but no source is connected to the station stream.";
    }
  } catch (error) {
    streamHealthNote = "Could not verify the Icecast source: " + String(error.message || "status unavailable").slice(0, 180);
  }
  res.set("Cache-Control", "no-store").json({
    mode, autoDjEnabled: !!readJson(SETTINGS_FILE).autoDj,
    autoDjRunning: externalBroadcastState.autoDjRunning || !!autoDjProcess, livePresenterOnAir: !!liveHostProcess,
    dwRelayOnAir: externalBroadcastState.dwRelayOnAir || !!dwBroadcastProcess, serverUptimeSeconds: Math.floor(process.uptime()),
    streamUrl: process.env.LIVE_STREAM_URL || "https://hi5tz-radio-icecast-stream-production.up.railway.app/stream",
    streamConnected, streamStatus, streamHealthNote, listenerCount,
    listenerCountNote: listenerCount === null ? "Icecast did not provide a listener count." : "Live connections reported by Icecast.",
    currentTrack,
    currentTrackNote: currentTrack ? "Track metadata reported by Icecast." : "The current stream source is not publishing song metadata.",
    nextTrack: null,
    nextTrackNote: "The broadcast engine does not currently publish its upcoming track title."
  });
});
app.get("/api/admin/calendar", requireAdmin, (req,res) => res.json(readJson(CALENDAR_FILE)));
app.post("/api/admin/calendar", requireAdmin, (req,res) => {
  const title=String(req.body.title||"").trim().slice(0,120);
  const kind=String(req.body.kind||"Programme");
  const start=String(req.body.start||"").trim().slice(0,32);
  const notes=String(req.body.notes||"").trim().slice(0,500);
  if(!title || !start || !Number.isFinite(Date.parse(start))) return res.status(400).json({error:"Enter a title and valid date/time."});
  if(!["Programme","Interview","News","Announcement","Outside broadcast"].includes(kind)) return res.status(400).json({error:"Choose a valid calendar category."});
  const rows=readJson(CALENDAR_FILE), item={id:crypto.randomUUID(),title,kind,start,notes,createdAt:new Date().toISOString()};
  rows.push(item); rows.sort((a,b)=>Date.parse(a.start)-Date.parse(b.start));
  writeJson(CALENDAR_FILE,rows.slice(-300)); res.json({ok:true,item});
});
app.delete("/api/admin/calendar/:id", requireAdmin, (req,res) => {
  writeJson(CALENDAR_FILE,readJson(CALENDAR_FILE).filter(x=>x.id!==req.params.id)); res.json({ok:true});
});
app.get("/api/admin/audience/report", requireAdmin, (req,res) => {
  const stats=readJson(ANALYTICS_FILE);
  const days=Object.entries(stats.days||{}).sort((a,b)=>a[0].localeCompare(b[0])).map(([date,row])=>({
    date,visits:Number(row.visits||0),countries:Object.keys(row.countries||{}).length
  }));
  res.json({days,totals:days.reduce((a,d)=>({visits:a.visits+d.visits,days:a.days+1}),{visits:0,days:0})});
});
app.get("/api/admin/audience.csv", requireAdmin, (req,res) => {
  const stats=readJson(ANALYTICS_FILE);
  const rows=["date,visits,country_code,country_visits,source,source_visits"];
  for(const [date,day] of Object.entries(stats.days||{})){
    const countries=Object.entries(day.countries||{});
    const sources=Object.entries(day.sources||{});
    const count=Math.max(1,countries.length,sources.length);
    for(let i=0;i<count;i++){
      const c=countries[i]||["",""], s=sources[i]||["",""];
      rows.push([date,day.visits||0,c[0],c[1],s[0],s[1]].map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(","));
    }
  }
  res.type("text/csv").set("Content-Disposition",'attachment; filename="hi5tz-audience-report.csv"').send(rows.join("\n"));
});
app.get("/api/admin/media", requireAdmin, (req,res) => {
  const audio=readTracks().map(t=>({id:t.id,name:t.name,filename:t.filename,size:t.size,type:"audio",url:t.url,onAir:t.onAir!==false}));
  const media=fs.readdirSync(MEDIA_DIR,{withFileTypes:true}).filter(x=>x.isFile()).map(file=>{
    const full=path.join(MEDIA_DIR,file.name), stat=fs.statSync(full);
    const url="/media/"+encodeURIComponent(file.name);
    const referenced=readJson(NEWS_FILE).some(n=>n.imageUrl===url||n.videoUrl===url);
    return {id:file.name,name:file.name,filename:file.name,size:stat.size,type:"media",url,referenced};
  });
  res.json({audio,media,totalBytes:audio.reduce((n,x)=>n+x.size,0)+media.reduce((n,x)=>n+x.size,0)});
});
app.delete("/api/admin/media/:filename", requireAdmin, (req,res) => {
  const filename=path.basename(req.params.filename);
  const full=path.join(MEDIA_DIR,filename);
  if(!fs.existsSync(full)) return res.status(404).json({error:"Media file not found."});
  const url="/media/"+encodeURIComponent(filename);
  if(readJson(NEWS_FILE).some(n=>n.imageUrl===url||n.videoUrl===url)) return res.status(409).json({error:"This file is attached to a published story. Remove the story first."});
  fs.unlinkSync(full); res.json({ok:true});
});
app.get("/api/admin/security", requireAdmin, (req,res) => res.json({
  events:readJson(SECURITY_FILE).slice(0,100),
  controls:{singleAdminAccount:true,staffRoleLogins:false,sessionRevocation:false},
  note:"This installation currently uses one administrator credential. Staff directory roles are not separate login permissions."
}));

const server = http.createServer(app);
const liveWss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
server.on("upgrade", (req, socket, head) => {
  let parsed;
  try { parsed = new URL(req.url, "http://localhost"); } catch { socket.destroy(); return; }
  if (parsed.pathname !== "/api/live") { socket.destroy(); return; }
  const token = parsed.searchParams.get("token");
  const expires = token && liveTokens.get(token);
  if (!expires || expires < Date.now() || liveHostProcess) { socket.destroy(); return; }
  liveTokens.delete(token);
  liveWss.handleUpgrade(req, socket, head, ws => liveWss.emit("connection", ws, req));
});
liveWss.on("connection", async ws => {
  liveHostSocket = ws;
  let child = null;
  let closed = false;
  let pendingAudio = [];
  let pendingAudioBytes = 0;
  let audioReadySent = false;
  const confirmAudioPipeline = () => {
    if (audioReadySent || ws.readyState !== 1) return;
    audioReadySent = true;
    ws.send(JSON.stringify({ type: "audio-ready" }));
  };
  let engineHeartbeat = null;
  let engineReleased = false;
  let finalizeTimer = null;
  const releaseEngine = () => {
    if (engineHeartbeat) clearInterval(engineHeartbeat);
    engineHeartbeat = null;
    if (!engineReleased) {
      engineReleased = true;
      releaseBroadcastEngine();
    }
  };

  // Register the audio handler before awaiting the broadcast-engine handover.
  // MediaRecorder's first WebM chunk contains the stream header; dropping it
  // makes FFmpeg reject all later microphone chunks as an invalid WebM stream.
  ws.on("message", data => {
    if (!child) {
      pendingAudioBytes += data.length;
      if (pendingAudioBytes > 4 * 1024 * 1024) {
        ws.close(1009, "Microphone startup buffer exceeded its safe limit.");
        return;
      }
      pendingAudio.push(data);
      return;
    }
    if (liveHostProcess === child && child.stdin.writable) {
      if (!child.stdin.write(data)) ws.pause();
    }
  });

  ws.on("close", () => {
    closed = true;
    if (liveHostSocket === ws) liveHostSocket = null;
    if (!child || child.exitCode !== null) return;
    // Keep the broadcast engine held until FFmpeg has fully closed its Icecast source.
    if (child.stdin.writable) child.stdin.end();
    finalizeTimer = setTimeout(() => {
      if (child.exitCode === null) child.kill("SIGTERM");
    }, 4000);
  });

  ws.on("error", () => {
    closed = true;
    if (liveHostSocket === ws) liveHostSocket = null;
    if (child && child.exitCode === null) {
      if (child.stdin.writable) child.stdin.end();
      finalizeTimer = setTimeout(() => {
        if (child.exitCode === null) child.kill("SIGTERM");
      }, 4000);
    }
  });

  const password = process.env.ICECAST_SOURCE_PASSWORD;
  if (!password) { ws.close(1011, "Live source not configured"); return; }
  try {
    await holdBroadcastEngine();
  } catch (e) {
    if (liveHostSocket === ws) liveHostSocket = null;
    ws.close(1011, e.message);
    return;
  }
  if (closed || ws.readyState !== 1) {
    if (liveHostSocket === ws) liveHostSocket = null;
    releaseEngine();
    return;
  }

  stopAutoDj();
  const target = "icecast://source:" + encodeURIComponent(password) + "@" + ICECAST_HOST + ":" + ICECAST_PORT + ICECAST_MOUNT;
  child = spawn(ffmpegPath, [
    "-hide_banner", "-loglevel", "info", "-f", "webm", "-i", "pipe:0",
    "-vn", "-af", "highpass=f=35,lowpass=f=16000,afftdn=nf=-35:tn=1,loudnorm=I=-18:TP=-2:LRA=11", "-c:a", "libmp3lame", "-b:a", "128k", "-content_type", "audio/mpeg", "-f", "mp3", target
  ], { stdio: ["pipe", "ignore", "pipe"] });
  liveHostProcess = child;
  engineHeartbeat = process.env.BROADCAST_ENGINE_ENABLED === "true" ? setInterval(() => holdBroadcastEngine().catch(() => {}), 20000) : null;

  child.stderr.on("data", chunk => {
    const output = String(chunk);
    // Do not print FFmpeg's Icecast URL: it contains the private source password.
    if (!audioReadySent && /Output #0,\s*mp3/i.test(output)) confirmAudioPipeline();
    if (/Broken pipe/i.test(output)) console.error("Live host output disconnected from Icecast (broken pipe).");
    if (/Invalid data|Error while decoding|Conversion failed/i.test(output)) console.error("Live host encoder reported an audio-input or conversion error.");
  });
  child.stdin.on("error", err => {
    console.error("Live microphone input pipe:", err.code || "stream error");
    if (err.code !== "EPIPE" && ws.readyState === 1) ws.close(1011, "Microphone audio pipeline failed.");
  });
  child.on("error", err => {
    console.error("Live host process error:", err.code || "spawn error");
    if (liveHostSocket === ws) liveHostSocket = null;
    if (ws.readyState === 1) ws.close(1011, "Broadcast process failed");
  });
  child.on("close", () => {
    if (finalizeTimer) clearTimeout(finalizeTimer);
    if (liveHostProcess === child) liveHostProcess = null;
    if (liveHostSocket === ws) liveHostSocket = null;
    // Release Auto DJ only after the microphone encoder and Icecast connection are closed.
    releaseEngine();
    if (ws.readyState === 1) ws.close(1011, "Broadcast ended");
    if (readJson(SETTINGS_FILE).autoDj && process.env.BROADCAST_ENGINE_ENABLED !== "true") {
      setTimeout(startAutoDj, 1500);
    }
  });
  child.stdin.on("drain", () => { if (ws.readyState === 1) ws.resume(); });

  // Flush the initial WebM header and any early audio in arrival order.
  for (const chunk of pendingAudio) {
    if (!child.stdin.writable) break;
    if (!child.stdin.write(chunk)) ws.pause();
  }
  pendingAudio = [];
  pendingAudioBytes = 0;
});
// Private control plane for the independent broadcaster.
app.get("/internal/broadcast/config", async (req,res) => {
  if (!process.env.BROADCAST_ENGINE_TOKEN || req.get("authorization") !== "Bearer " + process.env.BROADCAST_ENGINE_TOKEN) return res.status(401).json({error:"Unauthorized"});
  try {
    const settings=readJson(SETTINGS_FILE), base=(process.env.PUBLIC_SITE_URL || "https://hi5tz-radio-website-production.up.railway.app").replace(/\/$/,"");
    const allTracks=readTracks(),byId=new Map(allTracks.map(t=>[t.id,t]));
    const activePlaylist=readPlaylists().find(p=>p.id===(settings.activePlaylistId||""))||null;
    let sourceTracks=allTracks.filter(t=>t.onAir!==false);
    if(activePlaylist){sourceTracks=activePlaylist.trackIds.map(id=>byId.get(id)).filter(t=>t&&t.onAir!==false);}
    if(settings.repeatMode==="repeat-one"&&sourceTracks.length>1)sourceTracks=sourceTracks.slice(0,1);
    const tracks=sourceTracks.map(t=>({id:t.id,name:t.name,url:base+"/music/"+encodeURIComponent(t.id)}));
    const upNextQueue=(Array.isArray(settings.upNextQueue)?settings.upNextQueue:[]).map(id=>byId.get(id)).filter(Boolean).map(t=>({id:t.id,name:t.name,url:base+"/music/"+encodeURIComponent(t.id)}));
    res.set("Cache-Control","no-store").json({autoDj:!!settings.autoDj,repeatMode:settings.repeatMode||"normal",activePlaylistId:settings.activePlaylistId||"",priorityTrackId:settings.priorityTrackId||"",priorityRequestId:settings.priorityRequestId||"",priorityRequestAt:settings.priorityRequestAt||null,handledPriorityRequestId:externalBroadcastState.priorityRequestId||settings.handledPriorityRequestId||(!settings.priorityRequestAt?settings.priorityRequestId:""),upNextQueue,dwEnabled:settings.dwKiswahiliScheduleEnabled!==false,dwStreamUrl:settings.dwKiswahiliStreamUrl||process.env.DW_KISWAHILI_STREAM_URL||"",manualBroadcast:settings.manualBroadcast||null,slots:DW_NEWS_SLOTS,tracks});
  } catch(e) { res.status(503).json({error:"Broadcast configuration unavailable"}); }
});
app.post("/internal/broadcast/queue/complete", (req,res) => {
  if (!process.env.BROADCAST_ENGINE_TOKEN || req.get("authorization") !== "Bearer " + process.env.BROADCAST_ENGINE_TOKEN) return res.status(401).json({error:"Unauthorized"});
  const trackId=String(req.body?.trackId||""),settings=readJson(SETTINGS_FILE),queue=Array.isArray(settings.upNextQueue)?settings.upNextQueue:[];
  const next=trackId?queue.filter(id=>id!==trackId):queue;
  const removed=next.length!==queue.length;
  if(removed){settings.upNextQueue=next;writeJson(SETTINGS_FILE,settings);}
  res.json({ok:true,removed});
});
app.post("/internal/broadcast/music-recordings", (req,res) => {
  if (!process.env.BROADCAST_ENGINE_TOKEN || req.get("authorization") !== "Bearer " + process.env.BROADCAST_ENGINE_TOKEN) return res.status(401).json({error:"Unauthorized"});
  const item=req.body||{};
  if (!/^[a-f0-9-]{20,40}$/i.test(String(item.id||"")) || !String(item.storageKey||"").startsWith("music-recordings/") || !Number.isFinite(Number(item.size)) || Number(item.size)<4096) return res.status(400).json({error:"Invalid music recording metadata"});
  const rows=readMusicRecordings();
  if (!rows.some(x=>x.id===item.id)) { rows.unshift({id:item.id,name:String(item.name||"HI5TZ Music").slice(0,140),storageKey:item.storageKey,size:Number(item.size),recordedAt:new Date().toISOString(),status:"ready"}); writeJson(MUSIC_RECORDINGS_FILE,{recordings:rows.slice(0,1000)}); }
  res.json({ok:true});
});
app.post("/internal/broadcast/music-recording-finished", (req,res) => {
  if (!process.env.BROADCAST_ENGINE_TOKEN || req.get("authorization") !== "Bearer " + process.env.BROADCAST_ENGINE_TOKEN) return res.status(401).json({error:"Unauthorized"});
  const requestId=String(req.body?.requestId||"");
  const settings=readJson(SETTINGS_FILE), tracks=readTracks();
  const track=tracks.find(t=>t.musicRecordingId && t.id===settings.priorityTrackId);
  if(track && settings.priorityRequestId===requestId){
    saveTracks(tracks.filter(t=>t.id!==track.id));
    settings.priorityTrackId=""; settings.priorityRequestId="";
    writeJson(SETTINGS_FILE,settings);
  }
  res.json({ok:true});
});
app.post("/internal/broadcast/recordings", (req,res) => {
  if (!process.env.BROADCAST_ENGINE_TOKEN || req.get("authorization") !== "Bearer " + process.env.BROADCAST_ENGINE_TOKEN) return res.status(401).json({error:"Unauthorized"});
  const item=req.body||{};
  if (!/^[a-f0-9-]{20,40}$/i.test(String(item.id||"")) || !String(item.storageKey||"").startsWith("dw-recordings/") || !Number.isFinite(Number(item.size)) || Number(item.size)<4096) return res.status(400).json({error:"Invalid recording metadata"});
  const rows=readDwRecordings();
  if (!rows.some(x=>x.id===item.id)) { rows.unshift({id:item.id,name:String(item.name||"DW Kiswahili").slice(0,140),slot:String(item.slot||"").slice(0,80),slotKey:String(item.slotKey||"").slice(0,80),storageKey:item.storageKey,size:Number(item.size),recordedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+12*60*60*1000).toISOString(),status:"ready"}); writeJson(DW_RECORDINGS_FILE,{recordings:rows.slice(0,100)}); }
  res.json({ok:true});
});
app.post("/internal/broadcast/radio-jambo-ended", (req,res) => {
  if (!process.env.BROADCAST_ENGINE_TOKEN || req.get("authorization") !== "Bearer " + process.env.BROADCAST_ENGINE_TOKEN) return res.status(401).json({error:"Unauthorized"});
  const settings=readJson(SETTINGS_FILE);
  settings.autoDj=true;
  settings.manualBroadcast=null;
  settings.priorityTrackId="";
  settings.priorityRequestId="";
  writeJson(SETTINGS_FILE,settings);
  res.json({ok:true,autoDj:true,message:"Radio Jambo schedule ended; Auto DJ enabled automatically."});
});
app.post("/internal/broadcast/status", (req,res) => {
  if (!process.env.BROADCAST_ENGINE_TOKEN || req.get("authorization") !== "Bearer " + process.env.BROADCAST_ENGINE_TOKEN) return res.status(401).json({error:"Unauthorized"});
  const b=req.body||{};
  const previousMode=externalBroadcastState.mode||"Standby";
  const allowedMode=["Auto DJ","Admin track broadcast","Scheduled DW relay","Scheduled Radio Jambo relay","Standby","Paused for live presenter"];
  const nextMode=allowedMode.includes(b.mode)?b.mode:(String(b.mode||"").startsWith("Manual show: ")?String(b.mode).slice(0,120):"Standby");
  if(nextMode==="Scheduled Radio Jambo relay"&&previousMode!=="Scheduled Radio Jambo relay"){
    const history=readJson(RADIO_JAMBO_HISTORY_FILE);
    history.sessions.unshift({id:crypto.randomUUID(),show:"Radio Jambo",startedAt:new Date().toISOString(),endedAt:null,durationSeconds:null,endReason:null});
    history.sessions=history.sessions.slice(0,100);writeJson(RADIO_JAMBO_HISTORY_FILE,history);
  }else if(previousMode==="Scheduled Radio Jambo relay"&&nextMode!=="Scheduled Radio Jambo relay"){
    const history=readJson(RADIO_JAMBO_HISTORY_FILE),session=history.sessions.find(x=>!x.endedAt);
    if(session){session.endedAt=new Date().toISOString();session.durationSeconds=Math.max(0,Math.round((Date.parse(session.endedAt)-Date.parse(session.startedAt))/1000));session.endReason=String(b.endReason||"Broadcast ended").slice(0,120);writeJson(RADIO_JAMBO_HISTORY_FILE,history);}
  }
  externalBroadcastState={mode:nextMode,autoDjRunning:!!b.autoDjRunning,dwRelayOnAir:!!b.dwRelayOnAir,recordingActive:!!b.recordingActive,musicRecordingActive:!!b.musicRecordingActive,priorityRequestId:String(b.priorityRequestId||"")};
  if (nextMode === "Admin track broadcast" && b.priorityRequestId) {
    const settings = readJson(SETTINGS_FILE);
    settings.handledPriorityRequestId = String(b.priorityRequestId);
    writeJson(SETTINGS_FILE, settings);
  }
  res.json({ok:true});
});
async function holdBroadcastEngine() {
  if(process.env.BROADCAST_ENGINE_ENABLED!=="true") return;
  const base=process.env.BROADCAST_ENGINE_URL,token=process.env.BROADCAST_ENGINE_TOKEN;
  if(!base||!token) throw new Error("Independent broadcast engine is not connected.");
  const r=await fetch(base.replace(/\/$/,"")+"/control/hold",{method:"POST",headers:{authorization:"Bearer "+token}});
  if(!r.ok) throw new Error("Could not safely pause Auto DJ for live microphone use.");
}
async function releaseBroadcastEngine() {
  if(process.env.BROADCAST_ENGINE_ENABLED!=="true"||!process.env.BROADCAST_ENGINE_URL||!process.env.BROADCAST_ENGINE_TOKEN)return;
  try{await fetch(process.env.BROADCAST_ENGINE_URL.replace(/\/$/,"")+"/control/release",{method:"POST",headers:{authorization:"Bearer "+process.env.BROADCAST_ENGINE_TOKEN}});}catch(e){console.error("Engine release:",e.message);}
}
server.listen(PORT, () => {
  console.log("HI5TZ Radio running at http://localhost:" + PORT);
  if(process.env.BROADCAST_ENGINE_ENABLED!=="true"){startAutoDj();checkDwSchedule();setInterval(checkDwSchedule,15000);}
  else console.log("Independent broadcast engine mode enabled.");
});