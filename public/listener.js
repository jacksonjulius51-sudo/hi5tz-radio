const audio = document.querySelector("#audio");
const play = document.querySelector("#play");
const trackName = document.querySelector("#track-name");
const trackSub = document.querySelector("#track-sub");
const playerNote = document.querySelector("#player-note");
let tracks = [], index = 0, usingLiveStream = false, stationIdSpoken = false, autoDjEnabled = true;

function safeText(value) {
  return String(value || "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
}
function speakStationId() {
  if (stationIdSpoken || !("speechSynthesis" in window)) return;
  stationIdSpoken = true;
  const say = () => {
    const voices = window.speechSynthesis.getVoices();
    const voice = voices.find(v => /female|woman|zira|samantha|victoria|karen|moira|tessa|susan|google uk english female|english.*female/i.test(v.name));
    const utterance = new SpeechSynthesisUtterance("You are listening to HI5TZ Radio, broadcasting from East Africa.");
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang || "en-GB"; utterance.rate = 0.94; utterance.pitch = 1.12;
    window.speechSynthesis.speak(utterance);
  };
  if (window.speechSynthesis.getVoices().length) say();
  else window.speechSynthesis.onvoiceschanged = say;
}
function renderContent(news, shows) {
  const newsBox = document.querySelector("#news-items"), showBox = document.querySelector("#show-items");
  if (newsBox) newsBox.innerHTML = (news || []).map(n => `<article><span>${new Date(n.createdAt).toLocaleDateString()}</span><h3>${safeText(n.title)}</h3><p>${safeText(n.body)}</p></article>`).join("") || '<p class="hint">No news posted yet.</p>';
  if (showBox) showBox.innerHTML = (shows || []).map((s,i) => `<article><span>${String(i+1).padStart(2,"0")} / ${safeText(s.time || "PROGRAMME")}</span><h3>${safeText(s.title)}</h3><p>${safeText(s.description)}</p></article>`).join("") || '<p class="hint">Programme schedule coming soon.</p>';
}
async function load() {
  try {
    const [status, library, settings, news, shows] = await Promise.all([
      fetch("/api/status").then(r => r.json()),
      fetch("/api/tracks").then(r => r.json()),
      fetch("/api/settings").then(r => r.json()),
      fetch("/api/news").then(r => r.json()),
      fetch("/api/shows").then(r => r.json())
    ]);
    tracks = Array.isArray(library) ? library : [];
    autoDjEnabled = settings.autoDj !== false;
    renderContent(news, shows);
    if (status.liveStreamUrl) {
      usingLiveStream = true; audio.src = status.liveStreamUrl;
      trackSub.textContent = "Live stream selected — tap play to connect";
      playerNote.textContent = "If no broadcast source is connected, Auto DJ can play the local playlist when enabled.";
    } else if (tracks.length && autoDjEnabled) {
      trackSub.textContent = tracks.length + " tracks in the Auto DJ library";
      playerNote.textContent = "Tap play to start the station playlist on this device.";
    } else {
      trackSub.textContent = autoDjEnabled ? "Music library is empty" : "Auto DJ is currently paused";
      playerNote.textContent = autoDjEnabled ? "The station is ready. Music will appear here when uploaded." : "The station playlist is temporarily paused by the station team.";
    }
  } catch (error) {
    trackSub.textContent = "Unable to load station";
    playerNote.textContent = "Please refresh the page and try again.";
  }
}
function startTrack() {
  if (!autoDjEnabled) { trackSub.textContent = "Auto DJ is currently paused"; return; }
  if (!tracks.length) { trackName.textContent = "Welcome to HI5TZ Radio"; trackSub.textContent = "No music uploaded yet"; return; }
  usingLiveStream = false;
  const track = tracks[index % tracks.length];
  audio.src = track.url; trackName.textContent = track.name; trackSub.textContent = "HI5TZ Auto DJ";
  playerNote.textContent = "Auto DJ playlist playing on this device.";
  audio.play().catch(() => { playerNote.textContent = "Tap play to allow audio playback in your browser."; });
}
play.addEventListener("click", () => {
  if (!audio.paused) { audio.pause(); return; }
  speakStationId();
  if (usingLiveStream && audio.src) audio.play().catch(() => { if (autoDjEnabled) startTrack(); });
  else startTrack();
});
audio.addEventListener("play", () => { play.textContent = "Ⅱ"; });
audio.addEventListener("pause", () => { play.textContent = "▶"; });
audio.addEventListener("error", () => {
  if (usingLiveStream && autoDjEnabled && tracks.length) {
    playerNote.textContent = "Live broadcast unavailable. Switching to Auto DJ…"; startTrack();
  } else if (!tracks.length) playerNote.textContent = "No audio source is available yet.";
});
audio.addEventListener("ended", () => {
  if (!usingLiveStream && autoDjEnabled && tracks.length) { index = (index + 1) % tracks.length; startTrack(); }
});
document.querySelector("#year").textContent = new Date().getFullYear();
load();
