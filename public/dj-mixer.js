(() => {
  const $ = id => document.getElementById(id);
  const status = $("vdj-status");
  if (!status) return;
  let tracks = [];
  let context = null;
  let master = null;
  let streamDestination = null;
  let decks = null;
  let socket = null;
  let recorder = null;
  let mixing = false;

  const message = text => { $("vdj-message").textContent = text; };
  const api = async (url, options={}) => {
    const response = await fetch(url, { credentials: "same-origin", ...options });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Request failed");
    return data;
  };
  const populate = async () => {
    try {
      tracks = await api("/api/tracks");
      for (const id of ["vdj-track-a", "vdj-track-b"]) {
        const select = $(id);
        const previous = select.value;
        select.innerHTML = '<option value="">Select a track…</option>' +
          tracks.filter(t => t.onAir !== false).map(t =>
            '<option value="' + String(t.id).replace(/&/g,"&amp;").replace(/"/g,"&quot;") + '">' +
            String(t.name).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])) +
            '</option>').join("");
        if (tracks.some(t => t.id === previous)) select.value = previous;
      }
      if (!tracks.length) message("Upload audio in the Music Library before mixing.");
    } catch (error) {
      message(error.message);
    }
  };

  const ensureAudio = async () => {
    if (context) {
      await context.resume();
      return;
    }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error("This browser does not support the audio mixer.");
    context = new AudioContextClass();
    master = context.createGain();
    master.gain.value = Number($("vdj-master").value) / 100;
    streamDestination = context.createMediaStreamDestination();
    master.connect(context.destination);
    master.connect(streamDestination);
    const makeDeck = () => {
      const audio = new Audio();
      audio.preload = "auto";
      const source = context.createMediaElementSource(audio);
      const gain = context.createGain();
      source.connect(gain);
      gain.connect(master);
      return { audio, gain };
    };
    decks = { a: makeDeck(), b: makeDeck() };
    updateMix();
  };

  const selectedTrack = key => tracks.find(t => t.id === $("vdj-track-" + key).value);
  const loadDeck = (key) => {
    const track = selectedTrack(key);
    if (!track) throw new Error("Choose a track for Deck " + key.toUpperCase() + ".");
    const deck = decks[key];
    const url = new URL(track.url, window.location.href).href;
    if (deck.audio.src !== url) {
      deck.audio.pause();
      deck.audio.src = url;
      deck.audio.load();
    }
    return deck;
  };
  const updateMix = () => {
    if (!decks || !context) return;
    const position = Number($("vdj-crossfade").value) / 100;
    const angle = position * Math.PI / 2;
    decks.a.gain.gain.setTargetAtTime(Number($("vdj-gain-a").value) * Math.cos(angle), context.currentTime, 0.025);
    decks.b.gain.gain.setTargetAtTime(Number($("vdj-gain-b").value) * Math.sin(angle), context.currentTime, 0.025);
    if (master) master.gain.setTargetAtTime(Number($("vdj-master").value) / 100, context.currentTime, 0.025);
    $("vdj-master-value").textContent = $("vdj-master").value + "%";
  };
  const waitForOpen = ws => new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Radio connection timed out. Try again.")), 12000);
    ws.addEventListener("open", () => { clearTimeout(timeout); resolve(); }, { once: true });
    ws.addEventListener("error", () => { clearTimeout(timeout); reject(new Error("Could not connect to the radio stream.")); }, { once: true });
  });

  const start = async () => {
    if (mixing) return;
    try {
      await ensureAudio();
      if (!$("vdj-track-a").value && !$("vdj-track-b").value) throw new Error("Choose at least one track before starting the mix.");
      if ($("vdj-track-a").value) loadDeck("a");
      if ($("vdj-track-b").value) loadDeck("b");
      const tokenData = await api("/api/live/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const protocol = location.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(protocol + "//" + location.host + "/api/live?token=" + encodeURIComponent(tokenData.token));
      await waitForOpen(socket);
      const mime = ["audio/webm;codecs=opus", "audio/webm"].find(type => window.MediaRecorder && MediaRecorder.isTypeSupported(type));
      if (!window.MediaRecorder || !mime) throw new Error("This browser cannot encode the live audio stream. Try a current Chrome browser.");
      recorder = new MediaRecorder(streamDestination.stream, { mimeType: mime, audioBitsPerSecond: 128000 });
      recorder.addEventListener("dataavailable", event => {
        if (event.data && event.data.size && socket && socket.readyState === WebSocket.OPEN) socket.send(event.data);
      });
      recorder.addEventListener("error", () => message("The browser audio encoder reported an error."));
      recorder.start(250);
      mixing = true;
      $("vdj-start").disabled = true;
      $("vdj-stop").disabled = false;
      status.textContent = "LIVE MIX ON AIR";
      message("Your master mix is live. The sound you hear locally is the programme being sent to listeners.");
      socket.addEventListener("close", () => {
        if (mixing) {
          mixing = false;
          if (recorder && recorder.state !== "inactive") recorder.stop();
          $("vdj-start").disabled = false;
          $("vdj-stop").disabled = true;
          status.textContent = "MIX DISCONNECTED";
          message("The live connection ended. Auto DJ will resume if enabled.");
        }
      });
    } catch (error) {
      message(error.message);
      status.textContent = "MIXER STANDBY";
      if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
      socket = null;
    }
  };

  const stop = () => {
    if (!mixing) return;
    mixing = false;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    const ws = socket;
    socket = null;
    setTimeout(() => { if (ws && ws.readyState < WebSocket.CLOSING) ws.close(); }, 300);
    if (decks) { decks.a.audio.pause(); decks.b.audio.pause(); }
    $("vdj-start").disabled = false;
    $("vdj-stop").disabled = true;
    status.textContent = "MIX STOPPED";
    message("Live mix stopped. Auto DJ will take over again if it is enabled.");
  };

  const play = async key => {
    try {
      await ensureAudio();
      const deck = loadDeck(key);
      await deck.audio.play();
      message("Deck " + key.toUpperCase() + " playing into the master programme.");
    } catch (error) { message(error.message); }
  };
  const pause = key => { if (decks) decks[key].audio.pause(); };

  $("vdj-start").addEventListener("click", start);
  $("vdj-stop").addEventListener("click", stop);
  $("vdj-play-a").addEventListener("click", () => play("a"));
  $("vdj-play-b").addEventListener("click", () => play("b"));
  $("vdj-pause-a").addEventListener("click", () => pause("a"));
  $("vdj-pause-b").addEventListener("click", () => pause("b"));
  ["vdj-crossfade","vdj-gain-a","vdj-gain-b","vdj-master"].forEach(id => $(id).addEventListener("input", updateMix));
  ["vdj-track-a","vdj-track-b"].forEach((id,index) => $(id).addEventListener("change", () => {
    if (!decks) return;
    try { const key = index ? "b" : "a"; const wasPlaying = !decks[key].audio.paused; const deck=loadDeck(key); if(wasPlaying) deck.audio.play().catch(()=>{}); }
    catch(error) { message(error.message); }
  }));
  const studio = $("studio");
  new MutationObserver(() => { if (!studio.hidden) populate(); }).observe(studio, { attributes: true, attributeFilter: ["hidden"] });
  if (!studio.hidden) populate();
  window.addEventListener("beforeunload", () => { if (mixing) stop(); });
})();