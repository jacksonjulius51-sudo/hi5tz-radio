(() => {
  const studio=document.getElementById("studio");
  if(!studio)return;
  const escapeHtml=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  async function api(url,options={}){
    const response=await fetch(url,{...options,headers:{"Content-Type":"application/json",...(options.headers||{})}});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.error||"Request failed");
    return data;
  }
  const panel=(eyebrow,title,body)=>{
    const section=document.createElement("section");
    section.className="panel";
    section.innerHTML='<p class="eyebrow">'+eyebrow+'</p><h2>'+title+'</h2>'+body;
    studio.append(section);
    return section;
  };
  panel("RADIO JAMBO BROADCAST","Broadcast control & history",
    '<div class="storage"><strong id="rj-current-status">Checking Radio Jambo…</strong><span id="rj-current-detail">Connection times are recorded in Tanzania time (EAT).</span></div><div class="broadcast-manual-control"><button type="button" class="gold-button" id="rj-to-autodj">STOP RADIO JAMBO · START AUTO DJ</button> <button type="button" class="outline" id="rj-resume-schedule">RESUME AUTOMATIC SCHEDULE</button><label>Other show name<input id="rj-show-label" maxlength="80" value="Other show"></label><label>Other show HTTPS audio stream URL<input id="rj-show-url" type="url" placeholder="https://your-authorized-show-stream"></label><button type="button" class="outline" id="rj-switch-show">SWITCH TO OTHER SHOW</button><p class="hint" id="rj-control-message" role="status"></p><h3>Radio Jambo broadcast history</h3><div id="rj-history" class="track-list"><p class="hint">Loading broadcast history…</p></div></div>'),
  panel("STATION COMMAND CENTRE","Live operations",
    '<div class="storage"><strong id="ops-mode">Checking broadcast…</strong><span id="ops-uptime">Server uptime</span></div><div class="track-list" id="ops-checks"></div><p class="hint" id="ops-listeners"></p><p><a href="https://hi5tz-radio-icecast-stream-production.up.railway.app/stream" target="_blank" rel="noopener">Open the radio stream</a></p><button type="button" class="outline" id="ops-refresh">Refresh station status</button><p class="hint" id="ops-message"></p>');
  panel("CONTENT PLANNING","Programme & content calendar",
    '<form id="ops-calendar-form"><label>Activity title<input name="title" maxlength="120" required></label><label>Category<select name="kind"><option>Programme</option><option>Interview</option><option>News</option><option>Announcement</option><option>Outside broadcast</option></select></label><label>Date and time<input name="start" type="datetime-local" required></label><label>Notes<textarea name="notes" rows="2" maxlength="500"></textarea></label><button class="gold-button">Add to calendar</button><p class="hint" id="ops-calendar-message"></p></form><h3>Upcoming and planned items</h3><div id="ops-calendar-list" class="track-list"></div>');
  panel("MEDIA MANAGEMENT","Station media inventory",
    '<p class="hint">Review music and uploaded news images/videos. Music can be managed in the Music Library section above. Media attached to published stories is protected from deletion.</p><div class="storage"><strong id="ops-media-total">Loading…</strong><span>Combined recorded media size</span></div><div id="ops-media-list" class="track-list"></div><button type="button" class="outline" id="ops-media-refresh">Refresh inventory</button>');
  panel("AUDIENCE REPORTS","Traffic trends & export",
    '<div class="storage"><strong id="ops-report-total">Loading…</strong><span>Recorded visits across available daily records</span></div><div id="ops-report-days" class="track-list"></div><a class="gold-button" href="/api/admin/audience.csv" download>DOWNLOAD CSV REPORT</a><p class="hint">Reports use aggregate visit counts, country codes and referral categories. The site does not currently measure unique listeners or per-programme listening time.</p>');
  panel("LISTENER SUPPORT","Requests & feedback queue",
    '<p class="hint">Song requests submitted by listeners appear here. Review them before playing or announcing. For now, this inbox handles song requests; a separate general-message form is not connected.</p><div id="ops-support-list" class="track-list"></div><button type="button" class="outline" id="ops-support-refresh">Refresh requests</button>');
  panel("SECURITY CENTRE","Login activity & access limits",
    '<div id="ops-security-note" class="storage">Loading security information…</div><div id="ops-security-list" class="track-list"></div><button type="button" class="outline" id="ops-security-refresh">Refresh login activity</button>');
  async function refreshRadioJambo(){
    const d=await api("/api/admin/radio-jambo");
    const status=document.getElementById("rj-current-status"),detail=document.getElementById("rj-current-detail");
    status.textContent=d.active?"RADIO JAMBO · CONNECTED":"RADIO JAMBO · NOT CONNECTED";
    const current=(d.sessions||[]).find(x=>!x.endedAt);
    detail.textContent=current?"Connected "+new Date(current.startedAt).toLocaleString("en-GB",{timeZone:"Africa/Dar_es_Salaam"})+" EAT · running "+Math.floor((Date.now()-Date.parse(current.startedAt))/60000)+" min":"Current source: "+d.mode+" · All times shown in Tanzania time (EAT).";
    document.getElementById("rj-history").innerHTML=(d.sessions||[]).map(x=>'<div class="track-row"><span><b>'+escapeHtml(x.show||"Radio Jambo")+'</b><small>Started '+escapeHtml(new Date(x.startedAt).toLocaleString("en-GB",{timeZone:"Africa/Dar_es_Salaam"}))+' EAT · '+(x.endedAt?'Ended '+escapeHtml(new Date(x.endedAt).toLocaleString("en-GB",{timeZone:"Africa/Dar_es_Salaam"}))+' EAT':'LIVE')+' · '+(x.durationSeconds===null?'In progress':Math.floor(x.durationSeconds/60)+' min '+(x.durationSeconds%60)+' sec')+(x.endReason?' · '+escapeHtml(x.endReason):'')+'</small></span></div>').join("")||'<p class="hint">No Radio Jambo broadcast sessions have been recorded yet.</p>';
  }
  async function rjControl(action){
    const message=document.getElementById("rj-control-message");message.textContent="Sending broadcast command…";
    try{const body={action};if(action==="show"){body.label=document.getElementById("rj-show-label").value;body.streamUrl=document.getElementById("rj-show-url").value;}
      const result=await api("/api/admin/radio-jambo/control",{method:"POST",body:JSON.stringify(body)});
      message.textContent=result.message;await refreshRadioJambo();await refreshOverview();
    }catch(error){message.textContent=error.message;}
  }
  document.getElementById("rj-to-autodj").onclick=()=>rjControl("autoDj");
  document.getElementById("rj-resume-schedule").onclick=()=>rjControl("resumeSchedule");
  document.getElementById("rj-switch-show").onclick=()=>rjControl("show");
  async function refreshOverview(){
    const data=await api("/api/admin/operations/overview");
    document.getElementById("ops-mode").textContent=data.mode+" · "+(data.autoDjEnabled?"Auto DJ enabled":"Auto DJ paused");
    const seconds=data.serverUptimeSeconds||0,hours=Math.floor(seconds/3600),minutes=Math.floor(seconds%3600/60);
    document.getElementById("ops-uptime").textContent="Radio web service uptime: "+hours+"h "+minutes+"m";
    const checks=[["Auto DJ process",data.autoDjRunning?"Running":"Not running"],["Live presenter",data.livePresenterOnAir?"On air":"Not on air"],["Scheduled DW relay",data.dwRelayOnAir?"On air":"Not on air"]];
    document.getElementById("ops-checks").innerHTML=checks.map(x=>'<div class="track-row"><span>'+escapeHtml(x[0])+'</span><b>'+escapeHtml(x[1])+'</b></div>').join("");
    document.getElementById("ops-listeners").textContent=data.listenerCountNote;
  }
  async function refreshCalendar(){
    const rows=await api("/api/admin/calendar");
    document.getElementById("ops-calendar-list").innerHTML=rows.length?rows.map(x=>'<div class="track-row"><span><b>'+escapeHtml(x.title)+'</b><small>'+escapeHtml(x.kind)+' · '+escapeHtml(new Date(x.start).toLocaleString())+(x.notes?' · '+escapeHtml(x.notes):'')+'</small></span><button type="button" data-calendar-delete="'+escapeHtml(x.id)+'">Remove</button></div>').join(""):'<p class="hint">No calendar items yet.</p>';
    document.querySelectorAll("[data-calendar-delete]").forEach(button=>button.onclick=async()=>{try{await api("/api/admin/calendar/"+encodeURIComponent(button.dataset.calendarDelete),{method:"DELETE"});await refreshCalendar();}catch(error){alert(error.message);}});
  }
  async function refreshMedia(){
    const data=await api("/api/admin/media");
    document.getElementById("ops-media-total").textContent=(data.totalBytes/1048576).toFixed(1)+" MB";
    const rows=[...(data.audio||[]),...(data.media||[])];
    document.getElementById("ops-media-list").innerHTML=rows.length?rows.map(x=>'<div class="track-row"><span><b>'+escapeHtml(x.name)+'</b><small>'+escapeHtml(x.type)+' · '+(x.size/1048576).toFixed(1)+' MB · '+(x.type==="audio"?(x.onAir?"ON AIR":"OFF AIR"):(x.referenced?"Attached to story":"Not attached"))+'</small></span>'+(x.type==="media"&&!x.referenced?'<button type="button" data-media-delete="'+escapeHtml(x.filename)+'">Delete</button>':'')+'</div>').join(""):'<p class="hint">No media files found.</p>';
    document.querySelectorAll("[data-media-delete]").forEach(button=>button.onclick=async()=>{if(!confirm("Delete this unused media file?"))return;try{await api("/api/admin/media/"+encodeURIComponent(button.dataset.mediaDelete),{method:"DELETE"});await refreshMedia();}catch(error){alert(error.message);}});
  }
  async function refreshReports(){
    const data=await api("/api/admin/audience/report");
    document.getElementById("ops-report-total").textContent=(data.totals?.visits||0).toLocaleString();
    document.getElementById("ops-report-days").innerHTML=(data.days||[]).slice(-14).reverse().map(x=>'<div class="track-row"><span>'+escapeHtml(x.date)+'</span><b>'+Number(x.visits||0).toLocaleString()+' visits</b></div>').join("")||'<p class="hint">No daily traffic recorded yet.</p>';
  }
  async function refreshSupport(){
    const rows=await api("/api/requests");
    document.getElementById("ops-support-list").innerHTML=rows.length?rows.slice(0,50).map(x=>'<div class="track-row"><span><b>'+escapeHtml(x.song)+'</b><small>'+escapeHtml(x.artist||"Unknown artist")+' · '+escapeHtml(x.name||"Listener")+' · '+escapeHtml(x.status)+' · '+escapeHtml(new Date(x.createdAt).toLocaleString())+'</small></span></div>').join(""):'<p class="hint">No listener requests yet.</p>';
  }
  async function refreshSecurity(){
    const data=await api("/api/admin/security");
    document.getElementById("ops-security-note").textContent=data.note+" Separate staff accounts, role permissions and remote session revocation are not enabled.";
    document.getElementById("ops-security-list").innerHTML=(data.events||[]).map(x=>'<div class="track-row"><span><b>'+escapeHtml(x.type==="login_success"?"Successful admin login":"Failed admin login")+'</b><small>'+escapeHtml(x.username||"Unknown user")+' · '+escapeHtml(new Date(x.at).toLocaleString())+'</small></span></div>').join("")||'<p class="hint">No login events recorded yet.</p>';
  }
  async function refreshAll(){
    if(studio.hidden)return;
    const jobs=[refreshOverview(),refreshRadioJambo(),refreshCalendar(),refreshMedia(),refreshReports(),refreshSupport(),refreshSecurity()];
    const results=await Promise.allSettled(jobs),failed=results.filter(x=>x.status==="rejected");
    if(failed.length)document.getElementById("ops-message").textContent="Some modules could not load: "+failed.map(x=>x.reason?.message||"Unknown error").join("; ");
  }
  document.getElementById("ops-calendar-form").onsubmit=async event=>{
    event.preventDefault();const form=event.currentTarget;
    try{await api("/api/admin/calendar",{method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(form)))});form.reset();document.getElementById("ops-calendar-message").textContent="Added to the station calendar.";await refreshCalendar();}
    catch(error){document.getElementById("ops-calendar-message").textContent=error.message;}
  };
  document.getElementById("ops-refresh").onclick=()=>refreshOverview().catch(error=>document.getElementById("ops-message").textContent=error.message);
  document.getElementById("ops-media-refresh").onclick=()=>refreshMedia().catch(error=>alert(error.message));
  document.getElementById("ops-support-refresh").onclick=()=>refreshSupport().catch(error=>alert(error.message));
  document.getElementById("ops-security-refresh").onclick=()=>refreshSecurity().catch(error=>alert(error.message));
  document.getElementById("login-form")?.addEventListener("submit",()=>setTimeout(()=>refreshAll().catch(()=>{}),300));
  const observer=new MutationObserver(()=>{if(!studio.hidden)refreshAll().catch(()=>{});});
  observer.observe(studio,{attributes:true,attributeFilter:["hidden"]});
  if(!studio.hidden)refreshAll().catch(()=>{});
  setInterval(()=>{if(!studio.hidden)refreshRadioJambo().catch(()=>{});},15000);
})();