const audio = document.querySelector("#audio");
const play = document.querySelector("#play");
const trackName = document.querySelector("#track-name");
const trackSub = document.querySelector("#track-sub");
const playerNote = document.querySelector("#player-note");

let tracks = [];
let index = 0;
let usingLiveStream = false;
let stationIdSpoken = false;\nlet autoDjEnabled = true;

function speakStationId() {
  if (stationIdSpoken || !("speechSynthesis" in window)) return;
  stationIdSpoken = true;
  const say = () => {
    const voices = window.speechSynthesis.getVoices();
    const femaleVoice = voices.find(v => /female|woman|zira|samantha|victoria|karen|moira|tessa|susan|google uk english female|english.*female/i.test(v.name));
    const utterance = new SpeechSynthesisUtterance("You are listening to HI5TZ Radio, broadcasting from East Africa.");
    if (femaleVoice) utterance.voice = femaleVoice;
    utterance.lang = femaleVoice?.lang || "en-GB";
    utterance.rate = 0.94;
    utterance.pitch = 1.12;
    window.speechSynthesis.speak(utterance);
  };
  if (window.speechSynthesis.getVoices().length) say();
  else window.speechSynthesis.onvoiceschanged = say;
}

async function load() {
  try {
    const [status, library] = await Promise.all([
      fetch("/api/status").then(r => r.json()),
      fetch("/api/tracks").then(r => r.json())
    ]);
    tracks = Array.isArray(library) ? library : [];

    if (status.liveStreamUrl) {
      usingLiveStream = true;
      audio.src = status.liveStreamUrl;
      trackSub.textContent = "Connecting to live broadcast…";
      playerNote.textContent = tracks.length
        ? "If the live broadcast is unavailable, Auto DJ will play the uploaded playlist on this device."
        : "The stream is configured. Upload music in Admin to prepare the Auto DJ fallback.";
    } else if (tracks.length) {
      trackSub.textContent = tracks.length + " tracks in the Auto DJ library";
      playerNote.textContent = "Tap play to start the station playlist on this device.";
    } else {
      trackSub.textContent = "Music library is empty";
      playerNote.textContent = "The station is ready. Upload audio in Admin to start Auto DJ.";
    }
  } catch (error) {
    trackSub.textContent = "Unable to load station";
    playerNote.textContent = "Please refresh the page and try again.";
  }
}

function startTrack() {
  if (!tracks.length) {
    trackName.textContent = "Welcome to HI5TZ Radio";
    trackSub.textContent = "No music uploaded yet";
    playerNote.textContent = "Open Admin and upload at least one audio track to test Auto DJ.";
    return;
  }

  usingLiveStream = false;
  const track = tracks[index % tracks.length];
  audio.src = track.url;
  trackName.textContent = track.name;
  trackSub.textContent = "HI5TZ Auto DJ";
  playerNote.textContent = "Auto DJ playlist playing on this device.";
  audio.play().catch(() => {
    playerNote.textContent = "Tap play to allow audio playback in your browser.";
  });
}

play.addEventListener("click", () => {
  if (audio.paused) speakStationId();
  if (audio.paused) {
    if (!audio.src && tracks.length) startTrack();
    else audio.play().catch(() => {
      if (usingLiveStream && tracks.length) startTrack();
    });
  } else {
    audio.pause();
  }
});

audio.addEventListener("play", () => { play.textContent = "Ⅱ"; });
audio.addEventListener("pause", () => { play.textContent = "▶"; });

audio.addEventListener("error", () => {
  if (usingLiveStream && tracks.length) {
    playerNote.textContent = "Live broadcast is not available. Switching to Auto DJ…";
    startTrack();
  } else if (!tracks.length) {
    playerNote.textContent = "No audio source is available yet. Upload music in Admin to test Auto DJ.";
  }
});

audio.addEventListener("ended", () => {
  if (!usingLiveStream && tracks.length) {
    index = (index + 1) % tracks.length;
    startTrack();
  }
});

document.querySelector("#year").textContent = new Date().getFullYear();
load();
