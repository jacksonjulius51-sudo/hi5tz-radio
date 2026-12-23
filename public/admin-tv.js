(() => {
  "use strict";
  const root = document.getElementById("hi5tz-tv-content");
  if (!root || root.dataset.ready === "1") return;
  root.dataset.ready = "1";

  const catalog = {
    local: [
      {name:"ITV Tanzania",detail:"Tanzanian broadcaster · live availability varies",source:"https://getskywall.app/tv/tanzania/"},
      {name:"Hope Channel Tanzania",detail:"Tanzania · broadcaster-published stream directory",source:"https://getskywall.app/tv/tanzania/"},
      {name:"Arise and Shine TV",detail:"Tanzania · broadcaster-published stream directory",source:"https://getskywall.app/tv/tanzania/"},
      {name:"More Tanzanian channels",detail:"Browse available broadcaster-published live streams",source:"https://getskywall.app/tv/tanzania/"}
    ],
    world: [
      {name:"BBC News",detail:"International news · official live page",source:"https://www.bbc.com/news"},
      {name:"DW",detail:"International news · official live TV",source:"https://www.dw.com/en/live-tv/s-100825"},
      {name:"Al Jazeera",detail:"International news · official live page",source:"https://www.aljazeera.com/live"}
    ],
    movies: [
      {name:"Plex",detail:"Free, ad-supported movies and TV where available",source:"https://www.plex.tv/watch-free/"},
      {name:"Pluto TV",detail:"Free movies and themed channels · regional availability varies",source:"https://pluto.tv/"},
      {name:"YouTube Movies",detail:"Official movie catalogue · availability and pricing vary",source:"https://www.youtube.com/movies"}
    ],
    sports: [
      {name:"FIFA+",detail:"Official football video, highlights and selected live events",source:"https://www.plus.fifa.com/"},
      {name:"Olympics",detail:"Official Olympic video and live-event coverage where available",source:"https://olympics.com/en/live"},
      {name:"Red Bull TV",detail:"Action sports and live events · schedule varies",source:"https://www.redbull.com/int-en/live"}
    ],
    music: [
      {name:"Red Bull TV",detail:"Music performances, festivals and live events",source:"https://www.redbull.com/int-en/live"},
      {name:"YouTube Music",detail:"Music video channels and live performances",source:"https://music.youtube.com/"},
      {name:"Trace",detail:"Music television and entertainment · access varies",source:"https://trace.tv/"}
    ]
  };
  const labels = {local:"Tanzanian TV",world:"International",movies:"Movies",sports:"Sports",music:"Music TV"};
  let active = "local";
  const safe = value => String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  root.innerHTML = `
    <div class="tv-intro"><div><span class="tv-live-indicator"></span><b>HI5TZ TV & ENTERTAINMENT</b><p>Browse official broadcaster and licensed streaming services from one place.</p></div><span class="tv-access-tag">ADMIN ACCESS</span></div>
    <div class="tv-tabs" role="tablist" aria-label="TV categories">
      ${Object.entries(labels).map(([key,label])=>`<button type="button" class="tv-tab" role="tab" data-tv-tab="${key}" aria-selected="${key===active}">${label}</button>`).join("")}
    </div>
    <div class="tv-viewer" aria-live="polite">
      <div class="tv-screen-mark">HI5TZ <span>TV</span></div>
      <div class="tv-screen-copy"><b id="tv-screen-title">Choose a channel or service</b><p id="tv-screen-note">The official provider will open in a new tab. Some services may require an account, subscription or regional access.</p></div>
    </div>
    <div class="tv-category-heading"><div><span class="studio-kicker">CHANNEL DIRECTORY</span><h3 id="tv-category-title">Tanzanian TV</h3></div><span id="tv-count" class="tv-count"></span></div>
    <div class="tv-channel-grid" id="tv-channel-grid"></div>
    <p class="tv-legal-note">HI5TZ Radio does not host or retransmit these programmes. Streams, subscriptions, adverts and availability are controlled by each rights holder. Use only content you are authorized to access.</p>`;

  function render() {
    root.querySelectorAll("[data-tv-tab]").forEach(button => {
      button.setAttribute("aria-selected", String(button.dataset.tvTab === active));
    });
    root.querySelector("#tv-category-title").textContent = labels[active];
    root.querySelector("#tv-count").textContent = catalog[active].length + " services";
    root.querySelector("#tv-channel-grid").innerHTML = catalog[active].map((item,index) => `
      <article class="tv-channel-card">
        <div class="tv-channel-top"><span class="tv-channel-number">${String(index+1).padStart(2,"0")}</span><span class="tv-source-label">OFFICIAL SOURCE</span></div>
        <h4>${safe(item.name)}</h4><p>${safe(item.detail)}</p>
        <button type="button" class="secondary tv-open" data-tv-open="${index}">Open provider ↗</button>
      </article>`).join("");
  }
  root.addEventListener("click", event => {
    const tab = event.target.closest("[data-tv-tab]");
    if (tab) { active = tab.dataset.tvTab; render(); return; }
    const open = event.target.closest("[data-tv-open]");
    if (open) {
      const item = catalog[active][Number(open.dataset.tvOpen)];
      if (!item) return;
      root.querySelector("#tv-screen-title").textContent = item.name;
      root.querySelector("#tv-screen-note").textContent = "Opening the official provider in a new tab. " + item.detail + ".";
      window.open(item.source, "_blank", "noopener,noreferrer");
    }
  });
  render();
})();