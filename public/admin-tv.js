(() => {
  "use strict";
  const root = document.getElementById("hi5tz-tv-content");
  if (!root || root.dataset.ready === "1") return;
  root.dataset.ready = "1";

  // YouTube channel IDs are the broadcasters' public channels. Playback is
  // delivered by YouTube's official embed player; no stream is copied or proxied.
  const catalog = {
    local: [
      {name:"ITV Tanzania",detail:"Official broadcaster live stream · availability depends on ITV being live",channel:"UCRmReUqNqc-GSZeD48QKjhQ"},
      {name:"Hope Channel Tanzania",detail:"Official broadcaster live stream · availability depends on Hope being live",channel:"UCd-Q13Ld2cuutzCcQk7OD8w"},
      {name:"Arise and Shine TV",detail:"Official broadcaster live stream · availability depends on the channel being live",channel:"UC7WineEJjDvj7K1bbYNXYww"}
    ],
    world: [
      {name:"BBC News",detail:"Official BBC News website",source:"https://www.bbc.com/news"},
      {name:"DW",detail:"Official DW live TV page",source:"https://www.dw.com/en/live-tv/s-100825"},
      {name:"Al Jazeera",detail:"Official Al Jazeera live page",source:"https://www.aljazeera.com/live"}
    ],
    movies: [
      {name:"Plex",detail:"Free movies and TV where available",source:"https://www.plex.tv/watch-free/"},
      {name:"Pluto TV",detail:"Free movies and themed channels · regional availability varies",source:"https://pluto.tv/"},
      {name:"YouTube Movies",detail:"Official movie catalogue · availability and pricing vary",source:"https://www.youtube.com/movies"}
    ],
    sports: [
      {name:"FIFA+",detail:"Official football video and selected live events",source:"https://www.plus.fifa.com/"},
      {name:"Olympics",detail:"Official Olympic video and live-event coverage",source:"https://olympics.com/en/live"},
      {name:"Red Bull TV",detail:"Action sports and live events",source:"https://www.redbull.com/int-en/live"}
    ],
    music: [
      {name:"Red Bull TV",detail:"Music performances, festivals and live events",source:"https://www.redbull.com/int-en/live"},
      {name:"YouTube Music",detail:"Music videos and live performances",source:"https://music.youtube.com/"},
      {name:"Trace",detail:"Music television and entertainment",source:"https://trace.tv/"}
    ]
  };
  const labels = {local:"Tanzanian TV",world:"International",movies:"Movies",sports:"Sports",music:"Music TV"};
  let active = "local";
  const safe = value => String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  root.innerHTML = `
    <div class="tv-intro"><div><span class="tv-live-indicator"></span><b>HI5TZ TV & ENTERTAINMENT</b><p>Watch supported live channels directly inside this Admin Control Room.</p></div><span class="tv-access-tag">ADMIN ACCESS</span></div>
    <div class="tv-tabs" role="tablist" aria-label="TV categories">
      ${Object.entries(labels).map(([key,label])=>`<button type="button" class="tv-tab" role="tab" data-tv-tab="${key}" aria-selected="${key===active}">${label}</button>`).join("")}
    </div>
    <div class="tv-viewer" id="tv-viewer">
      <div class="tv-screen-placeholder" id="tv-screen-placeholder"><div class="tv-screen-mark">HI5TZ <span>TV</span></div><b id="tv-screen-title">Choose a channel to watch</b><p id="tv-screen-note">Select one of the Tanzanian channels below. Playback will appear here without opening another website.</p></div>
      <iframe id="tv-player" title="HI5TZ TV player" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" hidden></iframe>
    </div>
    <div class="tv-player-actions"><span id="tv-playing-label">PLAYER STANDBY</span><button type="button" class="secondary" id="tv-stop">Stop playback</button></div>
    <div class="tv-category-heading"><div><span class="studio-kicker">CHANNELS & SERVICES</span><h3 id="tv-category-title">Tanzanian TV</h3></div><span id="tv-count" class="tv-count"></span></div>
    <div class="tv-channel-grid" id="tv-channel-grid"></div>
    <p class="tv-legal-note">Live playback is provided by the broadcaster's official YouTube embed where supported. A channel may show an offline message when it is not broadcasting or when embedding is disabled. Other services remain available through their official pages; subscriptions and regional restrictions may apply.</p>`;

  function stopPlayer() {
    const player = root.querySelector("#tv-player");
    player.src = "about:blank";
    player.hidden = true;
    root.querySelector("#tv-screen-placeholder").hidden = false;
    root.querySelector("#tv-screen-title").textContent = "Choose a channel to watch";
    root.querySelector("#tv-screen-note").textContent = "Select a supported live channel. Playback appears inside this Admin Control Room.";
    root.querySelector("#tv-playing-label").textContent = "PLAYER STANDBY";
  }
  function play(item) {
    if (item.channel) {
      const player = root.querySelector("#tv-player");
      root.querySelector("#tv-screen-placeholder").hidden = true;
      player.hidden = false;
      player.src = "https://www.youtube-nocookie.com/embed/live_stream?channel=" + encodeURIComponent(item.channel) + "&autoplay=1&playsinline=1";
      root.querySelector("#tv-playing-label").textContent = "NOW PLAYING · " + item.name.toUpperCase();
    } else {
      stopPlayer();
      root.querySelector("#tv-screen-title").textContent = item.name + " is an external service";
      root.querySelector("#tv-screen-note").textContent = item.detail + ". This provider does not currently have a verified in-app embed configured.";
      window.open(item.source, "_blank", "noopener,noreferrer");
    }
  }
  function render() {
    root.querySelectorAll("[data-tv-tab]").forEach(button => button.setAttribute("aria-selected", String(button.dataset.tvTab === active)));
    root.querySelector("#tv-category-title").textContent = labels[active];
    root.querySelector("#tv-count").textContent = catalog[active].length + (active === "local" ? " live channels" : " services");
    root.querySelector("#tv-channel-grid").innerHTML = catalog[active].map((item,index) => `
      <article class="tv-channel-card">
        <div class="tv-channel-top"><span class="tv-channel-number">${String(index+1).padStart(2,"0")}</span><span class="tv-source-label">${item.channel ? "IN-APP PLAYER" : "OFFICIAL SERVICE"}</span></div>
        <h4>${safe(item.name)}</h4><p>${safe(item.detail)}</p>
        <button type="button" class="secondary tv-open" data-tv-open="${index}">${item.channel ? "▶ Watch in Admin" : "Open official service ↗"}</button>
      </article>`).join("");
  }
  root.addEventListener("click", event => {
    const tab = event.target.closest("[data-tv-tab]");
    if (tab) { active = tab.dataset.tvTab; stopPlayer(); render(); return; }
    const open = event.target.closest("[data-tv-open]");
    if (open) { const item = catalog[active][Number(open.dataset.tvOpen)]; if (item) play(item); }
    if (event.target.closest("#tv-stop")) stopPlayer();
  });
  render();
})();