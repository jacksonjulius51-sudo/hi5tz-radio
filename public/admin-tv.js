(() => {
  "use strict";
  const root = document.getElementById("hi5tz-tv-content");
  if (!root || root.dataset.ready === "1") return;
  root.dataset.ready = "1";

  // Browser-playable public streams. HI5TZ does not host, proxy, record or re-broadcast them.
  const catalog = {
    world: [
      {name:"DW English",region:"Germany",language:"English",quality:"Adaptive HD",url:"https://dwamdstream102.akamaized.net/hls/live/2015525/dwstream102/index.m3u8"},
      {name:"DW Arabic",region:"Germany",language:"Arabic",quality:"Adaptive HD",url:"https://dwamdstream103.akamaized.net/hls/live/2015526/dwstream103/index.m3u8"},
      {name:"Al Jazeera English",region:"Qatar",language:"English",quality:"Adaptive HD",url:"https://live-hls-apps-aje-fa.getaj.net/AJE/index.m3u8"},
      {name:"Al Jazeera Arabic",region:"Qatar",language:"Arabic",quality:"Adaptive HD",url:"https://live-hls-web-aja.getaj.net/AJA/index.m3u8"},
      {name:"CGTN English",region:"China",language:"English",quality:"Adaptive HD",url:"https://news.cgtn.com/resource/live/english/cgtn-news.m3u8"},
      {name:"CGTN Arabic",region:"China",language:"Arabic",quality:"Adaptive HD",url:"https://news.cgtn.com/resource/live/arabic/cgtn-a.m3u8"}
    ],
    local: [
      {name:"TBC1",region:"Tanzania",language:"Swahili",quality:"Up to 1080p",url:"https://stream-134630.castr.net/5fe35eae8c53540cab83659a/live_67aeec90584911f1ab60174d68f7c06e/index.fmp4.m3u8"},
      {name:"TBC1 · Backup feed",region:"Tanzania",language:"Swahili",quality:"Adaptive",url:"https://tbc.maintek.co/LiveApp/streams/YF43nTzH0duMyUA2130641323343587.m3u8"},
      {name:"TBC2",region:"Tanzania",language:"Swahili",quality:"Up to 1080p",url:"https://stream-134630.castr.net/5fe35eae8c53540cab83659a/live_44ed95e05b6d11f18d5d85805abbdd6f/index.m3u8"},
      {name:"Tanzania Safari Channel",region:"Tanzania",language:"Swahili / English",quality:"1080p",url:"https://stream-134630.castr.net/5fe35eae8c53540cab83659a/live_12bb7dc0590211f1951119e8afeb4224/index.m3u8"}
    ],
    movies: [
      {name:"Duck and Cover (1951)",region:"Public-domain archive",language:"English",quality:"MP4",type:"file",url:"https://archive.org/download/ArcherProductionsInc/DuckandC1951.mp4"},
      {name:"Big Buck Bunny",region:"Blender open movie",language:"No dialogue",quality:"MP4",type:"file",url:"https://download.blender.org/peach/bigbuckbunny_movies/BigBuckBunny_320x180.mp4"},
      {name:"Sintel · Blender Open Movie",region:"Blender open movie",language:"English",quality:"MP4",type:"file",url:"https://download.blender.org/durian/movies/sintel-2048-stereo.mp4"}
    ],
    sports: [
      {name:"Red Bull TV",region:"International",language:"Multiple",quality:"Adaptive HD",url:"https://rbmn-live.akamaized.net/hls/live/590964/BoRB-AT/master.m3u8"},
      {name:"FIFA+ English",region:"International",language:"English",quality:"Adaptive",url:"https://a62dad94.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/UmFrdXRlblRWLWV1X0ZJRkFQbHVzRW5nbGlzaF9ITFM/playlist.m3u8"},
      {name:"FIFA+ Women",region:"International",language:"English",quality:"Adaptive",url:"https://cffda8ff.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/U2Ftc3VuZy1nYl9GSUZBUGx1c3dvbWVuX0hMUw/playlist.m3u8"},
      {name:"FUEL TV",region:"International",language:"English",quality:"Adaptive HD",url:"https://amg01074-fueltv-fueltvemeaen-rakuten-b6j62.amagi.tv/hls/amagi_hls_data_rakutenAA-fueltvemeaen/CDN/master.m3u8"},
      {name:"DF1",region:"Germany",language:"German",quality:"Adaptive HD",url:"https://dbjwcot8t7nyd.cloudfront.net/out/v1/9d068a9428444b458324ad77b5a0a4b8/index.m3u8"}
    ],
    music: [
      {name:"DELUXE MUSIC",region:"Germany",language:"Music",quality:"Adaptive HD",url:"https://sdn-global-live-streaming-packager-cache.3qsdn.com/13456/13456_264_live.m3u8"},
      {name:"DELUXE MUSIC Dance",region:"Germany",language:"Dance",quality:"Adaptive HD",url:"https://sdn-global-live-streaming-packager-cache.3qsdn.com/64733/64733_264_live.m3u8"},
      {name:"DELUXE MUSIC Rap",region:"Germany",language:"Hip-hop / Rap",quality:"Adaptive HD",url:"https://sdn-global-live-streaming-packager-cache.3qsdn.com/65183/65183_264_live.m3u8"},
      {name:"DELUXE MUSIC Flashback",region:"Germany",language:"Classic hits",quality:"Adaptive HD",url:"https://sdn-global-live-streaming-packager-cache.3qsdn.com/65185/65185_264_live.m3u8"},
      {name:"FOLX Music Television",region:"Europe",language:"Music",quality:"Adaptive HD",url:"https://cdne.folxplay.tv/folx-trz/streams/ch-4/master.m3u8"},
      {name:"One 1 Music TV",region:"Europe",language:"Music",quality:"Adaptive HD",url:"https://cdne.folxplay.tv/fxt/streams/ch-3/master.m3u8"}
    ]
  };
  const labels = {world:"International HD",local:"Tanzanian TV",movies:"Movies",sports:"Sports",music:"Music TV"};
  let active="world", hls=null, activeItem=null, loadPromise=null, generation=0;
  const safe = value => String(value || "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  function loadHls(){
    if(window.Hls) return Promise.resolve(window.Hls);
    if(!loadPromise) loadPromise=new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      script.src="https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js";
      script.onload=()=>window.Hls?resolve(window.Hls):reject(new Error("HLS player could not initialise"));
      script.onerror=()=>reject(new Error("Could not load the HLS player"));
      document.head.appendChild(script);
    });
    return loadPromise;
  }
  function status(value){root.querySelector("#tv-playing-label").textContent=value;}
  function reset(){
    generation++;
    const video=root.querySelector("#tv-video");
    if(hls){try{hls.destroy();}catch(_){}hls=null;}
    video.pause();video.removeAttribute("src");video.load();video.hidden=true;
    root.querySelector("#tv-screen-placeholder").hidden=false;
    root.querySelector("#tv-quality").innerHTML='<option value="-1">Auto quality</option>';
    activeItem=null;
  }
  function stop(){
    reset();
    root.querySelector("#tv-screen-title").textContent="Choose a channel to watch";
    root.querySelector("#tv-screen-note").textContent="Every listed channel and film plays in this screen. Select a card below to start.";
    status("PLAYER STANDBY");
  }
  async function play(item){
    stop();
    activeItem=item;
    const run=generation;
    const video=root.querySelector("#tv-video");
    root.querySelector("#tv-screen-placeholder").hidden=true;
    video.hidden=false;
    root.querySelector("#tv-screen-title").textContent=item.name;
    root.querySelector("#tv-screen-note").textContent="Connecting directly to the public stream…";
    status("CONNECTING · "+item.name.toUpperCase());
    video.onplaying=()=>{if(run===generation)status("PLAYING · "+item.name.toUpperCase());};
    video.onerror=()=>{
      if(run!==generation)return;
      video.hidden=true;
      root.querySelector("#tv-screen-placeholder").hidden=false;
      root.querySelector("#tv-screen-title").textContent=item.name+" is unavailable right now";
      root.querySelector("#tv-screen-note").textContent="The source may be offline, geo-restricted, or may have changed its stream address. Try another channel or its backup feed.";
      status("SOURCE UNAVAILABLE");
    };
    try{
      if(item.type==="file"){
        video.src=item.url;
        video.play().catch(()=>status("READY · PRESS PLAY"));
        root.querySelector("#tv-quality").innerHTML='<option value="-1">Original quality</option>';
        return;
      }
      const Hls=await loadHls();
      if(run!==generation)return;
      if(video.canPlayType("application/vnd.apple.mpegurl")){
        video.src=item.url;
        video.play().catch(()=>status("READY · PRESS PLAY"));
      }else if(Hls.isSupported()){
        hls=new Hls({enableWorker:true,lowLatencyMode:true,capLevelToPlayerSize:true,maxBufferLength:30});
        hls.loadSource(item.url);hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED,()=>{
          if(run!==generation)return;
          root.querySelector("#tv-quality").innerHTML='<option value="-1">Auto quality</option>'+hls.levels.map((level,index)=>'<option value="'+index+'">'+(level.height?level.height+"p":Math.round(level.bitrate/1000)+" kbps")+'</option>').join("");
          status("STREAM READY · "+item.name.toUpperCase());
          video.play().catch(()=>status("READY · PRESS PLAY"));
        });
        hls.on(Hls.Events.ERROR,(_,data)=>{
          if(run!==generation||!data.fatal)return;
          hls.destroy();hls=null;video.hidden=true;
          root.querySelector("#tv-screen-placeholder").hidden=false;
          root.querySelector("#tv-screen-title").textContent=item.name+" is unavailable right now";
          root.querySelector("#tv-screen-note").textContent="The broadcaster's stream may be offline or restricted in this region. Try another channel or backup feed.";
          status("SOURCE UNAVAILABLE");
        });
      }else throw new Error("This browser does not support HLS playback.");
    }catch(error){
      if(run!==generation)return;
      video.hidden=true;root.querySelector("#tv-screen-placeholder").hidden=false;
      root.querySelector("#tv-screen-title").textContent="Unable to play "+item.name;
      root.querySelector("#tv-screen-note").textContent=error.message||"Please try another source.";
      status("PLAYER ERROR");
    }
  }
  root.innerHTML=`
    <div class="tv-intro"><div><span class="tv-live-indicator"></span><b>HI5TZ TV & ENTERTAINMENT</b><p>All channels and films play directly inside this Admin TV player.</p></div><span class="tv-access-tag">ADMIN ACCESS</span></div>
    <div class="tv-tabs" role="tablist" aria-label="TV categories">${Object.entries(labels).map(([key,label])=>'<button type="button" class="tv-tab" role="tab" data-tv-tab="'+key+'" aria-selected="'+(key===active)+'">'+label+'</button>').join("")}</div>
    <div class="tv-viewer" id="tv-viewer"><div class="tv-screen-placeholder" id="tv-screen-placeholder"><div class="tv-screen-mark">HI5TZ <span>TV</span></div><b id="tv-screen-title">Choose a channel to watch</b><p id="tv-screen-note">Every listed channel and film plays in this screen. Select a card below to start.</p></div><video id="tv-video" controls playsinline preload="none" hidden></video></div>
    <div class="tv-player-actions"><span id="tv-playing-label">PLAYER STANDBY</span><div class="tv-player-tools"><label class="tv-quality-label">QUALITY <select id="tv-quality"><option value="-1">Auto quality</option></select></label><button type="button" class="secondary" id="tv-stop">Stop</button></div></div>
    <div class="tv-channel-toolbar"><input id="tv-search" type="search" placeholder="Search channels and films…" aria-label="Search channels and films"><span id="tv-count" class="tv-count"></span></div>
    <div class="tv-category-heading"><div><span class="studio-kicker">PLAYABLE CHANNELS</span><h3 id="tv-category-title">International HD</h3></div></div>
    <div class="tv-channel-grid" id="tv-channel-grid"></div>
    <p class="tv-legal-note">Video plays directly from each listed public stream or film host; HI5TZ does not host, proxy, record or re-broadcast it. Channel availability, rights and regional access are controlled by the source. HD quality depends on the broadcaster and your internet connection. Subscription-only channels are not included.</p>`;
  function render(){
    const query=root.querySelector("#tv-search").value.trim().toLowerCase();
    const items=catalog[active].filter(item=>[item.name,item.region,item.language,item.quality].join(" ").toLowerCase().includes(query));
    root.querySelectorAll("[data-tv-tab]").forEach(button=>button.setAttribute("aria-selected",String(button.dataset.tvTab===active)));
    root.querySelector("#tv-category-title").textContent=labels[active];
    root.querySelector("#tv-count").textContent=items.length+" playable titles";
    root.querySelector("#tv-channel-grid").innerHTML=items.map(item=>{
      const index=catalog[active].indexOf(item);
      return '<article class="tv-channel-card"><div class="tv-channel-top"><span class="tv-channel-number">'+String(index+1).padStart(2,"0")+'</span><span class="tv-source-label">'+safe(item.quality)+'</span></div><h4>'+safe(item.name)+'</h4><p>'+safe(item.region)+" · "+safe(item.language)+'</p><button type="button" class="secondary tv-open" data-tv-open="'+index+'">▶ Play in Admin TV</button></article>';
    }).join("")||'<p class="muted">No channels match your search.</p>';
  }
  root.addEventListener("click",event=>{
    const tab=event.target.closest("[data-tv-tab]");
    if(tab){active=tab.dataset.tvTab;stop();root.querySelector("#tv-search").value="";render();return;}
    const open=event.target.closest("[data-tv-open]");
    if(open){const item=catalog[active][Number(open.dataset.tvOpen)];if(item)play(item);}
    if(event.target.closest("#tv-stop"))stop();
  });
  root.querySelector("#tv-search").addEventListener("input",render);
  root.querySelector("#tv-quality").addEventListener("change",event=>{if(hls)hls.currentLevel=Number(event.target.value);});
  render();
})();