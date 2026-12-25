const $=s=>document.querySelector(s);
const esc=s=>String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

const renderWorldMap = countries => {
  const summary=$("#map-summary");
  const known=Object.values(countries||{}).reduce((n,v)=>n+(Number(v)||0),0);
  const mapped=Object.values(countries||{}).filter(v=>Number(v)>0).length;
  if(summary) summary.textContent=mapped+" countries with recorded visits · "+known.toLocaleString()+" recorded visits. Use the Google map to explore the world; country totals are listed below.";
};
async function api(url,options={}){const r=await fetch(url,{...options,headers:{"Content-Type":"application/json",...(options.headers||{})}});const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||"Request failed");return data;}
async function refreshDwTraffic(){
 const d=await api("/api/admin/dw-traffic");
 $("#dw-current-listeners").textContent=d.currentListeners===null?"—":Number(d.currentListeners).toLocaleString();
 $("#dw-peak-listeners").textContent=Number(d.peakListeners||0).toLocaleString();
 $("#dw-listener-minutes").textContent=Number(d.listenerMinutes||0).toFixed(1);
 $("#dw-session-count").textContent=Number(d.sessionCount||0).toLocaleString();
 $("#dw-traffic-status").textContent=d.active?(d.trackingAvailable?"DW relay is live · Icecast listener count is updating every 15 seconds.":"DW relay is live, but Icecast listener statistics are not reachable yet."):"DW Kiswahili is not currently on air. The report updates during scheduled DW relay hours.";
 $("#dw-session-history").innerHTML=(d.sessions||[]).map(x=>'<div class="track-row"><span><b>'+esc(x.slot||"DW Kiswahili")+' · '+esc(new Date(x.startedAt).toLocaleDateString())+'</b><small>'+esc(new Date(x.startedAt).toLocaleTimeString())+' – '+(x.endedAt?esc(new Date(x.endedAt).toLocaleTimeString()):"LIVE")+' · '+Number(x.listenerMinutes||0).toFixed(1)+' listener-min</small></span><strong>Peak '+Number(x.peakListeners||0)+'</strong></div>').join("")||'<p class="hint">No DW broadcast sessions recorded yet.</p>';
}
async function refreshDwRecordings(){
 const status=$("#dw-recording-status"), box=$("#dw-recording-list");
 if(!status||!box||$("#studio").hidden)return;
 try{
  const d=await api("/api/admin/dw-recordings");
  let broadcast={};
  try{broadcast=await api("/api/admin/broadcast/status");}catch(e){}
  status.textContent=d.recordingActive?"DW programme recording is in progress. The archive will appear after the scheduled programme ends.":(d.storageReady?"Cloud recording storage is ready.":"Recording storage is not configured; no recording can be saved.");
  box.innerHTML=(d.recordings||[]).map(x=>{
   const trackId="dw-"+x.id;
   const queuedOrPlaying=broadcast.priorityTrackId===trackId&&(broadcast.priorityPending||broadcast.mode==="Admin track broadcast");
   return '<div class="track-row"><span><b>'+esc(x.name)+'</b><small>'+(x.size/1048576).toFixed(1)+' MB · Recorded '+esc(new Date(x.recordedAt).toLocaleString())+' · Expires '+esc(new Date(x.expiresAt).toLocaleTimeString())+'</small><audio controls preload="none" src="'+esc(x.playUrl)+'" style="display:block;max-width:100%;margin-top:8px"></audio></span><span><button type="button" data-dw-add="'+esc(x.id)+'" '+(queuedOrPlaying?'disabled':'')+'>'+(queuedOrPlaying?'APPROVED · QUEUED / ON AIR':'APPROVE & PLAY ON AIR')+'</button> <button type="button" data-dw-delete="'+esc(x.id)+'">Delete</button></span></div>';
  }).join("")||'<p class="hint">No saved DW recordings yet. A recording will appear here after a scheduled DW programme finishes.</p>';
  box.querySelectorAll("[data-dw-add]").forEach(b=>b.onclick=async()=>{b.disabled=true;try{const result=await api("/api/admin/dw-recordings/"+encodeURIComponent(b.dataset.dwAdd)+"/add-to-autodj",{method:"POST"});status.textContent="Admin approval sent. "+result.message;await refresh();await refreshDwRecordings();}catch(e){status.textContent=e.message;b.disabled=false;}});
  box.querySelectorAll("[data-dw-delete]").forEach(b=>b.onclick=async()=>{b.disabled=true;try{await api("/api/admin/dw-recordings/"+encodeURIComponent(b.dataset.dwDelete),{method:"DELETE"});status.textContent="Recording deleted.";await refreshDwRecordings();}catch(e){status.textContent=e.message;b.disabled=false;}});
 }catch(e){status.textContent=e.message;}
}
async function refreshMusicRecordings(){
 const status=$("#music-recording-status"),box=$("#music-recording-list");
 if(!status||!box||$("#studio").hidden)return;
 try{
  const d=await api("/api/admin/music-recordings");
  status.textContent=d.recordingActive?"Music recording is active. Completed 15-minute files appear here automatically.":(d.storageReady?"Cloud storage is ready; recording starts during Auto DJ/admin music broadcasts.":"Cloud storage is not configured; music recordings cannot be saved.");
  box.innerHTML=(d.recordings||[]).map(x=>'<div class="track-row"><span><b>'+esc(x.name)+'</b><small>'+(x.size/1048576).toFixed(1)+' MB · Saved '+esc(new Date(x.recordedAt).toLocaleString())+'</small><audio controls preload="none" src="'+esc(x.playUrl)+'" style="display:block;max-width:100%;margin-top:8px"></audio><a href="'+esc(x.playUrl)+'" download>Download recording</a></span><span><button type="button" data-music-air="'+esc(x.id)+'">PLAY ON AIR</button> <button type="button" data-music-delete="'+esc(x.id)+'">Delete</button></span></div>').join("")||'<p class="hint">No saved music recordings yet. The first file appears after the recorder completes its first segment.</p>';
  box.querySelectorAll("[data-music-air]").forEach(b=>b.onclick=async()=>{b.disabled=true;try{const r=await api("/api/admin/music-recordings/"+encodeURIComponent(b.dataset.musicAir)+"/broadcast",{method:"POST"});status.textContent=r.message;await refresh();}catch(e){status.textContent=e.message;b.disabled=false;}});
  box.querySelectorAll("[data-music-delete]").forEach(b=>b.onclick=async()=>{if(!confirm("Permanently delete this saved music recording?"))return;b.disabled=true;try{await api("/api/admin/music-recordings/"+encodeURIComponent(b.dataset.musicDelete),{method:"DELETE"});await refreshMusicRecordings();}catch(e){status.textContent=e.message;b.disabled=false;}});
 }catch(e){status.textContent=e.message;}
}
async function refresh(){const st=await api("/api/status");$("#login-panel").hidden=st.admin;$("#studio").hidden=!st.admin;if(!st.admin)return;refreshMusicRecordings().catch(()=>{});
$("#used").textContent=(st.usedBytes/1048576).toFixed(1)+" MB used / "+(st.maxBytes/1048576).toFixed(0)+" MB total";$("#bar-fill").style.width=Math.min(100,st.usedBytes/st.maxBytes*100)+"%";
const settings=await api("/api/settings");
const dw=await api("/api/dw-schedule");
await refreshDwTraffic();
await refreshDwRecordings();
$("#dw-schedule-enabled").checked=dw.enabled;
if(!$("#dw-stream-url").value) $("#dw-stream-url").value=dw.streamUrl||"";
$("#dw-schedule-message").textContent=dw.live?"DW Kiswahili is currently on air.":(dw.streamConfigured?"Schedule enabled · waiting for the next slot.":"Schedule saved, but an authorized DW HTTPS audio stream URL is still required.");
$("#dj-toggle").textContent=settings.autoDj?"PAUSE AUTO DJ":"START AUTO DJ";$("#studio-indicator").textContent=st.autoDjRunning?"AUTO DJ ON AIR":"AUTO DJ STANDBY";$("#dj-scene-status").textContent=st.autoDjRunning?"AUTOMATED BROADCAST IS LIVE":"AUTO DJ ENGINE IS IDLE";$("#broadcast-note").textContent=settings.autoDj?(st.autoDjRunning?"Auto DJ is broadcasting continuously from the server, even with zero listeners.":"Auto DJ is enabled but the server stream process is not currently running.") : "Auto DJ is paused.";
const tracks=await api("/api/tracks");$("#dj-track-count").textContent=tracks.length+" TRACKS IN LIBRARY";$("#track-list").innerHTML='<div class="track-row"><label><input type="checkbox" id="select-all-tracks"> Select all songs</label> <button type="button" id="bulk-delete-tracks" disabled>Delete selected (0)</button></div><p id="track-delete-message" class="hint" role="status">Select songs to delete one or more at once.</p>'+tracks.map((t,i)=>'<div class="track-row playlist-row"><label><input type="checkbox" data-select-track="'+esc(t.id)+'"> <span class="playlist-name"><b>'+(i+1)+'. '+esc(t.name)+'</b><small>'+(t.size/1048576).toFixed(1)+' MB · '+(t.onAir===false?"OFF AIR":"ON AIR")+(t.source==="Openverse"?" · ONLINE · "+esc((t.license||"").toUpperCase()):"")+'</small></span></label><div class="playlist-actions"><button type="button" data-broadcast="'+esc(t.id)+'">Broadcast now</button><button type="button" data-preview="'+esc(t.url)+'" data-title="'+esc(t.name)+'">Preview</button><button type="button" data-move-up="'+esc(t.id)+'" '+(i===0?"disabled":"")+' aria-label="Move up">↑</button><button type="button" data-move-down="'+esc(t.id)+'" '+(i===tracks.length-1?"disabled":"")+' aria-label="Move down">↓</button><button type="button" data-air="'+esc(t.id)+'" data-enabled="'+(t.onAir===false?"false":"true")+'">'+(t.onAir===false?"Put on air":"Take off air")+'</button><button type="button" data-track="'+esc(t.id)+'">Delete</button></div></div>').join("")||'<p class="hint">No tracks uploaded or imported.</p>'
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
const deleteMessage=$("#track-delete-message"),bulkDelete=$("#bulk-delete-tracks"),selectAll=$("#select-all-tracks");
const selectedTrackIds=()=>Array.from(document.querySelectorAll("[data-select-track]:checked")).map(x=>x.dataset.selectTrack);
const updateDeleteSelection=()=>{const ids=selectedTrackIds();bulkDelete.disabled=!ids.length;bulkDelete.textContent="Delete selected ("+ids.length+")";if(selectAll)selectAll.checked=tracks.length>0&&ids.length===tracks.length;};
document.querySelectorAll("[data-select-track]").forEach(c=>c.onchange=updateDeleteSelection);
if(selectAll)selectAll.onchange=()=>{document.querySelectorAll("[data-select-track]").forEach(c=>c.checked=selectAll.checked);updateDeleteSelection();};
bulkDelete.onclick=async()=>{const ids=selectedTrackIds();if(!ids.length)return;if(!confirm("Permanently delete "+ids.length+" selected song(s) and their audio files? This cannot be undone."))return;bulkDelete.disabled=true;deleteMessage.textContent="Deleting selected songs…";try{const result=await api("/api/tracks",{method:"DELETE",body:JSON.stringify({ids})});deleteMessage.textContent=result.deletedCount+" song(s) deleted.";await refresh();}catch(e){deleteMessage.textContent=e.message;bulkDelete.disabled=false;}};
document.querySelectorAll("[data-track]").forEach(b=>b.onclick=async()=>{if(!confirm("Permanently delete this song and its audio file? This cannot be undone."))return;b.disabled=true;try{await api("/api/tracks/"+encodeURIComponent(b.dataset.track),{method:"DELETE"});deleteMessage.textContent="Song deleted.";await refresh();}catch(e){deleteMessage.textContent=e.message;b.disabled=false;}});
document.querySelectorAll("[data-air]").forEach(b=>b.onclick=async()=>{await api("/api/tracks/"+encodeURIComponent(b.dataset.air),{method:"PUT",body:JSON.stringify({onAir:b.dataset.enabled==="false"})});refresh();});
document.querySelectorAll("[data-broadcast]").forEach(b=>b.onclick=async()=>{b.disabled=true;try{const result=await api("/api/admin/broadcast/track",{method:"POST",body:JSON.stringify({trackId:b.dataset.broadcast})});$("#dj-control-message").textContent=result.message;}catch(e){$("#dj-control-message").textContent=e.message;}finally{b.disabled=false;}});
const move=async(id,delta)=>{const current=await api("/api/tracks");const index=current.findIndex(t=>t.id===id), target=index+delta;if(index<0||target<0||target>=current.length)return;[current[index],current[target]]=[current[target],current[index]];await api("/api/tracks/order",{method:"PUT",body:JSON.stringify({ids:current.map(t=>t.id)})});refresh();};
document.querySelectorAll("[data-move-up]").forEach(b=>b.onclick=()=>move(b.dataset.moveUp,-1));
document.querySelectorAll("[data-move-down]").forEach(b=>b.onclick=()=>move(b.dataset.moveDown,1));
document.querySelectorAll("[data-news]").forEach(b=>b.onclick=async()=>{await fetch("/api/news/"+encodeURIComponent(b.dataset.news),{method:"DELETE"});refresh();});
document.querySelectorAll("[data-show]").forEach(b=>b.onclick=async()=>{await fetch("/api/shows/"+encodeURIComponent(b.dataset.show),{method:"DELETE"});refresh();});
}
$("#login-form").onsubmit=async e=>{e.preventDefault();const form=Object.fromEntries(new FormData(e.target));try{await api("/api/login",{method:"POST",body:JSON.stringify(form)});$("#login-message").textContent="Signed in.";await refresh();await refreshNewsFeeds();}catch(err){$("#login-message").textContent=err.message;}};
$("#logout").onclick=async()=>{await fetch("/api/logout",{method:"POST"});refresh();};
$("#dj-toggle").onclick=async()=>{try{const s=await api("/api/settings");await api("/api/settings",{method:"PUT",body:JSON.stringify({autoDj:!s.autoDj})});$("#dj-control-message").textContent=s.autoDj?"Auto DJ paused by admin.":"Auto DJ enabled. Starting the server broadcast…";await refresh();}catch(e){$("#dj-control-message").textContent=e.message;}};
$("#dj-restart").onclick=async()=>{try{$("#dj-control-message").textContent="Restarting Auto DJ engine…";await api("/api/autodj/restart",{method:"POST"});$("#dj-control-message").textContent="Restart requested. The stream will reconnect shortly.";setTimeout(()=>refresh().catch(()=>{}),1800);}catch(e){$("#dj-control-message").textContent=e.message;}};

$("#upload-form").onsubmit=e=>{e.preventDefault();const files=Array.from($("#audio-file").files||[]);const message=$("#upload-message"),progress=$("#upload-progress"),percent=$("#upload-percent"),detail=$("#upload-progress-detail"),fill=$("#upload-progress-fill"),track=progress.querySelector('[role="progressbar"]');if(!files.length)return;if(files.length>200){message.textContent="Please select no more than 200 audio files at a time.";return;}const fd=new FormData();files.forEach(file=>fd.append("audio",file));const total=(files.reduce((n,f)=>n+f.size,0)/1048576).toFixed(1);const xhr=new XMLHttpRequest();progress.hidden=false;fill.style.width="0%";percent.textContent="0%";detail.textContent="Uploading "+files.length+" songs ("+total+" MB total)…";message.textContent="Keep this page open until the upload finishes.";xhr.open("POST","/api/upload");xhr.upload.onprogress=event=>{if(event.lengthComputable){const p=Math.min(100,Math.round(event.loaded/event.total*100));fill.style.width=p+"%";percent.textContent=p+"%";detail.textContent=p===100?"Upload received; saving songs…":(event.loaded/1048576).toFixed(1)+" / "+(event.total/1048576).toFixed(1)+" MB";track.setAttribute("aria-valuenow",String(p));}};xhr.onload=async()=>{let d={};try{d=JSON.parse(xhr.responseText||"{}")}catch{}if(xhr.status<200||xhr.status>=300){message.textContent=d.error||"Upload failed.";detail.textContent="Upload failed";return;}fill.style.width="100%";percent.textContent="100%";detail.textContent="Upload complete";message.textContent="Successfully uploaded "+(d.tracks?.length||files.length)+" songs. They are now in your music library.";e.target.reset();try{await refresh()}catch(err){message.textContent+=" Dashboard refresh failed: "+err.message;}};xhr.onerror=()=>{message.textContent="Network error during upload. Please check your connection and try again.";detail.textContent="Upload interrupted";};xhr.onabort=()=>{message.textContent="Upload cancelled.";detail.textContent="Upload cancelled";};xhr.send(fd);};
$("#news-form").onsubmit=async e=>{e.preventDefault();try{$("#news-message").textContent="Publishing…";const fd=new FormData();const image=$("#news-image").files[0],video=$("#news-video").files[0];if(image)fd.append("image",image);if(video)fd.append("video",video);let media={};if(image||video){const mr=await fetch("/api/news/media",{method:"POST",body:fd});media=await mr.json();if(!mr.ok)throw Error(media.error||"Media upload failed.");}const fields=Object.fromEntries(new FormData(e.target));delete fields.image;delete fields.video;await api("/api/news",{method:"POST",body:JSON.stringify({...fields,...media})});e.target.reset();$("#news-message").textContent="News published on the listener website.";refresh();}catch(err){$("#news-message").textContent=err.message;}};
$("#show-form").onsubmit=async e=>{e.preventDefault();try{await api("/api/shows",{method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});e.target.reset();$("#show-message").textContent="Programme added to the listener website.";refresh();}catch(err){$("#show-message").textContent=err.message;}};
async function refreshNewsFeeds(){
  const message=$("#news-feed-message"), box=$("#news-feed-status");
  if(!message||!box)return;
  try{
    const data=await api("/api/news/feeds");
    message.textContent="Automatic refresh runs every 15 minutes. "+data.itemCount+" syndicated headlines currently available.";
    box.innerHTML=(data.sources||[]).map(s=>'<div class="track-row"><span><b>'+esc(s.name)+'</b><small>'+esc(s.status)+'</small></span><strong>'+Number(s.count||0)+'</strong></div>').join("");
  }catch(e){message.textContent=e.message;}
}
const refreshFeedsButton=$("#refresh-news-feeds");
if(refreshFeedsButton)refreshFeedsButton.onclick=async()=>{
  const message=$("#news-feed-message");
  message.textContent="Refreshing publisher feeds…";
  refreshFeedsButton.disabled=true;
  try{await api("/api/news/feeds/refresh",{method:"POST"});await refreshNewsFeeds();message.textContent="Feed refresh completed. "+message.textContent;}
  catch(e){message.textContent=e.message;}
  finally{refreshFeedsButton.disabled=false;}
};
refresh().then(refreshNewsFeeds).catch(e=>console.error(e));
setInterval(()=>{if(!$("#studio").hidden){refreshDwTraffic().catch(()=>{});refreshDwRecordings().catch(()=>{});refreshMusicRecordings().catch(()=>{});}},15000);


$("#dw-schedule-form").onsubmit=async e=>{
  e.preventDefault();
  const message=$("#dw-schedule-message");
  message.textContent="Saving DW Kiswahili schedule…";
  try{
    const result=await api("/api/dw-schedule",{method:"PUT",body:JSON.stringify({
      enabled:$("#dw-schedule-enabled").checked,
      streamUrl:$("#dw-stream-url").value.trim()
    })});
    message.textContent=result.streamConfigured
      ?"DW schedule saved. The server will join the feed at the next scheduled time and return to Auto DJ afterwards."
      :"Schedule saved, but the authorized DW HTTPS audio stream URL is still required before automatic relay can start.";
    await refresh();
  }catch(err){message.textContent=err.message;}
};

// Listener community tools (admin-only management endpoints).
async function refreshCommunity(){
  const requestBox=$("#request-list"), pollBox=$("#poll-list"), announcementBox=$("#announcement-list");
  if(!requestBox||!pollBox||!announcementBox||$("#studio").hidden)return;
  try{
    const [requests,polls,announcements]=await Promise.all([
      api("/api/requests"),api("/api/polls/manage"),api("/api/announcements")
    ]);
    requestBox.innerHTML=requests.length?requests.map(r=>'<div class="track-row"><span><b>'+esc(r.song)+'</b><small>'+esc(r.artist||"Unknown artist")+' · '+esc(r.name||"Listener")+' · '+esc(r.status)+'</small></span><span><button data-request-status="'+esc(r.id)+'" data-status="approved">Approve</button> <button data-request-status="'+esc(r.id)+'" data-status="played">Played</button> <button data-request-status="'+esc(r.id)+'" data-status="rejected">Reject</button> <button data-request-delete="'+esc(r.id)+'">Delete</button></span></div>').join(""):'<p class="hint">No song requests yet.</p>';
    pollBox.innerHTML=polls.length?polls.map(p=>'<div class="track-row"><span><b>'+esc(p.question)+'</b><small>'+esc((p.options||[]).join(" · "))+' · '+(p.active?"Active":"Paused")+'</small></span><span><button data-poll-toggle="'+esc(p.id)+'" data-active="'+(!p.active)+'">'+(p.active?"Pause":"Activate")+'</button> <button data-poll-delete="'+esc(p.id)+'">Delete</button></span></div>').join(""):'<p class="hint">No polls created yet.</p>';
    announcementBox.innerHTML=announcements.length?announcements.map(a=>'<div class="track-row"><span>'+esc(a.text)+'</span><button data-announcement-delete="'+esc(a.id)+'">Delete</button></div>').join(""):'<p class="hint">No announcements published yet.</p>';
    document.querySelectorAll("[data-request-status]").forEach(b=>b.onclick=async()=>{try{await api("/api/requests/"+encodeURIComponent(b.dataset.requestStatus),{method:"PUT",body:JSON.stringify({status:b.dataset.status})});await refreshCommunity();}catch(e){alert(e.message);}});
    document.querySelectorAll("[data-request-delete]").forEach(b=>b.onclick=async()=>{try{await api("/api/requests/"+encodeURIComponent(b.dataset.requestDelete),{method:"DELETE"});await refreshCommunity();}catch(e){alert(e.message);}});
    document.querySelectorAll("[data-poll-toggle]").forEach(b=>b.onclick=async()=>{try{await api("/api/polls/"+encodeURIComponent(b.dataset.pollToggle),{method:"PUT",body:JSON.stringify({active:b.dataset.active==="true"})});await refreshCommunity();}catch(e){alert(e.message);}});
    document.querySelectorAll("[data-poll-delete]").forEach(b=>b.onclick=async()=>{try{await api("/api/polls/"+encodeURIComponent(b.dataset.pollDelete),{method:"DELETE"});await refreshCommunity();}catch(e){alert(e.message);}});
    document.querySelectorAll("[data-announcement-delete]").forEach(b=>b.onclick=async()=>{try{await api("/api/announcements/"+encodeURIComponent(b.dataset.announcementDelete),{method:"DELETE"});await refreshCommunity();}catch(e){alert(e.message);}});
  }catch(e){requestBox.innerHTML='<p class="hint">'+esc(e.message)+'</p>';}
}
$("#poll-form").onsubmit=async e=>{
  e.preventDefault();
  const f=Object.fromEntries(new FormData(e.target));
  try{await api("/api/polls",{method:"POST",body:JSON.stringify({question:f.question,options:[f.option1,f.option2,f.option3,f.option4].filter(Boolean)})});e.target.reset();$("#poll-message").textContent="Poll published for listeners.";await refreshCommunity();}
  catch(err){$("#poll-message").textContent=err.message;}
};
$("#announcement-form").onsubmit=async e=>{
  e.preventDefault();
  try{await api("/api/announcements",{method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});e.target.reset();$("#announcement-message").textContent="Announcement published.";await refreshCommunity();}
  catch(err){$("#announcement-message").textContent=err.message;}
};
const refreshBeforeCommunity=refresh;
refresh=async function(){await refreshBeforeCommunity();if(!$("#studio").hidden)await refreshCommunity();};
refresh().catch(e=>console.error(e));


async function refreshStaffAccounts(){
  const box=$("#staff-account-list"), message=$("#staff-account-message");
  if(!box || $("#studio").hidden)return;
  try{
    const rows=await api("/api/admin/staff-accounts");
    box.innerHTML=rows.map(x=>'<div class="track-row"><span><b>'+esc(x.username)+'</b><small>'+esc(x.role)+' · '+(x.active?"Active":"Disabled")+'</small></span><span><button type="button" data-account-toggle="'+esc(x.id)+'" data-active="'+(!x.active)+'">'+(x.active?"Disable":"Enable")+'</button> <button type="button" data-account-delete="'+esc(x.id)+'">Remove</button></span></div>').join("")||'<p class="hint">No staff login accounts created.</p>';
    box.querySelectorAll("[data-account-toggle]").forEach(b=>b.onclick=async()=>{try{await api("/api/admin/staff-accounts/"+encodeURIComponent(b.dataset.accountToggle),{method:"PUT",body:JSON.stringify({active:b.dataset.active==="true"})});await refreshStaffAccounts();}catch(e){message.textContent=e.message;}});
    box.querySelectorAll("[data-account-delete]").forEach(b=>b.onclick=async()=>{try{await api("/api/admin/staff-accounts/"+encodeURIComponent(b.dataset.accountDelete),{method:"DELETE"});await refreshStaffAccounts();}catch(e){message.textContent=e.message;}});
  }catch(e){box.innerHTML='<p class="hint">'+esc(e.message)+'</p>';}
}
$("#staff-account-form").onsubmit=async e=>{
  e.preventDefault();const message=$("#staff-account-message");
  try{const data=Object.fromEntries(new FormData(e.target));await api("/api/admin/staff-accounts",{method:"POST",body:JSON.stringify(data)});e.target.reset();message.textContent="Staff login created. Share the username and temporary password privately.";await refreshStaffAccounts();}
  catch(err){message.textContent=err.message;}
};
// Additional admin modules: station profile, team directory, campaign planner and audit log.
async function refreshAdminModules(){
  if($("#studio").hidden)return;
  try{
    const [profile,staff,promos,audit]=await Promise.all([
      api("/api/admin/profile"),api("/api/admin/staff"),api("/api/admin/promotions"),api("/api/admin/audit")
    ]);
    const pf=$("#profile-form");
    if(pf && !pf.dataset.loaded){for(const [k,v] of Object.entries(profile)) if(pf.elements[k]) pf.elements[k].value=v||"";pf.dataset.loaded="1";}
    $("#staff-list").innerHTML=staff.map(x=>'<div class="track-row"><span><b>'+esc(x.name)+'</b><small>'+esc(x.role)+(x.contact?' · '+esc(x.contact):'')+'</small></span><button data-staff-delete="'+esc(x.id)+'">Remove</button></div>').join("")||'<p class="hint">No staff listed yet.</p>';
    $("#promo-list").innerHTML=promos.map(x=>'<div class="track-row"><span><b>'+esc(x.title)+'</b><small>'+esc(x.sponsor)+' · '+esc(x.status)+' · '+esc(x.start||'No start date')+' to '+esc(x.end||'No end date')+'</small></span><span><select data-promo-status="'+esc(x.id)+'"><option '+(x.status==="Planned"?"selected":"")+'>Planned</option><option '+(x.status==="Active"?"selected":"")+'>Active</option><option '+(x.status==="Paused"?"selected":"")+'>Paused</option><option '+(x.status==="Completed"?"selected":"")+'>Completed</option></select><button data-promo-delete="'+esc(x.id)+'">Delete</button></span></div>').join("")||'<p class="hint">No campaigns planned.</p>';
    $("#audit-list").innerHTML=audit.map(x=>'<div class="track-row"><span><b>'+esc(x.method)+' '+esc(x.action)+'</b><small>'+esc(new Date(x.at).toLocaleString())+'</small></span></div>').join("")||'<p class="hint">No admin changes recorded yet.</p>';
    document.querySelectorAll("[data-staff-delete]").forEach(b=>b.onclick=async()=>{try{await api("/api/admin/staff/"+encodeURIComponent(b.dataset.staffDelete),{method:"DELETE"});await refreshAdminModules();}catch(e){alert(e.message);}});
    document.querySelectorAll("[data-promo-delete]").forEach(b=>b.onclick=async()=>{try{await api("/api/admin/promotions/"+encodeURIComponent(b.dataset.promoDelete),{method:"DELETE"});await refreshAdminModules();}catch(e){alert(e.message);}});
    document.querySelectorAll("[data-promo-status]").forEach(sel=>sel.onchange=async()=>{try{await api("/api/admin/promotions/"+encodeURIComponent(sel.dataset.promoStatus),{method:"PUT",body:JSON.stringify({status:sel.value})});await refreshAdminModules();}catch(e){alert(e.message);}});
  }catch(e){console.error("Admin modules:",e);}
}
$("#profile-form").onsubmit=async e=>{e.preventDefault();try{await api("/api/admin/profile",{method:"PUT",body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});$("#profile-message").textContent="Station profile saved.";e.target.dataset.loaded="";await refreshAdminModules();}catch(err){$("#profile-message").textContent=err.message;}};
$("#staff-form").onsubmit=async e=>{e.preventDefault();try{await api("/api/admin/staff",{method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});e.target.reset();$("#staff-message").textContent="Team member added to the directory.";await refreshAdminModules();}catch(err){$("#staff-message").textContent=err.message;}};
$("#promo-form").onsubmit=async e=>{e.preventDefault();try{await api("/api/admin/promotions",{method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});e.target.reset();$("#promo-message").textContent="Campaign saved to the planner.";await refreshAdminModules();}catch(err){$("#promo-message").textContent=err.message;}};
$("#refresh-audit").onclick=()=>refreshAdminModules();
const previousRefreshAdminModules=refresh;
refresh=async function(){await previousRefreshAdminModules();if(!$("#studio").hidden)await refreshAdminModules();};
refresh().catch(e=>console.error(e));


const backupLink=$("#download-backup");
if(backupLink) backupLink.addEventListener("click",async event=>{
  event.preventDefault();
  const note=$("#backup-note");
  try{
    const response=await fetch("/api/admin/backup",{cache:"no-store"});
    if(!response.ok){const data=await response.json().catch(()=>({}));throw Error(data.error||"Backup download failed.");}
    const blob=await response.blob();
    const url=URL.createObjectURL(blob);
    const link=document.createElement("a");
    link.href=url;
    link.download="hi5tz-radio-backup-"+new Date().toISOString().slice(0,10)+".json";
    document.body.appendChild(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    note.textContent="Backup downloaded. Store it securely; audio and image files are not included.";
  }catch(error){note.textContent=error.message;}
});

;

// SEO & Google Search keyword manager.
const seoSuggestions = [
  "live radio Tanzania","online radio Tanzania","radio ya Tanzania","radio za Tanzania",
  "habari za Kiswahili","muziki wa Tanzania","Bongo Flava","gospel music Tanzania",
  "East African music","Swahili music radio","listen to radio online","HI5TZ Radio live",
  "Tanzanian music online","radio ya moja kwa moja","Kiswahili radio online",
  "Simba Sports Club","Simba SC","Yanga SC","Young Africans","Young Africans Sports Club",
  "Azam TV","Azam Sports HD","Tanzania Premier League","NBC Premier League",
  "Tanzanian football","Azam TV United States","Azam TV USA"
];
let seoKeywords = [];
function renderSeoKeywords(){
  const box=$("#seo-keyword-list");
  if(!box)return;
  box.innerHTML=seoKeywords.map((word,index)=>'<div class="track-row"><span>'+esc(word)+'</span><button type="button" data-seo-remove="'+index+'">Remove</button></div>').join("")||'<p class="hint">No keywords added yet.</p>';
  box.querySelectorAll("[data-seo-remove]").forEach(button=>button.onclick=()=>{seoKeywords.splice(Number(button.dataset.seoRemove),1);renderSeoKeywords();});
}
function renderSeoSuggestions(){
  const box=$("#seo-suggestions");
  if(!box)return;
  box.innerHTML=seoSuggestions.map(word=>'<div class="track-row"><span>'+esc(word)+'</span><button type="button" data-seo-suggest="'+esc(word)+'" '+(seoKeywords.includes(word)?'disabled':'')+'>ADD</button></div>').join("");
  box.querySelectorAll("[data-seo-suggest]").forEach(button=>button.onclick=()=>addSeoKeyword(button.dataset.seoSuggest));
}
function addSeoKeyword(value){
  const word=String(value||"").trim().replace(/\s+/g," ").slice(0,80);
  if(word && !seoKeywords.some(item=>item.toLowerCase()===word.toLowerCase()) && seoKeywords.length<100)seoKeywords.push(word);
  renderSeoKeywords();renderSeoSuggestions();
}
async function refreshSeoManager(){
  if($("#studio").hidden)return;
  try{
    const seo=await api("/api/admin/seo");
    $("#seo-title").value=seo.title||"";
    $("#seo-description").value=seo.description||"";
    seoKeywords=Array.isArray(seo.keywords)?seo.keywords:[];
    renderSeoKeywords();renderSeoSuggestions();
    $("#seo-message").textContent="Loaded "+seoKeywords.length+" saved keywords.";
  }catch(error){$("#seo-message").textContent=error.message;}
}
const seoAddButton=$("#seo-add-keyword");
if(seoAddButton)seoAddButton.onclick=()=>{addSeoKeyword($("#seo-keyword-input").value);$("#seo-keyword-input").value="";};
const seoInput=$("#seo-keyword-input");
if(seoInput)seoInput.addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();seoAddButton.click();}});
const seoForm=$("#seo-form");
if(seoForm)seoForm.onsubmit=async event=>{
  event.preventDefault();
  const message=$("#seo-message");
  try{
    message.textContent="Saving SEO settings…";
    const result=await api("/api/admin/seo",{method:"PUT",body:JSON.stringify({title:$("#seo-title").value,description:$("#seo-description").value,keywords:seoKeywords})});
    message.textContent=result.message+" "+result.seo.keywords.length+" keywords saved.";
    renderSeoKeywords();renderSeoSuggestions();
  }catch(error){message.textContent=error.message;}
};
const refreshSeoOriginal=refresh;
refresh=async function(){await refreshSeoOriginal();if(!$("#studio").hidden)await refreshSeoManager();};
refresh().catch(error=>console.error("SEO manager:",error));


/* Read-only control-room telemetry. No station controls are exposed here. */
async function refreshControlRoomMonitor(){
  if(!$("#studio") || $("#studio").hidden)return;
  const set=(id,value)=>{const el=$(id);if(el)el.textContent=value;};
  try{
    const [overview,settings]=await Promise.all([
      api("/api/admin/operations/overview"),
      api("/api/settings")
    ]);
    const live=!!(overview.streamConnected);
    const mode=overview.mode||"Standby";
    set("#monitor-mode",mode);
    set("#monitor-mode-note",live?"Icecast source is connected.":(overview.streamStatus||"No source verified."));
    set("#monitor-autodj",overview.autoDjRunning?"ON AIR":(overview.autoDjEnabled?"ENABLED · IDLE":"OFF"));
    set("#monitor-autodj-note",overview.autoDjRunning?"Broadcast engine reports Auto DJ running.":(overview.autoDjEnabled?"Enabled, but no Auto DJ source is reported.":"Auto DJ is disabled."));
    set("#monitor-presenter",overview.livePresenterOnAir?"ON AIR":"OFF AIR");
    set("#monitor-relay",overview.dwRelayOnAir?"ON AIR":"NOT ACTIVE");
    set("#monitor-listeners",overview.listenerCount===null||overview.listenerCount===undefined?"Unavailable":Number(overview.listenerCount).toLocaleString());
    set("#monitor-listener-note",overview.listenerCountNote||"Live connections reported by Icecast.");
    set("#monitor-current-track",overview.currentTrack||"Song metadata unavailable");
    set("#monitor-current-track-note",overview.currentTrackNote||"Waiting for stream metadata.");
    set("#monitor-next-track",overview.nextTrack||"Not reported");
    set("#monitor-next-track-note",overview.nextTrackNote||"Upcoming track is not currently exposed by the broadcast engine.");
    const seconds=Math.max(0,Number(overview.serverUptimeSeconds||0));
    const hours=Math.floor(seconds/3600),minutes=Math.floor((seconds%3600)/60);
    set("#monitor-uptime",hours+"h "+minutes+"m");
    set("#monitor-stream-url",overview.streamUrl||"Stream URL not configured");
    const pill=$("#monitor-health-pill");
    const diag=$("#monitor-diagnostic");
    if(pill){pill.className="monitor-pill "+(live?"is-live":(overview.autoDjEnabled?"is-warning":""));pill.textContent=live?"STREAM VERIFIED":(overview.autoDjEnabled?"SOURCE NOT VERIFIED":"STREAM OFFLINE");}
    if(diag){
      if(live)diag.textContent="Icecast confirms a connected source. Listener count and any published song metadata are read from the live stream server.";
      else if(overview.livePresenterOnAir||overview.dwRelayOnAir||overview.autoDjRunning)diag.textContent="The broadcast engine reports an active mode, but Icecast does not currently confirm a connected source. Check the stream connection.";
      else if(overview.autoDjEnabled)diag.textContent="Auto DJ is enabled, but no Icecast source is connected. Check the broadcast engine.";
      else diag.textContent="No source is connected to the Icecast stream.";
    }
    set("#monitor-stream-health",(overview.streamStatus||"STATUS UNAVAILABLE")+" · "+(overview.streamHealthNote||"No stream health details."));
    set("#monitor-updated","Last checked: "+new Date().toLocaleString());
  }catch(error){
    const pill=$("#monitor-health-pill");
    if(pill){pill.className="monitor-pill is-warning";pill.textContent="STATUS UNAVAILABLE";}
    set("#monitor-diagnostic","Could not retrieve station telemetry: "+error.message);
    set("#monitor-stream-health","Monitoring API is temporarily unavailable.");
    set("#monitor-updated","Last checked: "+new Date().toLocaleString());
  }
}
refreshControlRoomMonitor().catch(()=>{});
setInterval(()=>refreshControlRoomMonitor().catch(()=>{}),15000);
