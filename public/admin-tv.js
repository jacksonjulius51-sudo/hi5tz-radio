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
    <div class="tv-intro"><div><span class="tv-live-indicator"></span><b>HI5TZ TV & ENTERTAINMENT</b><p>Licensed channels for Tanzania and the USA, played inside the HI5TZ TV player.</p></div><span class="tv-access-tag">ADMIN ACCESS</span></div>
    <div class="tv-tabs" role="tablist" aria-label="TV categories">${Object.entries(labels).map(([key,label])=>'<button type="button" class="tv-tab" role="tab" data-tv-tab="'+key+'" aria-selected="'+(key===active)+'">'+label+'</button>').join("")}</div>
    <div class="tv-viewer" id="tv-viewer"><div class="tv-screen-placeholder" id="tv-screen-placeholder"><div class="tv-screen-mark">HI5TZ <span>TV</span></div><b id="tv-screen-title">Choose a channel to watch</b><p id="tv-screen-note">Only approved, licensed and verified channels will appear here.</p></div><video id="tv-video" controls playsinline preload="none" hidden></video></div>
    <div class="tv-player-actions"><span id="tv-playing-label">PLAYER STANDBY</span><div class="tv-player-tools"><label class="tv-quality-label">QUALITY <select id="tv-quality"><option value="-1">Auto quality</option></select></label><button type="button" class="secondary" id="tv-stop">Stop</button></div></div>
    <div class="tv-channel-toolbar"><input id="tv-search" type="search" placeholder="Search channels and films…" aria-label="Search channels and films"><span id="tv-count" class="tv-count"></span></div>
    <div class="tv-category-heading"><div><span class="studio-kicker">PLAYABLE CHANNELS</span><h3 id="tv-category-title">International HD</h3></div></div>
    <div class="tv-channel-grid" id="tv-channel-grid"></div>
    <p class="tv-legal-note">HI5TZ only publishes feeds covered by written distribution rights and verified in both Tanzania and the USA. Public URLs and consumer subscriptions are not redistribution licences.</p>`;
  // Administrator-only channel intake and approval workspace.
  root.insertAdjacentHTML("beforeend", `
    <section class="tv-admin-manager" aria-labelledby="tv-admin-heading">
      <div class="tv-manager-heading"><div><span class="studio-kicker">CHANNEL OPERATIONS</span><h3 id="tv-admin-heading">Channel management</h3><p class="muted">Add a channel as a private draft, record real playback tests in both territories, then approve it for viewers.</p></div><button type="button" class="secondary" id="tv-manager-refresh">Refresh list</button></div>
      <form id="tv-channel-form" class="tv-channel-form">
        <label>Channel name<input name="name" maxlength="100" required placeholder="e.g. HI5TZ Sports"></label>
        <label>Category<select name="category" required><option value="sports">Sports</option><option value="movies">Movies</option><option value="entertainment">Entertainment</option><option value="news">News</option><option value="kids">Kids & Family</option><option value="documentary">Documentaries</option><option value="music">Music</option><option value="african">African & Swahili</option></select></label>
        <label>Language<input name="language" maxlength="60" required placeholder="e.g. English, Swahili"></label>
        <label>Stream URL (HTTPS)<input name="streamUrl" type="url" required placeholder="https://broadcaster.example/live.m3u8"></label>
        <label>Rights holder<input name="rightsHolder" maxlength="160" required placeholder="Legal broadcaster / distributor"></label>
        <label>HI5TZ licensee<input name="licensee" maxlength="160" required placeholder="Name of licensed entity"></label>
        <label class="tv-form-wide">Written distribution-rights evidence (HTTPS)<input name="licenseEvidence" type="url" required placeholder="https://.../distribution-agreement-or-rights-letter"></label>
        <label>Quality label<input name="quality" maxlength="40" value="Adaptive"></label>
        <p class="tv-form-wide tv-manager-warning">New channels stay hidden from viewers until written rights are documented and playback is tested successfully in Tanzania and the USA. A link alone is not proof of redistribution rights.</p>
        <div class="tv-form-wide"><button class="primary" type="submit">Save channel as draft</button><span id="tv-form-status" class="tool-status" role="status"></span></div>
      </form>
      <div class="tv-manager-list-head"><b>Saved channel submissions</b><span id="tv-manager-count" class="muted">Loading…</span></div>
      <div id="tv-manager-list" class="tv-manager-list"><p class="muted">Loading submissions…</p></div>
    </section>`);
  const managerApi=async(url,options={})=>{
    const response=await fetch(url,{credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json",...(options.headers||{})},...options});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.error||"Channel management request failed.");
    return data;
  };
  const managerEsc=value=>safe(value);
  async function loadManager(){
    const list=root.querySelector("#tv-manager-list");
    try{
      const data=await managerApi("/api/admin/tv/catalog");
      const entries=(data.categories||[]).flatMap(group=>(group.channels||[]).map(item=>({...item,category:group.id})));
      root.querySelector("#tv-manager-count").textContent=entries.length+" submissions · "+entries.filter(x=>x.status==="approved").length+" published";
      list.innerHTML=entries.length?entries.map(item=>{
        const checks=["TZ","US"].map(region=>{
          const check=item.playbackChecks?.[region]||{};
          return '<div class="tv-review-region"><b>'+region+'</b><span class="tv-review-status">'+managerEsc(check.status||"pending")+'</span><input type="url" data-evidence="'+region+'" placeholder="'+region+' test evidence URL" aria-label="'+region+' playback evidence URL"><select data-result="'+region+'" aria-label="'+region+' playback result"><option value="passed">Passed</option><option value="failed">Failed</option></select><button type="button" class="secondary tv-record-check" data-region="'+region+'" data-id="'+managerEsc(item.id)+'">Record test</button></div>';
        }).join("");
        return '<article class="tv-review-card" data-channel="'+managerEsc(item.id)+'"><div class="tv-review-title"><span><b>'+managerEsc(item.name)+'</b><small>'+managerEsc(item.category)+' · '+managerEsc(item.language)+' · '+managerEsc(item.status)+'</small></span><a href="'+managerEsc(item.streamUrl)+'" target="_blank" rel="noopener">Open stream ↗</a></div><div class="tv-review-meta">Rights holder: '+managerEsc(item.rightsHolder)+' · Licensee: '+managerEsc(item.licensee)+'</div><a class="tv-evidence-link" href="'+managerEsc(item.licenseEvidence)+'" target="_blank" rel="noopener">View rights evidence ↗</a><div class="tv-review-checks">'+checks+'</div><div class="tv-review-actions"><button type="button" class="primary tv-approve" data-id="'+managerEsc(item.id)+'" '+(item.status==="approved"?"disabled":"")+'>Approve & publish</button><button type="button" class="secondary tv-delete" data-id="'+managerEsc(item.id)+'">Delete submission</button></div></article>';
      }).join(""):'<div class="tv-empty-state"><b>No channel submissions yet.</b><p>Add a licensed channel above to begin the review process.</p></div>';
    }catch(error){list.innerHTML='<p class="muted">'+managerEsc(error.message)+' Sign in with the station administrator account to manage channels.</p>';root.querySelector("#tv-manager-count").textContent="Sign-in required";}
  }
  root.querySelector("#tv-channel-form").addEventListener("submit",async event=>{
    event.preventDefault();const form=event.currentTarget,button=form.querySelector('button[type="submit"]'),status=root.querySelector("#tv-form-status");
    const body=Object.fromEntries(new FormData(form).entries());button.disabled=true;status.textContent="Saving draft…";
    try{const result=await managerApi("/api/admin/tv/channels",{method:"POST",body:JSON.stringify(body)});status.textContent=result.message;form.reset();form.elements.quality.value="Adaptive";await loadManager();}
    catch(error){status.textContent=error.message;}finally{button.disabled=false;}
  });
  root.querySelector("#tv-manager-refresh").addEventListener("click",loadManager);
  root.querySelector("#tv-manager-list").addEventListener("click",async event=>{
    const card=event.target.closest("[data-channel]");if(!card)return;
    const id=card.dataset.channel;
    const check=event.target.closest(".tv-record-check");
    if(check){
      const region=check.dataset.region,evidenceUrl=card.querySelector('[data-evidence="'+region+'"]').value.trim(),result=card.querySelector('[data-result="'+region+'"]').value;
      if(!evidenceUrl)return alert("Add an HTTPS link to the actual "+region+" playback test evidence first.");
      check.disabled=true;
      try{await managerApi("/api/admin/tv/channels/"+encodeURIComponent(id)+"/check",{method:"PUT",body:JSON.stringify({region,result,evidenceUrl,note:"Manually tested by station administrator"})});await loadManager();}
      catch(error){alert(error.message);check.disabled=false;}return;
    }
    const approve=event.target.closest(".tv-approve");
    if(approve){approve.disabled=true;try{const result=await managerApi("/api/admin/tv/channels/"+encodeURIComponent(id)+"/approve",{method:"PUT",body:"{}"});alert(result.message);await loadManager();}catch(error){alert(error.message);approve.disabled=false;}return;}
    const del=event.target.closest(".tv-delete");
    if(del){if(!confirm("Delete this channel submission?"))return;del.disabled=true;try{await managerApi("/api/admin/tv/channels/"+encodeURIComponent(id),{method:"DELETE"});await loadManager();}catch(error){alert(error.message);del.disabled=false;}}
  });
  loadManager();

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