(() => {
  "use strict";
  const root = document.getElementById("hi5tz-tv-content");
  if (!root || root.dataset.ready === "1") return;
  root.dataset.ready = "1";

  // Public broadcaster HLS endpoints. Streams are played directly in the browser:
  // HI5TZ does not proxy, record, or re-broadcast them.
  const catalog = {
    world: [
      {name:"DW English",region:"Germany",language:"English",quality:"Adaptive HD",url:"https://dwamdstream102.akamaized.net/hls/live/2015525/dwstream102/index.m3u8",official:"https://www.dw.com/en/live-tv/s-100825"},
      {name:"DW Arabic",region:"Germany",language:"Arabic",quality:"Adaptive HD",url:"https://dwamdstream103.akamaized.net/hls/live/2015526/dwstream103/index.m3u8",official:"https://www.dw.com/"},
      {name:"Al Jazeera English",region:"Qatar",language:"English",quality:"Adaptive HD",url:"https://live-hls-apps-aje-fa.getaj.net/AJE/index.m3u8",official:"https://www.aljazeera.com/live"},
      {name:"Al Jazeera Arabic",region:"Qatar",language:"Arabic",quality:"Adaptive HD",url:"https://live-hls-web-aja.getaj.net/AJA/index.m3u8",official:"https://www.aljazeera.net/live"},
      {name:"CGTN English",region:"China",language:"English",quality:"Adaptive HD",url:"https://news.cgtn.com/resource/live/english/cgtn-news.m3u8",official:"https://news.cgtn.com/"},
      {name:"CGTN Arabic",region:"China",language:"Arabic",quality:"Adaptive HD",url:"https://news.cgtn.com/resource/live/arabic/cgtn-a.m3u8",official:"https://arabic.cgtn.com/"}
    ],
    local: [
      {name:"ITV Tanzania",region:"Tanzania",language:"Swahili",official:"https://itv.co.tz/",detail:"Official broadcaster website"},
      {name:"Azam TV",region:"Tanzania",language:"Swahili",official:"https://azamtv.com/",detail:"Official broadcaster website"},
      {name:"Hope Channel Tanzania",region:"Tanzania",language:"Swahili",official:"https://hopetv.or.tz/",detail:"Official broadcaster website"}
    ],
    movies: [
      {name:"Plex Free Movies & TV",region:"International",language:"Multiple",official:"https://watch.plex.tv/",detail:"Free, ad-supported movies and channels; catalogue varies by country"},
      {name:"Rakuten TV",region:"International",language:"Multiple",official:"https://www.rakuten.tv/",detail:"Free and paid entertainment; availability varies by country"},
      {name:"Internet Archive Films",region:"International",language:"Multiple",official:"https://archive.org/details/feature_films",detail:"Publicly available film archive; rights vary by title"}
    ],
    sports: [
      {name:"FIFA+",region:"International",language:"Multiple",official:"https://www.plus.fifa.com/",detail:"Football documentaries, highlights and selected live events"},
      {name:"Olympics",region:"International",language:"Multiple",official:"https://olympics.com/en/live",detail:"Official Olympic live events and video"},
      {name:"Red Bull TV",region:"International",language:"Multiple",official:"https://www.redbull.com/int-en/live",detail:"Action sports and selected live events"}
    ],
    music: [
      {name:"TRACE",region:"International",language:"Multiple",official:"https://trace.tv/",detail:"Music television and entertainment"},
      {name:"Red Bull TV Music",region:"International",language:"Multiple",official:"https://www.redbull.com/int-en/live",detail:"Music performances and festival streams"},
      {name:"ARTE Concert",region:"Europe",language:"Multiple",official:"https://www.arte.tv/en/videos/culture-and-pop-culture/arte-concert/",detail:"Concerts and live music programmes"}
    ]
  };
  const labels = {world:"International HD",local:"Tanzanian TV",movies:"Movies",sports:"Sports",music:"Music TV"};
  let active = "world";
  let hls = null;
  let activeItem = null;
  let loadPromise = null;

  const safe = value => String(value || "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const isStream = item => Boolean(item.url);
  function loadHls() {
    if (window.Hls) return Promise.resolve(window.Hls);
    if (!loadPromise) loadPromise = new Promise((resolve,reject) => {
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js";
      script.onload = () => window.Hls ? resolve(window.Hls) : reject(new Error("HLS player library did not initialise"));
      script.onerror = () => reject(new Error("Could not load the HLS player library"));
      document.head.appendChild(script);
    });
    return loadPromise;
  }
  function setStatus(text) { root.querySelector("#tv-playing-label").textContent = text; }
  function destroyPlayer() {
    const video = root.querySelector("#tv-video");
    if (hls) { try { hls.destroy(); } catch (_) {} hls = null; }
    if (video) { video.pause(); video.removeAttribute("src"); video.load(); video.hidden = true; }
    root.querySelector("#tv-screen-placeholder").hidden = false;
    root.querySelector("#tv-official-link").hidden = true;
    root.querySelector("#tv-quality").innerHTML = '<option value="-1">Auto quality</option>';
    activeItem = null;
  }
  function stopPlayer() {
    destroyPlayer();
    root.querySelector("#tv-screen-title").textContent = "Choose a channel to watch";
    root.querySelector("#tv-screen-note").textContent = "Select an international broadcaster for in-page live playback. Streams adapt to your connection where the broadcaster provides multiple qualities.";
    setStatus("PLAYER STANDBY");
  }
  async function play(item) {
    if (!isStream(item)) {
      stopPlayer();
      root.querySelector("#tv-screen-title").textContent = item.name;
      root.querySelector("#tv-screen-note").textContent = item.detail || "This service is provided by its official website.";
      window.open(item.official, "_blank", "noopener,noreferrer");
      return;
    }
    stopPlayer();
    activeItem = item;
    root.querySelector("#tv-screen-placeholder").hidden = true;
    const video = root.querySelector("#tv-video");
    video.hidden = false;
    setStatus("CONNECTING · " + item.name.toUpperCase());
    root.querySelector("#tv-screen-title").textContent = item.name;
    root.querySelector("#tv-screen-note").textContent = "Connecting to the broadcaster's live feed…";
    try {
      const Hls = await loadHls();
      if (activeItem !== item) return;
      if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = item.url;
      } else if (Hls.isSupported()) {
        hls = new Hls({enableWorker:true, lowLatencyMode:true, capLevelToPlayerSize:true, maxBufferLength:30});
        hls.loadSource(item.url);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (activeItem !== item) return;
          const quality = root.querySelector("#tv-quality");
          quality.innerHTML = '<option value="-1">Auto quality</option>' + hls.levels.map((level,index) => '<option value="' + index + '">' + (level.height ? level.height + "p" : Math.round(level.bitrate/1000) + " kbps") + '</option>').join("");
          setStatus("LIVE FEED · " + item.name.toUpperCase());
          video.play().catch(() => setStatus("READY · PRESS PLAY"));
        });
        hls.on(Hls.Events.ERROR, (_,data) => {
          if (data.fatal) {
            setStatus("STREAM UNAVAILABLE");
            root.querySelector("#tv-screen-placeholder").hidden = false;
            root.querySelector("#tv-screen-title").textContent = item.name + " is temporarily unavailable";
            root.querySelector("#tv-screen-note").textContent = "The broadcaster may be offline, have changed its stream address, or restrict playback. Try another channel or open its official website.";
            destroyPlayer();
          }
        });
      } else {
        throw new Error("This browser does not support HLS playback.");
      }
      video.onplaying = () => setStatus("LIVE · " + item.name.toUpperCase());
      video.onerror = () => {
        if (activeItem !== item) return;
        setStatus("STREAM UNAVAILABLE");
        root.querySelector("#tv-screen-placeholder").hidden = false;
        root.querySelector("#tv-screen-title").textContent = item.name + " could not be played";
        root.querySelector("#tv-screen-note").textContent = "The stream may be offline or restricted. Use the official broadcaster link below or select another channel.";
      };
      root.querySelector("#tv-official-link").href = item.official;
      root.querySelector("#tv-official-link").hidden = false;
      if (video.src) video.play().catch(() => setStatus("READY · PRESS PLAY"));
    } catch (error) {
      setStatus("PLAYER ERROR");
      root.querySelector("#tv-screen-placeholder").hidden = false;
      root.querySelector("#tv-screen-title").textContent = "Unable to start live player";
      root.querySelector("#tv-screen-note").textContent = error.message || "Please try again.";
      root.querySelector("#tv-official-link").href = item.official;
      root.querySelector("#tv-official-link").hidden = false;
    }
  }
  root.innerHTML = `
    <div class="tv-intro"><div><span class="tv-live-indicator"></span><b>HI5TZ TV & ENTERTAINMENT</b><p>International live channels with direct HLS playback inside the Admin Control Room.</p></div><span class="tv-access-tag">ADMIN ACCESS</span></div>
    <div class="tv-tabs" role="tablist" aria-label="TV categories">${Object.entries(labels).map(([key,label])=>'<button type="button" class="tv-tab" role="tab" data-tv-tab="'+key+'" aria-selected="'+(key===active)+'">'+label+'</button>').join("")}</div>
    <div class="tv-viewer" id="tv-viewer">
      <div class="tv-screen-placeholder" id="tv-screen-placeholder"><div class="tv-screen-mark">HI5TZ <span>TV</span></div><b id="tv-screen-title">Choose a channel to watch</b><p id="tv-screen-note">Select an international broadcaster for in-page live playback.</p><a id="tv-official-link" class="tv-official-link" href="#" target="_blank" rel="noopener noreferrer" hidden>Open official broadcaster ↗</a></div>
      <video id="tv-video" controls playsinline preload="none" hidden></video>
    </div>
    <div class="tv-player-actions"><span id="tv-playing-label">PLAYER STANDBY</span><div class="tv-player-tools"><label class="tv-quality-label">QUALITY <select id="tv-quality"><option value="-1">Auto quality</option></select></label><button type="button" class="secondary" id="tv-stop">Stop</button></div></div>
    <div class="tv-channel-toolbar"><input id="tv-search" type="search" placeholder="Search channels…" aria-label="Search channels"><span id="tv-count" class="tv-count"></span></div>
    <div class="tv-category-heading"><div><span class="studio-kicker">CHANNELS & SERVICES</span><h3 id="tv-category-title">International HD</h3></div></div>
    <div class="tv-channel-grid" id="tv-channel-grid"></div>
    <p class="tv-legal-note">Live feeds connect directly to publicly accessible broadcaster stream endpoints; HI5TZ does not host, proxy, record or re-broadcast video. Channel availability, resolution and playback rights may vary by territory and broadcaster. HD is adaptive and depends on the source and your internet connection. Movies, sports and entertainment services open their official platforms.</p>`;

  function render() {
    const query = root.querySelector("#tv-search").value.trim().toLowerCase();
    const items = catalog[active].filter(item => [item.name,item.region,item.language,item.detail].join(" ").toLowerCase().includes(query));
    root.querySelectorAll("[data-tv-tab]").forEach(button => button.setAttribute("aria-selected",String(button.dataset.tvTab===active)));
    root.querySelector("#tv-category-title").textContent = labels[active];
    root.querySelector("#tv-count").textContent = items.length + " of " + catalog[active].length + " channels";
    root.querySelector("#tv-channel-grid").innerHTML = items.map(item => {
      const index = catalog[active].indexOf(item);
      return '<article class="tv-channel-card"><div class="tv-channel-top"><span class="tv-channel-number">'+String(index+1).padStart(2,"0")+'</span><span class="tv-source-label">'+(isStream(item)?"DIRECT HLS · "+safe(item.quality):"OFFICIAL PLATFORM")+'</span></div><h4>'+safe(item.name)+'</h4><p>'+safe(item.region)+" · "+safe(item.language)+'</p><button type="button" class="secondary tv-open" data-tv-open="'+index+'">'+(isStream(item)?"▶ Watch in Admin":"Open official service ↗")+'</button></article>';
    }).join("") || '<p class="muted">No channels match your search.</p>';
  }
  root.addEventListener("click", event => {
    const tab = event.target.closest("[data-tv-tab]");
    if (tab) { active=tab.dataset.tvTab; stopPlayer(); root.querySelector("#tv-search").value=""; render(); return; }
    const open = event.target.closest("[data-tv-open]");
    if (open) { const item=catalog[active][Number(open.dataset.tvOpen)]; if(item) play(item); }
    if (event.target.closest("#tv-stop")) stopPlayer();
  });
  root.querySelector("#tv-search").addEventListener("input",render);
  root.querySelector("#tv-quality").addEventListener("change",event => {
    if (hls) hls.currentLevel = Number(event.target.value);
  });
  render();
})();