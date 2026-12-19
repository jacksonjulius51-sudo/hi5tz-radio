const $=s=>document.querySelector(s);

const esc=s=>String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

let audienceMap;
const renderWorldMap = countries => {
  const mapElement=$("#world-map");
  if(!mapElement || !window.L) {
    if(mapElement) mapElement.innerHTML='<p class="hint">The map library could not load. Please refresh the admin page.</p>';
    return;
  }
  const locations={
    TZ:[-6,39],KE:[0,38],UG:[1.3,32.3],RW:[-2,29.9],BI:[-3.5,29.9],CD:[-3,23],ZM:[-13,28],MW:[-13.5,34],ZA:[-29,25],
    NG:[9,8],GH:[7.9,-1],ET:[9,40],EG:[26,30],SA:[24,45],GB:[54,-2],US:[39,-98],CA:[56,-106],BR:[-10,-52],
    IN:[22,78],CN:[35,104],JP:[37,138],AU:[-25,134],DE:[51,10],FR:[46,2],NL:[52,5],AE:[24,54],
    TR:[39,35],PK:[30,69],BD:[24,90],ID:[-2,118],PH:[12,122],MX:[23,-102],ES:[40,-4],IT:[42,12],
    RU:[60,90],SE:[62,15],NO:[62,10],NZ:[-41,172],AR:[-34,-64],CL:[-33,-71],MA:[32,-7],SN:[14,-14],
    CM:[6,12],MZ:[-18,35],ZW:[-19,30],AO:[-12,18],SD:[13,30],SO:[5,46],QA:[25,51],SG:[1.3,104],
    UG:[1.3,32],AT:[47.5,14.5],BE:[50.5,4.5],CH:[47,8],PL:[52,19],PT:[39.5,-8],GR:[39,22],IE:[53,-8],
    DK:[56,10],FI:[64,26],UA:[49,32],RO:[46,25],CZ:[49.8,15.5],HU:[47,19],IL:[31.5,35],JO:[31,36],
    IQ:[33,44],IR:[32,53],TH:[15,101],VN:[16,108],MY:[4,102],KR:[36,128],LK:[7,81],NP:[28,84],
    LY:[27,17],TN:[34,9],DZ:[28,3],CI:[7.5,-5.5],ML:[17,-4],NE:[17,8],BF:[12,-2],TG:[8,1],
    BJ:[9.5,2.3],LR:[6.5,-9.5],SL:[8.5,-11.5],GM:[13.5,-16.5],ER:[15,39],SS:[7,30],CF:[7,21],
    GA:[-1,11.7],GQ:[1.5,10.5],CG:[-1,15],BW:[-22,24],NA:[-22,17],LS:[-29.5,28.2],SZ:[-26.5,31.5],
    MG:[-19,47],MU:[-20,57.5],SC:[-4.6,55.5],IS:[65,-19],CU:[21,-79],CO:[4,-72],PE:[-10,-76],
    VE:[8,-66],EC:[-1.5,-78],UY:[-33,-56],PY:[-23,-58],BO:[-17,-65],CR:[10,-84],PA:[9,-80],
    DO:[19,-70],JM:[18,-77],HT:[19,-72],GT:[15,-90],HN:[15,-86],SV:[13.8,-89],NI:[13,-85],
    KZ:[48,68],UZ:[41,64],AF:[33,66],MN:[46,103],MM:[21,96],KH:[13,105],LA:[19,103],BN:[4.5,114],
    PG:[-6,147],FJ:[-17.7,178],VU:[-16,167],SB:[-9,160]
  };
  if(!audienceMap){
    mapElement.innerHTML="";
    audienceMap=L.map(mapElement,{scrollWheelZoom:false,minZoom:2}).setView([15,10],2);
    L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",{
      maxZoom:8,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a>'
    }).addTo(audienceMap);
  }
  if(audienceMap.listenerLayer) audienceMap.removeLayer(audienceMap.listenerLayer);
  const layer=L.layerGroup();
  const names=new Intl.DisplayNames(["en"],{type:"region"});
  let mapped=0;
  Object.entries(countries||{}).forEach(([code,count])=>{
    if(!locations[code] || !(count>0)) return;
    const [lat,lon]=locations[code], name=names.of(code)||code;
    const marker=L.marker([lat,lon],{
      icon:L.divIcon({
        className:"listener-map-marker",
        html:'<span class="listener-map-count">'+Number(count).toLocaleString()+'</span>',
        iconSize:[Math.max(34,Math.min(62,28+String(count).length*8)),30],
        iconAnchor:[Math.max(17,Math.min(31,14+String(count).length*4)),15]
      })
    }).bindPopup("<strong>"+esc(name)+"</strong><br>"+Number(count).toLocaleString()+" recorded visits");
    marker.bindTooltip(name+" · "+Number(count).toLocaleString()+" visits",{direction:"top"});
    marker.addTo(layer);mapped++;
  });
  layer.addTo(audienceMap);audienceMap.listenerLayer=layer;
  setTimeout(()=>audienceMap.invalidateSize(),100);
  const summary=$("#map-summary");
  const known=Object.values(countries||{}).reduce((n,v)=>n+(Number(v)||0),0);
  if(summary) summary.textContent=mapped+" listener countries marked · "+known.toLocaleString()+" recorded visits across all reported countries. Zoom and drag to explore.";
};
async function api(url,options={}){const r=await fetch(url,{...options,headers:{"Content-Type":"application/json",...(options.headers||{})}});const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||"Request failed");return data;}
async function refresh(){const st=await api("/api/status");$("#login-panel").hidden=st.admin;$("#studio").hidden=!st.admin;if(!st.admin)return;
$("#used").textContent=(st.usedBytes/1048576).toFixed(1)+" MB";$("#bar-fill").style.width=Math.min(100,st.usedBytes/st.maxBytes*100)+"%";
const settings=await api("/api/settings");$("#dj-toggle").textContent=settings.autoDj?"PAUSE AUTO DJ":"START AUTO DJ";$("#studio-indicator").textContent=st.autoDjRunning?"AUTO DJ ON AIR":"AUTO DJ STANDBY";$("#dj-scene-status").textContent=st.autoDjRunning?"AUTOMATED BROADCAST IS LIVE":"AUTO DJ ENGINE IS IDLE";$("#broadcast-note").textContent=settings.autoDj?(st.autoDjRunning?"Auto DJ is broadcasting continuously from the server, even with zero listeners.":"Auto DJ is enabled but the server stream process is not currently running.") : "Auto DJ is paused.";
const tracks=await api("/api/tracks");$("#dj-track-count").textContent=tracks.length+" TRACKS IN LIBRARY";$("#track-list").innerHTML=tracks.map((t,i)=>'<div class="track-row playlist-row"><span class="playlist-name"><b>'+(i+1)+'. '+esc(t.name)+'</b><small>'+(t.size/1048576).toFixed(1)+' MB · '+(t.onAir===false?"OFF AIR":"ON AIR")+'</small></span><div class="playlist-actions"><button type="button" data-preview="'+esc(t.url)+'" data-title="'+esc(t.name)+'">Preview</button><button type="button" data-move-up="'+esc(t.id)+'" '+(i===0?"disabled":"")+' aria-label="Move up">↑</button><button type="button" data-move-down="'+esc(t.id)+'" '+(i===tracks.length-1?"disabled":"")+' aria-label="Move down">↓</button><button type="button" data-air="'+esc(t.id)+'" data-enabled="'+(t.onAir===false?"false":"true")+'">'+(t.onAir===false?"Put on air":"Take off air")+'</button><button type="button" data-track="'+esc(t.id)+'">Remove</button></div></div>').join("")||'<p class="hint">No tracks uploaded.</p>'
const news=await api("/api/news");$("#news-list").innerHTML=news.map(n=>'<div class="track-row"><span><b>'+esc(n.title)+'</b><br>'+esc(n.body)+'</span><button data-news="'+esc(n.id)+'">Delete</button></div>').join("")||'<p class="hint">No news published.</p>';
const shows=await api("/api/shows");$("#show-list").innerHTML=shows.map(s=>'<div class="track-row"><span><b>'+esc(s.title)+'</b> · '+esc(s.time)+'<br>'+esc(s.description)+'</span><button data-show="'+esc(s.id)+'">Delete</button></div>').join("")||'<p class="hint">No programmes added.</p>';
const audience=await api("/api/audience");
$("#audience-today").textContent=audience.today.visits||0;
$("#audience-total").textContent=audience.total.visits||0;
const countryNames=new Intl.DisplayNames(["en"],{type:"region"});
const countries=Object.entries(audience.total.countries||{}).sort((a,b)=>b[1]-a[1]);
renderWorldMap(audience.total.countries||{});
$("#country-list").innerHTML=countries.map(([code,count])=>'<div class="track-row"><span>'+esc(code==="Unknown"?"Country unavailable":(countryNames.of(code)||code))+'</span><strong>'+count+'</strong></div>').join("")||'<p class="hint">No audience visits recorded yet.</p>';
const sources=Object.entries(audience.total.sources||{}).sort((a,b)=>b[1]-a[1]);
$("#source-list").innerHTML=sources.map(([source,count])=>'<div class="track-row"><span>'+esc(source)+'</span><strong>'+count+'</strong></div>').join("")||'<p class="hint">No referral-source data recorded yet. Visits without a referrer appear as Direct.</p>';
document.querySelectorAll("[data-preview]").forEach(b=>b.onclick=()=>{const player=document.createElement("audio");player.controls=true;player.src=b.dataset.preview;player.style.display="block";const old=document.querySelector("#music-preview");if(old)old.remove();player.id="music-preview";$("#track-list").prepend(player);player.play().catch(()=>{});});
document.querySelectorAll("[data-track]").forEach(b=>b.onclick=async()=>{await api("/api/tracks/"+encodeURIComponent(b.dataset.track),{method:"DELETE"});refresh();});
document.querySelectorAll("[data-air]").forEach(b=>b.onclick=async()=>{await api("/api/tracks/"+encodeURIComponent(b.dataset.air),{method:"PUT",body:JSON.stringify({onAir:b.dataset.enabled==="false"})});refresh();});
const move=async(id,delta)=>{const current=await api("/api/tracks");const index=current.findIndex(t=>t.id===id), target=index+delta;if(index<0||target<0||target>=current.length)return;[current[index],current[target]]=[current[target],current[index]];await api("/api/tracks/order",{method:"PUT",body:JSON.stringify({ids:current.map(t=>t.id)})});refresh();};
document.querySelectorAll("[data-move-up]").forEach(b=>b.onclick=()=>move(b.dataset.moveUp,-1));
document.querySelectorAll("[data-move-down]").forEach(b=>b.onclick=()=>move(b.dataset.moveDown,1));
document.querySelectorAll("[data-news]").forEach(b=>b.onclick=async()=>{await fetch("/api/news/"+encodeURIComponent(b.dataset.news),{method:"DELETE"});refresh();});
document.querySelectorAll("[data-show]").forEach(b=>b.onclick=async()=>{await fetch("/api/shows/"+encodeURIComponent(b.dataset.show),{method:"DELETE"});refresh();});
}
$("#login-form").onsubmit=async e=>{e.preventDefault();const form=Object.fromEntries(new FormData(e.target));try{await api("/api/login",{method:"POST",body:JSON.stringify(form)});$("#login-message").textContent="Signed in.";await refresh();}catch(err){$("#login-message").textContent=err.message;}};
$("#logout").onclick=async()=>{await fetch("/api/logout",{method:"POST"});refresh();};
$("#dj-toggle").onclick=async()=>{try{const s=await api("/api/settings");await api("/api/settings",{method:"PUT",body:JSON.stringify({autoDj:!s.autoDj})});$("#dj-control-message").textContent=s.autoDj?"Auto DJ paused by admin.":"Auto DJ enabled. Starting the server broadcast…";await refresh();}catch(e){$("#dj-control-message").textContent=e.message;}};
$("#dj-restart").onclick=async()=>{try{$("#dj-control-message").textContent="Restarting Auto DJ engine…";await api("/api/autodj/restart",{method:"POST"});$("#dj-control-message").textContent="Restart requested. The stream will reconnect shortly.";setTimeout(()=>refresh().catch(()=>{}),1800);}catch(e){$("#dj-control-message").textContent=e.message;}};
$("#upload-form").onsubmit=async e=>{e.preventDefault();const file=$("#audio-file").files[0];if(!file)return;$("#upload-message").textContent="Uploading…";const fd=new FormData();fd.append("audio",file);const r=await fetch("/api/upload",{method:"POST",body:fd});const d=await r.json();$("#upload-message").textContent=r.ok?"Upload complete.":(d.error||"Upload failed.");if(r.ok)e.target.reset();refresh();};
$("#news-form").onsubmit=async e=>{e.preventDefault();try{await api("/api/news",{method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});e.target.reset();$("#news-message").textContent="News published on the listener website.";refresh();}catch(err){$("#news-message").textContent=err.message;}};
$("#show-form").onsubmit=async e=>{e.preventDefault();try{await api("/api/shows",{method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});e.target.reset();$("#show-message").textContent="Programme added to the listener website.";refresh();}catch(err){$("#show-message").textContent=err.message;}};
refresh().catch(e=>console.error(e));
