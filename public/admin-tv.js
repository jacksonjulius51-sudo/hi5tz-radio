(() => {
  "use strict";
  const root = document.getElementById("hi5tz-tv-content");
  if (!root || root.dataset.ready === "1") return;
  root.dataset.ready = "1";

  // Catalogue entries are loaded from tv-catalog.json and filtered by strict rights checks.
  const catalog = {sports:[],movies:[],entertainment:[],news:[],kids:[],documentary:[],music:[],african:[]};
  const labels = {sports:"Sports",movies:"Movies",entertainment:"Entertainment",news:"News",kids:"Kids & Family",documentary:"Documentaries",music:"Music",african:"African & Swahili"};
  const isLicensedAndVerified = item => {
    if (!item || item.status !== "approved" || item.rightsStatus !== "licensed") return false;
    if (!item.licenseEvidence || !item.licensee || !item.rightsHolder || !/^https:\/\//i.test(item.streamUrl || "")) return false;
    return ["TZ","US"].every(code => item.territories?.includes(code) &&
      item.playbackChecks?.[code]?.status === "passed" && item.playbackChecks?.[code]?.verifiedAt);
  };
  let active="sports", hls=null, activeItem=null, loadPromise=null, generation=0;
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
    root.querySelector("#tv-screen-note").textContent="Only channels licensed and playback-verified for Tanzania and the USA appear here.";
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
    root.querySelector("#tv-screen-note").textContent="Connecting to the licensed broadcaster feed…";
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
    <p class="tv-legal-note">Video plays directly from each listed HI5TZ only publishes feeds covered by written distribution rights and verified in both Tanzania and the USA. Public URLs and consumer subscriptions are not redistribution licences.</p>`;
  function render(){
    const query=root.querySelector("#tv-search").value.trim().toLowerCase();
    const items=(catalog[active] || []).filter(item=>isLicensedAndVerified(item) && [item.name,item.region,item.language,item.quality].join(" ").toLowerCase().includes(query));
    root.querySelectorAll("[data-tv-tab]").forEach(button=>button.setAttribute("aria-selected",String(button.dataset.tvTab===active)));
    root.querySelector("#tv-category-title").textContent=labels[active];
    root.querySelector("#tv-count").textContent=items.length+" approved channels";
    root.querySelector("#tv-channel-grid").innerHTML=items.map(item=>{
      const index=catalog[active].indexOf(item);
      return '<article class="tv-channel-card"><div class="tv-channel-top"><span class="tv-channel-number">'+String(index+1).padStart(2,"0")+'</span><span class="tv-source-label">'+safe(item.quality)+'</span></div><h4>'+safe(item.name)+'</h4><p>'+safe(item.region)+" · "+safe(item.language)+'</p><button type="button" class="secondary tv-open" data-tv-open="'+index+'">▶ Play in Admin TV</button></article>';
    }).join("")||'<p class="muted">No licensed and verified channels are available in this category yet.</p>';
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
  fetch("/tv-catalog.json?v=1", {cache:"no-store"})
    .then(response => { if (!response.ok) throw new Error("Catalogue unavailable"); return response.json(); })
    .then(data => {
      for (const category of (data.categories || [])) {
        if (Object.prototype.hasOwnProperty.call(catalog, category.id) && Array.isArray(category.channels)) {
          catalog[category.id] = category.channels.filter(isLicensedAndVerified).map(item => ({
            ...item, url:item.streamUrl, region:(item.territories || []).join(" / "), language:item.language || "Multiple", quality:item.quality || "Adaptive"
          }));
        }
      }
      render();
      const total=Object.values(catalog).reduce((sum,items)=>sum+items.length,0);
      const intro=root.querySelector(".tv-intro p");
      if(intro) intro.textContent=total+" licensed channels approved for Tanzania and the USA · Target 300+";
      const heading=root.querySelector(".tv-category-heading .studio-kicker");
      if(heading) heading.textContent="RIGHTS-CLEARED CHANNELS";
    })
    .catch(() => {
      root.querySelector("#tv-channel-grid").innerHTML='<p class="muted">The licensed channel catalogue could not be loaded. No public fallback streams are displayed.</p>';
      root.querySelector("#tv-count").textContent="Catalogue unavailable";
    });
  render();
})();