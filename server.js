const express = require("express");
const session = require("express-session");
const multer = require("multer");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_USER = process.env.ADMIN_USER || "admin";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "change-this-password";
const MAX_LIBRARY_BYTES = 3 * 1024 * 1024 * 1024;
const MUSIC_DIR = path.join(__dirname, "storage", "music");
const DB_FILE = path.join(__dirname, "storage", "tracks.json");
fs.mkdirSync(MUSIC_DIR, { recursive: true });
if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, "[]");

app.use(express.json());
app.use(session({
  secret: process.env.SESSION_SECRET || "change-this-session-secret",
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" }
}));
app.use(express.static(path.join(__dirname, "public")));

const readTracks = () => JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
const saveTracks = tracks => fs.writeFileSync(DB_FILE, JSON.stringify(tracks, null, 2));
const usedBytes = () => readTracks().reduce((n, t) => n + t.size, 0);
const requireAdmin = (req, res, next) =>
  req.session.admin ? next() : res.status(401).json({ error: "Admin login required" });

const storage = multer.diskStorage({
  destination: MUSIC_DIR,
  filename: (req, file, cb) => {
    const safe = path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, "_");
    cb(null, Date.now() + "-" + safe);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: MAX_LIBRARY_BYTES },
  fileFilter: (req, file, cb) => {
    const ok = /^audio\\//.test(file.mimetype) || /\\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(file.originalname);
    cb(ok ? null : new Error("Please upload an audio file"), ok);
  }
});

app.post("/api/login", (req, res) => {
  if (req.body.username === ADMIN_USER && req.body.password === ADMIN_PASSWORD) {
    req.session.admin = true;
    return res.json({ ok: true });
  }
  res.status(401).json({ error: "Incorrect username or password" });
});
app.post("/api/logout", (req, res) => req.session.destroy(() => res.json({ ok: true })));
app.get("/api/status", (req, res) => res.json({
  admin: !!req.session.admin, usedBytes: usedBytes(),
  maxBytes: MAX_LIBRARY_BYTES, liveStreamUrl: process.env.LIVE_STREAM_URL || ""
}));
app.get("/api/tracks", (req, res) => res.json(readTracks().map(({ id, name, size, url }) => ({ id, name, size, url }))));
app.post("/api/upload", requireAdmin, (req, res) => {
  if (usedBytes() >= MAX_LIBRARY_BYTES) return res.status(413).json({ error: "The 3GB music library limit has been reached." });
  upload.single("audio")(req, res, err => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: "Choose an audio file." });
    if (usedBytes() + req.file.size > MAX_LIBRARY_BYTES) {
      fs.unlinkSync(req.file.path);
      return res.status(413).json({ error: "This upload would exceed the 3GB total library limit." });
    }
    const tracks = readTracks();
    const track = { id: Date.now().toString(), name: req.file.originalname, filename: req.file.filename,
      size: req.file.size, url: "/music/" + encodeURIComponent(req.file.filename) };
    tracks.push(track); saveTracks(tracks);
    res.json({ ok: true, track });
  });
});
app.delete("/api/tracks/:id", requireAdmin, (req, res) => {
  const tracks = readTracks();
  const track = tracks.find(t => t.id === req.params.id);
  if (!track) return res.status(404).json({ error: "Track not found" });
  fs.unlink(path.join(MUSIC_DIR, track.filename), () => {});
  saveTracks(tracks.filter(t => t.id !== track.id));
  res.json({ ok: true });
});
app.use("/music", express.static(MUSIC_DIR, { acceptRanges: true }));
app.listen(PORT, () => console.log(`HI5TZ Radio running at http://localhost:${PORT}`));