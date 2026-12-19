const $=s=>document.querySelector(s);
const esc=s=>String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function api(url,options={}){const r=await fetch(url,{...options,headers:{"Content-Type":"application/json",...(options.headers||{})}});const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||"Request failed");return data;}
async function refresh(){const st=await api("/api/status");$("#login-panel").hidden=st.admin;$("#studio").hidden=!st.admin;if(!st.admin)return;
$("#used").textContent=(st.usedBytes/1048576).toFixed(1)+" MB";$("#bar-fill").style.width=Math.min(100,st.usedBytes/st.maxBytes*100)+"%";
const settings=await api("/api/settings");$("#dj-toggle").textContent=settings.autoDj?"Turn Auto DJ off":"Turn Auto DJ on";$("#broadcast-note").textContent=settings.autoDj?"Auto DJ is enabled. Listener devices can play the station playlist.":"Auto DJ is paused.";$("#stream-status").textContent=settings.liveStreamConfigured?"LISTENER STREAM URL CONFIGURED — SOURCE NOT VERIFIED":"NO LIVE STREAM URL CONFIGURED";
const tracks=await api("/api/tracks");$("#track-list").innerHTML=tracks.map(t=>'<div class="track-row"><span>'+esc(t.name)+' · '+(t.size/1048576).toFixed(1)+' MB</span><button data-track="'+esc(t.id)+'">Remove</button></div>').join("")||'<p class="hint">No tracks uploaded.</p>';
const news=await api("/api/news");$("#news-list").innerHTML=news.map(n=>'<div class="track-row"><span><b>'+esc(n.title)+'</b><br>'+esc(n.body)+'</span><button data-news="'+esc(n.id)+'">Delete</button></div>').join("")||'<p class="hint">No news published.</p>';
const shows=await api("/api/shows");$("#show-list").innerHTML=shows.map(s=>'<div class="track-row"><span><b>'+esc(s.title)+'</b> · '+esc(s.time)+'<br>'+esc(s.description)+'</span><button data-show="'+esc(s.id)+'">Delete</button></div>').join("")||'<p class="hint">No programmes added.</p>';
const audience=await api("/api/audience");
$("#audience-today").textContent=audience.today.visits||0;
$("#audience-total").textContent=audience.total.visits||0;
const countryNames=new Intl.DisplayNames(["en"],{type:"region"});
const countries=Object.entries(audience.total.countries||{}).sort((a,b)=>b[1]-a[1]);
$("#country-list").innerHTML=countries.map(([code,count])=>'<div class="track-row"><span>'+esc(code==="Unknown"?"Country unavailable":(countryNames.of(code)||code))+'</span><strong>'+count+'</strong></div>').join("")||'<p class="hint">No audience visits recorded yet.</p>';
document.querySelectorAll("[data-track]").forEach(b=>b.onclick=async()=>{await fetch("/api/tracks/"+encodeURIComponent(b.dataset.track),{method:"DELETE"});refresh();});
document.querySelectorAll("[data-news]").forEach(b=>b.onclick=async()=>{await fetch("/api/news/"+encodeURIComponent(b.dataset.news),{method:"DELETE"});refresh();});
document.querySelectorAll("[data-show]").forEach(b=>b.onclick=async()=>{await fetch("/api/shows/"+encodeURIComponent(b.dataset.show),{method:"DELETE"});refresh();});
}
$("#login-form").onsubmit=async e=>{e.preventDefault();const form=Object.fromEntries(new FormData(e.target));try{await api("/api/login",{method:"POST",body:JSON.stringify(form)});$("#login-message").textContent="Signed in.";await refresh();}catch(err){$("#login-message").textContent=err.message;}};
$("#logout").onclick=async()=>{await fetch("/api/logout",{method:"POST"});refresh();};
$("#dj-toggle").onclick=async()=>{const s=await api("/api/settings");await api("/api/settings",{method:"PUT",body:JSON.stringify({autoDj:!s.autoDj})});refresh();};
$("#upload-form").onsubmit=async e=>{e.preventDefault();const file=$("#audio-file").files[0];if(!file)return;$("#upload-message").textContent="Uploading…";const fd=new FormData();fd.append("audio",file);const r=await fetch("/api/upload",{method:"POST",body:fd});const d=await r.json();$("#upload-message").textContent=r.ok?"Upload complete.":(d.error||"Upload failed.");if(r.ok)e.target.reset();refresh();};
$("#news-form").onsubmit=async e=>{e.preventDefault();try{await api("/api/news",{method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});e.target.reset();$("#news-message").textContent="News published on the listener website.";refresh();}catch(err){$("#news-message").textContent=err.message;}};
$("#show-form").onsubmit=async e=>{e.preventDefault();try{await api("/api/shows",{method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});e.target.reset();$("#show-message").textContent="Programme added to the listener website.";refresh();}catch(err){$("#show-message").textContent=err.message;}};
refresh().catch(e=>console.error(e));