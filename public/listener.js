const audio = document.querySelector("#audio");
const play = document.querySelector("#play");
const trackName = document.querySelector("#track-name");
const trackSub = document.querySelector("#track-sub");
const playerNote = document.querySelector("#player-note");
const volume = document.querySelector("#volume");
const shareRadio = document.querySelector("#share-radio");
let usingLiveStream = false, stationIdSpoken = false, autoDjEnabled = true, listenerWantsPlayback = false;
let mediaSessionReady = false, nativePlaybackActive = false;
// The Android Media3 service plays outside the WebView's HTMLAudioElement.
// Keep the visible player button and lock-screen state in sync with that native player.
window.HI5TZNativePlaybackChanged = function(playing) {
  nativePlaybackActive = !!playing;
  play.textContent = nativePlaybackActive ? "Ⅱ" : "▶";
  if (nativePlaybackActive) {
    trackSub.textContent = "Live broadcast — playing now";
    playerNote.textContent = "You are listening to HI5TZ Radio live.";
    startStationIdLoop();
  } else {
    stopStationIdLoop();
  }
  updateMediaSession();
};
function updateMediaSession() {
  if (!("mediaSession" in navigator)) return;
  try {
    if ("MediaMetadata" in window) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: "HI5TZ Radio — Live",
        artist: "Live music, news and programmes",
        album: "HI5TZ Radio",
        artwork: [
          { src: "/histz-logo.jpg", sizes: "512x512", type: "image/jpeg" }
        ]
      });
    }
    navigator.mediaSession.playbackState = nativePlaybackActive || !audio.paused ? "playing" : "paused";
  } catch (error) {
    // Metadata support differs between browsers; audio playback remains available.
  }
}
function setupMediaSession() {
  if (!("mediaSession" in navigator) || mediaSessionReady) return;
  mediaSessionReady = true;
  updateMediaSession();
  const actions = {
    play: () => { listenerWantsPlayback = true; if (window.HI5TZNative && audio.src) { window.HI5TZNative.play(audio.src); return; } audio.play().catch(() => {
      playerNote.textContent = "Tap Play Radio on the page to resume listening.";
    }); },
    pause: () => { listenerWantsPlayback = false; if (window.HI5TZNative) window.HI5TZNative.pause(); else if (!audio.paused) audio.pause(); },
    stop: () => { listenerWantsPlayback = false; if (window.HI5TZNative) window.HI5TZNative.pause(); else audio.pause(); },
    nexttrack: () => {},
    previoustrack: () => {}
  };
  for (const [action, handler] of Object.entries(actions)) {
    try { navigator.mediaSession.setActionHandler(action, handler); } catch (error) {}
  }
}


function safeText(value) {
  return String(value || "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
}
function latestTwoPerNewsSource(items) {
  const bySource = new Map();
  (items || []).filter(item => safeNewsMediaUrl(item.imageUrl)).forEach(item => {
    const source = String(item.sourceName || "HI5TZ Radio").trim().toLocaleLowerCase();
    if (!bySource.has(source)) bySource.set(source, []);
    bySource.get(source).push(item);
  });
  const limited = [];
  for (const sourceItems of bySource.values()) {
    sourceItems.sort((a, b) => {
      const dateA = new Date(a.publishedAt || a.createdAt || 0).getTime() || 0;
      const dateB = new Date(b.publishedAt || b.createdAt || 0).getTime() || 0;
      return dateB - dateA;
    });
    limited.push(...sourceItems.slice(0, 2));
  }
  return limited;
}
let stationIdTimer = null;
let stationIdVoice = null;
let stationIdUtterance = null;
function stopStationIdLoop() {
  if (stationIdTimer) clearInterval(stationIdTimer);
  stationIdTimer = null;
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  stationIdUtterance = null;
  stationIdVoice = null;
}
function speakStationId() {
  if (!("speechSynthesis" in window)) return Promise.resolve();
  return new Promise(resolve => {
    const voices = window.speechSynthesis.getVoices();
    const englishVoice = voices.find(v => /^en([-_]|$)/i.test(v.lang)) || null;
    const utterance = new SpeechSynthesisUtterance("This is HI5TZ Radio.");
    utterance.voice = englishVoice;
    utterance.lang = englishVoice?.lang || "en-TZ";
    utterance.rate = 0.91;
    utterance.pitch = 1.0;
    utterance.volume = 0.18;
    stationIdUtterance = utterance;
    // Keep music at its selected level; the station ID voice stays quietly in the background.
    utterance.onend = () => {
      if (stationIdUtterance === utterance) {
        stationIdVoice = null;
        stationIdUtterance = null;
      }
      resolve();
    };
    utterance.onerror = () => {
      if (stationIdUtterance === utterance) {
        stationIdVoice = null;
        stationIdUtterance = null;
      }
      resolve();
    };
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  });
}
function startStationIdLoop() {
  if (stationIdTimer) return;
  speakStationId();
  stationIdTimer = setInterval(() => {
    if (!audio.paused && usingLiveStream) speakStationId();
  }, 60 * 1000);
}
function newsPublishedLabel(item) {
  // For syndicated stories, preserve the publisher's exact published date/time string.
  // This avoids replacing it with the time HI5TZ fetched the feed or shifting its date
  // when a visitor is in a different time zone.
  if (item.publishedAtText) return item.publishedAtText;
  const date = new Date(item.createdAt);
  return Number.isNaN(date.getTime()) ? "Publication date unavailable" :
    date.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}
function safeNewsMediaUrl(value) {
  if (String(value || "").startsWith("/media/")) return String(value);
  try { const url = new URL(String(value || ""), window.location.origin); return url.protocol === "https:" ? url.href : ""; }
  catch { return ""; }
}
function renderNewsItems(news) {
  const newsBox = document.querySelector("#news-items");
  if (!newsBox) return;
  newsBox.innerHTML = latestTwoPerNewsSource(news).map(n => {
    const imageUrl = safeNewsMediaUrl(n.imageUrl);
    if (!imageUrl) return "";
    const videoUrl = safeNewsMediaUrl(n.videoUrl);
    return `<article><span>${safeText(n.sourceName || "HI5TZ Radio")} · ${safeText(newsPublishedLabel(n))}</span><h3>${safeText(n.title)}</h3><p>${safeText(n.body)}</p><img class="news-image" src="${safeText(imageUrl)}" alt="${safeText(n.title)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest('article')?.remove()">${videoUrl && /\.(mp4|webm|mov)(\?|$)/i.test(videoUrl) ? `<video class="news-video" src="${safeText(videoUrl)}" controls preload="metadata"></video>` : ""}${n.external && n.sourceUrl ? `<p><a class="news-source-link" href="${safeText(n.sourceUrl)}" target="_blank" rel="noopener noreferrer">Soma habari kamili kwa chanzo ↗</a></p>` : ""}</article>`;
  }).join("") || '<p class="hint">Hakuna habari zenye picha kwa sasa.</p>';
}
function renderContent(news, shows) {
  renderNewsItems(news);
  const showBox = document.querySelector("#show-items");
  if (showBox) showBox.innerHTML = (shows || []).map((s,i) => `<article><span>${String(i+1).padStart(2,"0")} / ${safeText(s.time || "PROGRAMME")}</span><h3>${safeText(s.title)}</h3><p>${safeText(s.description)}</p></article>`).join("") || '<p class="hint">Programme schedule coming soon.</p>';
}
async function load() {
  try {
    const [status, settings, news, shows] = await Promise.all([
      fetch("/api/status").then(r => r.json()),
      fetch("/api/settings").then(r => r.json()),
      fetch("/api/news").then(r => r.json()),
      fetch("/api/shows").then(r => r.json())
    ]);
    autoDjEnabled = settings.autoDj !== false;
    lastBroadcastMode = status.broadcastMode || "Standby";
    lastBroadcastRequestId = status.broadcastRequestId || "";
    renderContent(news, shows);
    if (status.liveStreamUrl) {
      // Connect listeners to the existing server-side Icecast broadcast. Never start or
      // restart Auto DJ from this browser: it runs independently on the radio server.
      usingLiveStream = true;
      if (audio.getAttribute("src") !== status.liveStreamUrl) audio.src = status.liveStreamUrl;
      trackSub.textContent = "Live broadcast — connecting…";
      playerNote.textContent = "Connecting to HI5TZ Radio…";
      // Do not autoplay: playback begins only after the listener explicitly taps Play Radio.
      // Loading the live source does not start audio, and switching tabs will not restart it.
      audio.autoplay = false;
      audio.load();
      listenerWantsPlayback = false;
      trackSub.textContent = "Live broadcast — ready to play";
      playerNote.textContent = "Tap Play Radio to start listening. Playback can continue while you use another tab.";
    } else {
      usingLiveStream = false;
      trackSub.textContent = autoDjEnabled ? "Live stream is not configured" : "Auto DJ is currently paused";
      playerNote.textContent = "The live broadcast is not available right now. Please try again later.";
    }
  } catch (error) {
    trackSub.textContent = "Unable to load station";
    playerNote.textContent = "Please refresh the page and try again.";
  }
}
// Give listeners a clear, strong starting level while preserving full manual control.
if (volume) {
  const maxPlayerVolume = 1;
  const initialVolume = Math.min(maxPlayerVolume, Math.max(0, Number(volume.value) || 0.08));
  audio.volume = initialVolume;
  volume.value = String(initialVolume);
  volume.addEventListener("input", () => {
    audio.volume = Math.min(maxPlayerVolume, Math.max(0, Number(volume.value) || 0));
  });
  audio.addEventListener("volumechange", () => {
    volume.value = String(Math.min(maxPlayerVolume, Math.max(0, audio.volume)));
  });
} else {
  audio.volume = 0.08;
}
// Native Android Media3 playback reports its real state back to the unchanged website player.
window.HI5TZNativePlaybackChanged = function(playing) {
  if (play) play.textContent = playing ? "Ⅱ" : "▶";
  if (trackSub) trackSub.textContent = playing ? "Live broadcast — playing now" : "Live broadcast — ready to play";
  if (playerNote) playerNote.textContent = playing ? "You are listening to HI5TZ Radio live." : "Radio playback is paused or reconnecting.";
};
setupMediaSession();
// The main TUNE IN link is also a user gesture: connect and start the live stream
// as soon as a visitor clicks it, without requiring a second player-button click.
const tuneInLink = document.querySelector('.hero-copy a[href="#listen"]');
async function tuneIntoRadio() {
  if (!usingLiveStream || !audio.src) {
    playerNote.textContent = "The live broadcast is not available right now. Please try again later.";
    return;
  }
  stopStationIdLoop();
  listenerWantsPlayback = true;
  manualResumeRequired = false;
  try {
    // Android uses the native Media3 service for reliable background playback.
    // The website DOM and all original player controls remain unchanged.
    if (window.HI5TZNative && typeof window.HI5TZNative.play === "function") {
      window.HI5TZNative.play(audio.src);
      startStationIdLoop();
      trackSub.textContent = "Live broadcast — connecting…";
      playerNote.textContent = "Connecting to HI5TZ Radio…";
      return;
    }
    await audio.play();
    startStationIdLoop();
    trackSub.textContent = "Live broadcast — playing now";
    playerNote.textContent = "You are listening to HI5TZ Radio live.";
  } catch (error) {
    stopStationIdLoop();
    trackSub.textContent = "Live broadcast — ready to play";
    if (error && error.name === "NotAllowedError") {
      playerNote.textContent = "Browser autoplay protection is active. Tap the Play button once, and allow sound for this site.";
    } else if (error && error.name === "NotSupportedError") {
      playerNote.textContent = "The radio stream format is not supported by this browser. Try Chrome or open the direct stream link.";
    } else {
      playerNote.textContent = "Radio connection failed (" + (error?.name || "playback error") + "). Check your connection and tap Play Radio again.";
    }
  }
}
if (tuneInLink) tuneInLink.addEventListener("click", () => { tuneIntoRadio(); });
// Playback starts only from the explicit Play Radio or Tune In control,
// avoiding duplicate play() calls that can race on mobile browsers.

play.addEventListener("click", () => {
  if (nativePlaybackActive || !audio.paused) {
    listenerWantsPlayback = false;
    nativePlaybackActive = false;
    if (window.HI5TZNative && typeof window.HI5TZNative.pause === "function") window.HI5TZNative.pause();
    else audio.pause();
    stopStationIdLoop();
    return;
  }
  tuneIntoRadio();
});
audio.addEventListener("play", () => {
  play.textContent = "Ⅱ";
  updateMediaSession();
});
audio.addEventListener("pause", () => {
  play.textContent = "▶";
  stopStationIdLoop();
  updateMediaSession();
  // Do not replace audio.src or call load() just because Android/Chrome
  // emitted a pause while the listener was backgrounded. Re-loading an
  // Icecast stream here can tear down the existing connection and trigger
  // autoplay restrictions. Preserve the stream and make one non-destructive
  // resume attempt while playback is still the listener's intent.
  if (listenerWantsPlayback && usingLiveStream && !manualResumeRequired) {
    Promise.resolve().then(() => {
      if (!listenerWantsPlayback || !usingLiveStream || !audio.paused) return;
      audio.play().catch(error => {
        if (error && (error.name === "NotAllowedError" || error.name === "NotSupportedError")) {
          manualResumeRequired = true;
          playerNote.textContent = "Android paused background playback. Return to HI5TZ Radio and tap Play Radio to resume.";
        }
      });
    });
  }
});
let lastBroadcastMode = "Standby";
let lastBroadcastRequestId = "";
let broadcastHandoverPollBusy = false;
async function checkBroadcastHandover() {
  if (broadcastHandoverPollBusy || !usingLiveStream) return;
  broadcastHandoverPollBusy = true;
  try {
    const response = await fetch("/api/status", { cache: "no-store" });
    if (!response.ok) return;
    const status = await response.json();
    const nextMode = status.broadcastMode || "Standby";
    const nextRequestId = status.broadcastRequestId || "";
    const changed = nextMode !== lastBroadcastMode || nextRequestId !== lastBroadcastRequestId;
    lastBroadcastMode = nextMode;
    lastBroadcastRequestId = nextRequestId;
    if (changed && listenerWantsPlayback && !manualResumeRequired) {
      playerNote.textContent = nextMode === "Admin track broadcast"
        ? "Admin-selected song is now on air. Switching to the live song…"
        : "The live broadcast has changed. Reconnecting…";
      reconnectLiveStream();
    }
  } catch (error) {
    console.warn("Broadcast handover check failed:", error);
  } finally {
    broadcastHandoverPollBusy = false;
  }
}
setInterval(checkBroadcastHandover, 4000);
let reconnectAttempts = 0;
let reconnectTimer = null;
let manualResumeRequired = false;
function reconnectLiveStream() {
  if (!usingLiveStream || !audio.src || reconnectTimer || !listenerWantsPlayback || manualResumeRequired) return;
  const delay = reconnectAttempts === 0 ? 300 : Math.min(30000, 1000 * (2 ** Math.min(reconnectAttempts, 5)));
  reconnectAttempts = Math.min(reconnectAttempts + 1, 10);
  playerNote.textContent = "Live connection interrupted. Reconnecting to the station…";
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (!usingLiveStream || !audio.src) return;
    const streamUrl = audio.src;
    const shouldResume = listenerWantsPlayback;
    audio.src = streamUrl;
    audio.load();
    if (!shouldResume) return;
    audio.play().then(() => {
      reconnectAttempts = 0;
      manualResumeRequired = false;
      playerNote.textContent = "Reconnected to HI5TZ Radio. Playback continues.";
    }).catch((error) => {
      if (error && error.name === "NotAllowedError") {
        manualResumeRequired = true;
        playerNote.textContent = "Your browser requires one tap to resume audio. Tap Play Radio; the station itself is still running.";
        return;
      }
      if (listenerWantsPlayback) reconnectLiveStream();
      else playerNote.textContent = "Connection is unavailable. Tap Play Radio to resume.";
    });
  }, delay);
}
audio.addEventListener("playing", () => {
  reconnectAttempts = 0;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = null;
  if (stalledReconnectTimer) clearTimeout(stalledReconnectTimer);
  stalledReconnectTimer = null;
});
function scheduleStalledStreamRecovery() {
  if (!usingLiveStream || !listenerWantsPlayback || manualResumeRequired || stalledReconnectTimer) return;
  // Some mobile browsers keep a live Icecast element in a waiting state when
  // the source encoder changes. Recover only after a sustained stall so short
  // network fluctuations do not interrupt a healthy listener session.
  stalledReconnectTimer = setTimeout(() => {
    stalledReconnectTimer = null;
    if (usingLiveStream && listenerWantsPlayback && !manualResumeRequired && !audio.paused && audio.readyState <= 2) {
      reconnectLiveStream();
    }
  }, 12000);
}
audio.addEventListener("error", () => {
  if (usingLiveStream) {
    playerNote.textContent = "Live connection interrupted. Trying to reconnect…";
    reconnectLiveStream();
  }
});
audio.addEventListener("waiting", scheduleStalledStreamRecovery);
audio.addEventListener("stalled", scheduleStalledStreamRecovery);
audio.addEventListener("ended", () => {
  if (usingLiveStream) reconnectLiveStream();
});
shareRadio.addEventListener("click", async () => {
  const shareUrl = window.location.origin + "/";
  const shareData = {
    title: "HI5TZ Radio — Live",
    text: "Listen to HI5TZ Radio live from East Africa:",
    url: shareUrl
  };
  try {
    if (navigator.share) {
      await navigator.share(shareData);
      playerNote.textContent = "Thanks for sharing HI5TZ Radio!";
    } else if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(shareUrl);
      playerNote.textContent = "Radio link copied. Send it to your friends so they can listen live.";
    } else {
      window.prompt("Copy this link and share it with your friends:", shareUrl);
    }
  } catch (error) {
    if (error.name !== "AbortError") {
      playerNote.textContent = "Unable to share automatically. Copy the radio website link from your browser address bar.";
    }
  }
});
document.querySelector("#year").textContent = new Date().getFullYear();
load();

// Keep publisher headlines fresh without requiring a full page reload.
async function refreshNewsOnly() {
  try {
    const response = await fetch("/api/news", { cache: "no-store" });
    if (!response.ok) return;
    const news = await response.json();
    renderNewsItems(news);
  } catch (error) {
    console.warn("News refresh failed:", error);
  }
}
setInterval(refreshNewsOnly, 60 * 1000);


async function loadCommunity(){
 const announcementsBox=document.querySelector("#station-announcements");
 const pollsBox=document.querySelector("#listener-polls");
 try{
  const [announcements,polls]=await Promise.all([fetch("/api/announcements").then(r=>r.json()),fetch("/api/polls").then(r=>r.json())]);
  if(announcementsBox) announcementsBox.innerHTML=announcements.map(a=>'<article><span>HI5TZ RADIO · ANNOUNCEMENT</span><p>'+safeText(a.text)+'</p></article>').join("")||'<p class="hint">No new announcements.</p>';
  if(pollsBox) pollsBox.innerHTML=polls.map(p=>'<article><h3>'+safeText(p.question)+'</h3><form data-vote="'+safeText(p.id)+'">'+p.options.map(o=>'<label><input type="radio" name="option" value="'+safeText(o)+'" required> '+safeText(o)+' ('+Number((p.votes||{})[o]||0)+')</label>').join('')+'<button class="gold-button">Vote</button><p class="hint" role="status"></p></form></article>').join("")||'<p class="hint">No active polls right now.</p>';
  pollsBox?.querySelectorAll("form[data-vote]").forEach(form=>form.onsubmit=async ev=>{ev.preventDefault();const option=new FormData(form).get("option");const msg=form.querySelector(".hint");try{const res=await fetch("/api/polls/"+encodeURIComponent(form.dataset.vote)+"/vote",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({option})});const data=await res.json();if(!res.ok)throw Error(data.error||"Vote failed.");msg.textContent="Thank you for voting!";loadCommunity();}catch(err){msg.textContent=err.message;}});
 }catch(err){if(announcementsBox)announcementsBox.textContent="Community updates are temporarily unavailable.";}
}
document.querySelector("#listener-request-form")?.addEventListener("submit",async ev=>{ev.preventDefault();const form=ev.currentTarget,feedback=document.querySelector("#request-feedback");try{const res=await fetch("/api/requests",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(Object.fromEntries(new FormData(form)))});const data=await res.json();if(!res.ok)throw Error(data.error||"Could not send request.");feedback.textContent=data.message;form.reset();}catch(err){feedback.textContent=err.message;}});
loadCommunity();



async function loadStationInfo(){
  const staffBox=document.querySelector("#public-staff");
  const contactBox=document.querySelector("#public-contact");
  try{
    const response=await fetch("/api/public/station",{cache:"no-store"});
    if(!response.ok) throw Error("Station information unavailable");
    const info=await response.json();
    if(staffBox){
      staffBox.innerHTML=(info.staff||[]).map(person=>'<article><span>HI5TZ RADIO TEAM</span><h3>'+safeText(person.name)+'</h3><p>'+safeText(person.role)+'</p></article>').join("")||'<p class="hint">Presenter profiles will be published here soon.</p>';
    }
    if(contactBox){
      const links=[];
      if(info.contactEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(info.contactEmail)) links.push('<a href="mailto:'+safeText(info.contactEmail)+'">Email the station</a>');
      const digits=String(info.whatsapp||"").replace(/\D/g,"");
      if(digits.length>=8) links.push('<a href="https://wa.me/'+digits+'" target="_blank" rel="noopener noreferrer">WhatsApp the station</a>');
      contactBox.innerHTML='<p><b>'+safeText(info.stationName||"HI5TZ Radio")+'</b>'+(info.location?' · '+safeText(info.location):'')+'</p>'+(info.tagline?'<p>'+safeText(info.tagline)+'</p>':'')+(links.length?'<p>'+links.join(' · ')+'</p>':'<p>Station contact details will be published here soon.</p>');
    }
  }catch(error){
    if(staffBox) staffBox.innerHTML='<p class="hint">Station team details are temporarily unavailable.</p>';
    if(contactBox) contactBox.textContent="Station contact details are temporarily unavailable.";
  }
}
loadStationInfo();



const installRadioButton = document.querySelector("#install-radio");
let pendingInstallPrompt = null;
function isRadioInstalled() {
  return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}
function updateInstallButton() {
  if (!installRadioButton) return;
  installRadioButton.hidden = isRadioInstalled();
  installRadioButton.textContent = pendingInstallPrompt ? "INSTALL HI5TZ RADIO" : "HOW TO INSTALL RADIO";
}
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  pendingInstallPrompt = event;
  updateInstallButton();
});
window.addEventListener("appinstalled", () => {
  pendingInstallPrompt = null;
  if (installRadioButton) installRadioButton.hidden = true;
  if (playerNote) playerNote.textContent = "HI5TZ Radio is installed on your device.";
});
installRadioButton?.addEventListener("click", async () => {
  if (pendingInstallPrompt) {
    pendingInstallPrompt.prompt();
    const choice = await pendingInstallPrompt.userChoice;
    pendingInstallPrompt = null;
    if (choice?.outcome === "accepted" && playerNote) playerNote.textContent = "HI5TZ Radio installation started.";
    updateInstallButton();
    return;
  }
  if (playerNote) playerNote.textContent = "To install: open this page in Chrome, tap the ⋮ menu, then choose Install app or Add to Home screen.";
});
updateInstallButton();

const lowDataToggle=document.querySelector("#low-data-toggle");
function applyLowDataMode(enabled){
  document.body.classList.toggle("low-data-mode",enabled);
  if(lowDataToggle){lowDataToggle.textContent=enabled?"LOW-DATA MODE: ON":"LOW-DATA MODE: OFF";lowDataToggle.setAttribute("aria-pressed",String(enabled));}
}
let lowDataEnabled=false;
try{lowDataEnabled=localStorage.getItem("hi5tz-low-data")==="1";}catch(error){}
applyLowDataMode(lowDataEnabled);
lowDataToggle?.addEventListener("click",()=>{
  lowDataEnabled=!lowDataEnabled;
  try{localStorage.setItem("hi5tz-low-data",lowDataEnabled?"1":"0");}catch(error){}
  applyLowDataMode(lowDataEnabled);
});
if("serviceWorker" in navigator){
  window.addEventListener("load",()=>navigator.serviceWorker.register("/sw.js").catch(error=>console.warn("Offline shell registration failed:",error)));
}
