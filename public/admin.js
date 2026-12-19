const $=s=>document.querySelector(s);

const esc=s=>String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

const renderWorldMap = countries => {
  const mapCountryNames = new Intl.DisplayNames(["en"],{type:"region"});
  const locations = {
    TZ:[39,-6],KE:[37,-1],UG:[32,1],RW:[30,-2],BI:[29,-3],CD:[23,-3],ZM:[28,-15],MW:[34,-13],ZA:[25,-29],
    NG:[8,9],GH:[-2,8],ET:[40,9],EG:[30,27],SA:[45,24],GB:[-2,54],US:[-98,39],CA:[-106,56],BR:[-52,-10],
    IN:[78,22],CN:[104,35],JP:[138,37],AU:[134,-25],DE:[10,51],FR:[2,46],NL:[5,52],AE:[54,24],
    TR:[35,39],PK:[69,30],BD:[90,24],ID:[118,-2],PH:[122,12],MX:[-102,23],ES:[-4,40],IT:[12,42],
    RU:[90,60],SE:[15,62],NO:[10,62],NZ:[172,-41],AR:[-64,-34],CL:[-71,-33],MA:[-7,32],SN:[-14,14],
    CM:[12,6],MZ:[35,-18],ZW:[30,-19],AO:[18,-12],SD:[30,13],SO:[46,5],QA:[51,25],SG:[104,1]
  };
  const points = Object.entries(countries || {}).filter(([code,count]) => locations[code] && count > 0);
  const project = ([lon,lat]) => [((lon+180)/360*1000).toFixed(1),((90-lat)/180*500).toFixed(1)];
  const markers = points.map(([code,count]) => {
    const [x,y]=project(locations[code]), radius=Math.min(15,5+Math.sqrt(count)*1.7);
    const name=mapCountryNames.of(code)||code;
    return '<circle cx="'+x+'" cy="'+y+'" r="'+radius.toFixed(1)+'" class="map-dot"><title>'+esc(name)+': '+count+' visits</title></circle><circle cx="'+x+'" cy="'+y+'" r="2.5" class="map-dot-core"/>';
  }).join("");
  const map=$("#world-map");
  if(map) map.innerHTML='<svg viewBox="0 0 1000 500" role="img" aria-label="World map with markers for listener countries" preserveAspectRatio="xMidYMid meet"><path class="land" d="M72 94 L118 55 205 47 252 76 280 111 260 145 229 157 218 190 184 201 165 238 132 225 118 185 90 164 64 130Z M229 251 L270 264 290 302 281 350 260 407 239 375 230 326 211 291Z M414 99 L447 73 478 82 493 111 472 130 444 125Z M453 145 L495 132 535 151 549 198 530 249 511 302 485 348 462 316 451 263 431 211Z M505 94 L560 62 655 58 719 76 778 93 843 121 882 151 858 177 805 170 766 195 720 180 684 204 645 184 608 198 576 169 540 155Z M823 277 L870 266 907 286 900 319 868 335 835 317Z M913 369 L947 366 962 388 945 410 918 401Z" /><g>'+markers+'</g></svg>';
  const summary=$("#map-summary");
  if(summary) summary.textContent=points.length+" countries mapped · markers show recorded visits";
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
