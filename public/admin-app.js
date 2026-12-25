const $=s=>document.querySelector(s);let refreshTimer=null,liveSocket=null,liveStream=null,mediaRecorder=null;
let micContext=null,micNodes=null,micGateTimer=null,micMeterTimer=null,micSettings={noise:"standard",gain:1.25,warmth:2,clarity:3,compression:4};
const micPresets={
 modern:{gain:1.25,warmth:2,clarity:3,compression:4},
 classic:{gain:1.3,warmth:4,clarity:1,compression:3.5},
 clean:{gain:1.15,warmth:0,clarity:2,compression:2.5}
};
function syncMicControls(){
 const fields={gain:"mic-gain",warmth:"mic-warmth",clarity:"mic-clarity",compression:"mic-compression"};
 for(const [key,id] of Object.entries(fields)){const el=$( "#"+id );if(el)el.value=key==="gain"?Math.round(micSettings.gain*100):micSettings[key];}
 $("#mic-noise").value=micSettings.noise;
 $("#mic-gain-value").textContent=Math.round(micSettings.gain*100)+"%";
 $("#mic-warmth-value").textContent=(micSettings.warmth>0?"+":"")+micSettings.warmth+" dB";
 $("#mic-clarity-value").textContent=(micSettings.clarity>0?"+":"")+micSettings.clarity+" dB";
 $("#mic-compression-value").textContent=micSettings.compression.toFixed(1)+"×";
}
function applyMicSettings(){
 if(!micNodes)return;
 micNodes.voiceGain.gain.setTargetAtTime(micSettings.gain,micContext.currentTime,.04);
 micNodes.warmth.gain.setTargetAtTime(micSettings.warmth,micContext.currentTime,.04);
 micNodes.clarity.gain.setTargetAtTime(micSettings.clarity,micContext.currentTime,.04);
 micNodes.compressor.ratio.setTargetAtTime(micSettings.compression,micContext.currentTime,.04);
 micNodes.gateThreshold=micSettings.noise==="strong"?.035:micSettings.noise==="standard"?.012:0;
}
function setupMicControls(){
 const preset=$("#mic-preset");
 if(!preset)return;
 syncMicControls();
 preset.addEventListener("change",()=>{
  const p=micPresets[preset.value];
  if(p)Object.assign(micSettings,p);
  syncMicControls();applyMicSettings();
 });
 const bind=(id,key,convert=v=>Number(v))=>$("#"+id).addEventListener("input",e=>{
  micSettings[key]=convert(e.target.value);preset.value="custom";syncMicControls();applyMicSettings();
 });
 bind("mic-gain","gain",v=>Number(v)/100);
 bind("mic-warmth","warmth");bind("mic-clarity","clarity");bind("mic-compression","compression");
 $("#mic-noise").addEventListener("change",e=>{micSettings.noise=e.target.value;applyMicSettings();const track=liveStream?.getAudioTracks?.()[0];if(track?.applyConstraints)track.applyConstraints({noiseSuppression:micSettings.noise!=="off",echoCancellation:true}).catch(()=>{});});
}
function buildMicProcessing(inputStream){
 const Ctx=window.AudioContext||window.webkitAudioContext;
 if(!Ctx)throw Error("This device does not support the HI5TZ audio studio processor.");
 micContext=new Ctx();
 const source=micContext.createMediaStreamSource(inputStream);
 const highpass=micContext.createBiquadFilter();highpass.type="highpass";highpass.frequency.value=75;highpass.Q.value=.7;
 const warmth=micContext.createBiquadFilter();warmth.type="lowshelf";warmth.frequency.value=160;warmth.gain.value=micSettings.warmth;
 const clarity=micContext.createBiquadFilter();clarity.type="peaking";clarity.frequency.value=2800;clarity.Q.value=1;clarity.gain.value=micSettings.clarity;
 const air=micContext.createBiquadFilter();air.type="highshelf";air.frequency.value=8500;air.gain.value=1;
 const compressor=micContext.createDynamicsCompressor();compressor.threshold.value=-22;compressor.knee.value=18;compressor.ratio.value=micSettings.compression;compressor.attack.value=.006;compressor.release.value=.18;
 const voiceGain=micContext.createGain();voiceGain.gain.value=micSettings.gain;
 const gate=micContext.createGain();gate.gain.value=1;
 const limiter=micContext.createDynamicsCompressor();limiter.threshold.value=-5;limiter.knee.value=0;limiter.ratio.value=12;limiter.attack.value=.003;limiter.release.value=.12;
 const analyser=micContext.createAnalyser();analyser.fftSize=512;
 const destination=micContext.createMediaStreamDestination();
 source.connect(highpass);highpass.connect(warmth);warmth.connect(clarity);clarity.connect(air);air.connect(compressor);compressor.connect(voiceGain);voiceGain.connect(analyser);analyser.connect(gate);gate.connect(limiter);limiter.connect(destination);
 micNodes={warmth,clarity,compressor,voiceGain,gate,analyser,gateThreshold:micSettings.noise==="strong"?.035:micSettings.noise==="standard"?.012:0};
 applyMicSettings();
 const samples=new Uint8Array(analyser.fftSize);
 micGateTimer=setInterval(()=>{
  if(!micNodes||!micContext)return;
  analyser.getByteTimeDomainData(samples);
  let sum=0;for(let i=0;i<samples.length;i++){const v=(samples[i]-128)/128;sum+=v*v;}
  const rms=Math.sqrt(sum/samples.length);
  const threshold=micNodes.gateThreshold;
  const target=threshold&&rms<threshold?Math.max(.08,rms/Math.max(threshold,.001)) :1;
  gate.gain.setTargetAtTime(target,micContext.currentTime,target < gate.gain.value ? .035 : .09);
  const level=Math.min(100,Math.round(rms*330));
  $("#mic-level-fill").style.width=level+"%";
  $("#mic-level-text").textContent=level>88?"HOT":level>2?"SIGNAL":"QUIET";
 },65);
 return destination.stream;
}
function cleanupMicProcessing(){
 if(micGateTimer)clearInterval(micGateTimer);micGateTimer=null;
 if(micMeterTimer)clearInterval(micMeterTimer);micMeterTimer=null;
 micNodes=null;
 if(micContext){micContext.close().catch(()=>{});micContext=null;}
 $("#mic-level-fill").style.width="0%";$("#mic-level-text").textContent="WAITING";
 $("#mic-audio-state").textContent="PROCESSOR READY";
}
const api=async(url,opts={})=>{const headers={...(opts.headers||{})};if(opts.body&&!(opts.body instanceof FormData))headers["Content-Type"]="application/json";const r=await fetch(url,{...opts,headers,credentials:"same-origin"});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||"Request failed");return d};
const toast=m=>{const t=$("#toast");t.textContent=m;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),3000)};
const setStatus=(id,on,onText="ON AIR",offText="OFF AIR")=>{const e=$(id);if(!e)return;e.textContent=on?onText:offText;e.classList.toggle("on",!!on)};
const bytes=n=>n>=1073741824?(n/1073741824).toFixed(2)+" GB":(n/1048576).toFixed(1)+" MB";
async function load(){try{const [status,overview,settings,tracks,audience,dw,jambo]=await Promise.all([api("/api/status"),api("/api/admin/operations/overview"),api("/api/settings"),api("/api/tracks"),api("/api/audience"),api("/api/dw-schedule"),api("/api/admin/radio-jambo")]);$("#connection").innerHTML="<i></i> CONNECTED";$("#connection").classList.remove("offline");$("#mode").textContent=(overview.mode||"Standby").toUpperCase();$("#mode-pill").textContent=overview.mode||"STANDBY";$("#mode-pill").classList.toggle("live",overview.mode!=="Standby");$("#stream-detail").textContent=overview.streamUrl||"Station stream connected";$("#uptime").textContent=Math.floor((overview.serverUptimeSeconds||0)/3600)+"h "+Math.floor(((overview.serverUptimeSeconds||0)%3600)/60)+"m";$("#dj-state").textContent=overview.autoDjRunning?"RUNNING":(settings.autoDj?"ENABLED":"DISABLED");$("#host-state").textContent=overview.livePresenterOnAir?"ON AIR":"OFF AIR";$("#dw-state").textContent=dw.live?"ON AIR":"SCHEDULED";$("#dj-toggle").textContent=settings.autoDj?"TURN AUTO DJ OFF":"TURN AUTO DJ ON";setStatus("#dj-badge",!!overview.autoDjRunning,"RUNNING","STOPPED");$("#live-toggle").textContent=liveSocket?"END LIVE BROADCAST":"GO LIVE";setStatus("#live-badge",!!overview.livePresenterOnAir);setStatus("#dw-badge",!!dw.live,"ON AIR",dw.enabled?"SCHEDULED":"DISABLED");$("#dw-toggle").textContent=dw.enabled?"DISABLE DW SCHEDULE":"ENABLE DW SCHEDULE";setStatus("#jambo-badge",!!jambo.active,"ON AIR","NOT ON AIR");$("#library-total").textContent=tracks.length+" tracks";$("#tracks").innerHTML=tracks.map(t=>'<div class="track"><span><strong>'+esc(t.name)+'</strong><small>'+(t.artist?esc(t.artist)+" · ":"")+bytes(t.size||0)+" · "+(t.onAir?"ON AIR":"OFF AIR")+'</small></span><div class="track-actions"><button class="secondary" data-play="'+esc(t.id)+'">PLAY NOW</button><button class="quiet track-delete" data-delete-track="'+esc(t.id)+'">DELETE</button></div></div>').join("")||'<p class="muted">No music uploaded yet.</p>';$("#visits-today").textContent=Number(audience.today?.visits||0).toLocaleString();$("#visits-total").textContent=Number(audience.total?.visits||0).toLocaleString();$("#server-state").textContent="ONLINE";await loadRecordings();}catch(e){$("#connection").innerHTML="<i></i> OFFLINE";$("#connection").classList.add("offline");$("#stream-detail").textContent=e.message;}}
const esc=s=>String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function loadRecordings(){try{const d=await api("/api/admin/dw-recordings");$("#recording-indicator").textContent=d.recordingActive?"RECORDING":"ARCHIVE READY";$("#recording-indicator").classList.toggle("on",!!d.recordingActive);$("#recording-list").innerHTML=(d.recordings||[]).map(x=>'<div class="track"><span><strong>'+esc(x.name)+'</strong><small>'+bytes(x.size)+' · expires '+new Date(x.expiresAt).toLocaleTimeString()+'</small></span><a class="secondary" style="text-decoration:none;padding:8px 10px;border-radius:8px;font-size:10px" href="'+esc(x.playUrl)+'" target="_blank" rel="noopener">PLAY / SAVE</a></div>').join("")||'<p class="muted">No DW recordings currently in the 12-hour archive.</p>';}catch(e){$("#recording-list").innerHTML='<p class="muted">'+esc(e.message)+'</p>';}}
$("#login-form").addEventListener("submit",async e=>{
  e.preventDefault();
  const form=e.currentTarget,button=form.querySelector('button[type="submit"],button:not([type])');
  const error=$("#login-error");
  error.textContent="Signing in securely…";
  if(button){button.disabled=true;button.textContent="CHECKING SESSION…";}
  const fields=new FormData(form);
  try{
    await api("/api/login",{method:"POST",body:JSON.stringify({username:fields.get("username"),password:fields.get("password")})});
    // Confirm the regenerated session cookie is actually usable before leaving the login screen.
    const session=await api("/api/status",{cache:"no-store"});
    if(!session.admin)throw Error("The server accepted the sign-in but this app did not retain the secure session. Please try again.");
    form.reset();
    $("#login").hidden=true;
    $("#studio").hidden=false;
    $("#logout").hidden=false;
    error.textContent="";
    if(refreshTimer)clearInterval(refreshTimer);
    await load();
    await loadStationTools();
    refreshTimer=setInterval(()=>{load();loadStationTools();},12000);
  }catch(err){
    error.textContent=err.message||"Sign-in failed. Please try again.";
  }finally{
    if(button){button.disabled=false;button.textContent="ENTER CONTROL ROOM ↗";}
  }
});
$("#logout").onclick=async()=>{if(liveSocket)await stopLive();await api("/api/logout",{method:"POST",body:"{}"});clearInterval(refreshTimer);$("#studio").hidden=true;$("#login").hidden=false;$("#logout").hidden=true;};
$("#refresh").onclick=load;
$("#music-library-toggle").onclick=()=>{const content=$("#music-library-content"),button=$("#music-library-toggle"),opening=content.hidden;content.hidden=!opening;button.textContent=opening?"Close library":"Open library";button.setAttribute("aria-expanded",String(opening));};
$("#dj-toggle").onclick=async()=>{try{const current=await api("/api/settings");await api("/api/settings",{method:"PUT",body:JSON.stringify({autoDj:!current.autoDj})});toast("Auto DJ setting updated.");await load();}catch(e){toast(e.message);}};
$("#dj-restart").onclick=async()=>{try{await api("/api/autodj/restart",{method:"POST",body:"{}"});toast("Auto DJ restart requested.");}catch(e){toast(e.message);}};
$("#dw-toggle").onclick=async()=>{try{const d=await api("/api/dw-schedule");await api("/api/dw-schedule",{method:"PUT",body:JSON.stringify({enabled:!d.enabled})});toast("DW schedule updated.");await load();}catch(e){toast(e.message);}};
$("#jambo-resume").onclick=async()=>{try{const d=await api("/api/admin/radio-jambo/control",{method:"POST",body:JSON.stringify({action:"resumeSchedule"})});toast(d.message);await load();}catch(e){toast(e.message);}};
$("#jambo-dj").onclick=async()=>{try{const d=await api("/api/admin/radio-jambo/control",{method:"POST",body:JSON.stringify({action:"autoDj"})});toast(d.message);await load();}catch(e){toast(e.message);}};
$("#tracks").addEventListener("click",async e=>{const b=e.target.closest("[data-play]");if(!b)return;try{const d=await api("/api/admin/broadcast/track",{method:"POST",body:JSON.stringify({trackId:b.dataset.play})});toast(d.message||"Track queued.");}catch(err){toast(err.message);}});
$("#upload-form").addEventListener("submit",async e=>{e.preventDefault();const files=$("#audio-files").files;if(!files.length){toast("Choose audio files first.");return;}const fd=new FormData();for(const file of files)fd.append("audio",file);$("#upload-note").textContent="Uploading "+files.length+" file(s)…";try{const r=await fetch("/api/upload",{method:"POST",body:fd,credentials:"same-origin"});const d=await r.json();if(!r.ok)throw Error(d.error||"Upload failed");$("#upload-note").textContent="Upload complete.";$("#audio-files").value="";toast("Music uploaded successfully.");await load();}catch(err){$("#upload-note").textContent=err.message;toast(err.message);}});
async function startLive(){
  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw Error("Microphone capture is not supported by this Android WebView.");
    }
    // Capacitor Admin APK: request Android RECORD_AUDIO permission through its registered plugin.
    // Legacy native WebView builds use the small JavaScript permission bridge as a fallback.
    if(window.Capacitor?.Plugins?.MicrophonePermission?.request){
      await window.Capacitor.Plugins.MicrophonePermission.request();
    } else if(window.HI5TZNative?.requestMicrophonePermission){
      await new Promise((resolve,reject)=>{
        const callback="__hi5tzMicPermission_"+Date.now();
        window[callback]=result=>{delete window[callback];result?resolve():reject(Error("Microphone permission was not granted."));};
        window.HI5TZNative.requestMicrophonePermission(callback);
      });
    }
    if (!window.MediaRecorder) throw Error("This Android WebView does not support microphone recording. Update the HI5TZ Radio Admin app.");
    liveStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: micSettings.noise!=="off", autoGainControl: false, channelCount: 1 }
    });
    const processedStream=buildMicProcessing(liveStream);
    await micContext.resume();
    const token = await api("/api/live/token", { method: "POST", body: "{}" });
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    liveSocket = new WebSocket(proto + "//" + location.host + "/api/live?token=" + encodeURIComponent(token.token));
    liveSocket.binaryType = "arraybuffer";
    liveSocket.onopen = () => {
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "audio/webm";
      mediaRecorder = new MediaRecorder(processedStream, { mimeType: mime, audioBitsPerSecond: 96000 });
      mediaRecorder.ondataavailable = event => {
        if (event.data.size && liveSocket?.readyState === 1) liveSocket.send(event.data);
      };
      mediaRecorder.start(250);
      $("#mic-audio-state").textContent = "PROCESSING LIVE AUDIO";
      $("#live-toggle").textContent = "ENDING LIVE…";
      $("#live-note").textContent = "Microphone connected. Waiting for the station audio pipeline…";
    };
    liveSocket.onmessage = event => {
      if (typeof event.data !== "string") return;
      try {
        const message = JSON.parse(event.data);
        if (message.type === "audio-ready") {
          if (!liveSocket || liveSocket.readyState !== 1) return;
          $("#live-toggle").textContent = "END LIVE BROADCAST";
          setStatus("#live-badge", true, "ON AIR");
          $("#live-note").textContent = "Microphone audio is reaching the station broadcast server.";
          toast("Live microphone audio connected to HI5TZ Radio.");
        }
      } catch {}
    };
    liveSocket.onerror = () => toast("Live connection failed. Check the station stream.");
    liveSocket.onclose = event => {
      const wasLive = !!liveSocket;
      liveSocket = null;
      cleanupMic();
      $("#live-toggle").textContent = "GO LIVE";
      setStatus("#live-badge", false);
      $("#live-note").textContent = event.reason || "Live broadcast ended.";
      if (wasLive && event.code !== 1000) toast(event.reason || "Live broadcast connection ended.");
    };
  } catch (error) {
    cleanupMic();
    liveSocket = null;
    $("#live-toggle").textContent = "GO LIVE";
    setStatus("#live-badge", false);
    $("#live-note").textContent = error.message || "Microphone permission is required.";
    toast(error.message || "Microphone permission is required.");
  }
}
function cleanupMic(){try{if(mediaRecorder&&mediaRecorder.state!=="inactive")mediaRecorder.stop();}catch{}mediaRecorder=null;cleanupMicProcessing();if(liveStream){liveStream.getTracks().forEach(t=>t.stop());liveStream=null;}}
async function stopLive(){const socket=liveSocket;const recorder=mediaRecorder;if(recorder&&recorder.state!=="inactive"){await new Promise(resolve=>{let settled=false;const finish=()=>{if(settled)return;settled=true;resolve();};recorder.addEventListener("stop",finish,{once:true});recorder.addEventListener("error",finish,{once:true});try{recorder.stop();}catch{finish();}setTimeout(finish,2000);});}if(socket&&socket.readyState===1)socket.close(1000,"Broadcast ended by station administrator.");if(liveSocket===socket)liveSocket=null;cleanupMic();$("#live-toggle").textContent="GO LIVE";setStatus("#live-badge",false);$("#live-note").textContent="Live broadcast stopped.";toast("Live broadcast stop requested.");}
$("#live-toggle").onclick=()=>liveSocket?stopLive():startLive();
document.querySelectorAll("[data-scroll]").forEach(b=>b.onclick=()=>document.getElementById(b.dataset.scroll)?.scrollIntoView({behavior:"smooth"}));
function tick(){const f=new Intl.DateTimeFormat("en-GB",{timeZone:"Africa/Dar_es_Salaam",hour:"2-digit",minute:"2-digit",second:"2-digit"});$("#clock").textContent=f.format(new Date());}tick();setInterval(tick,1000);
api("/api/status").then(s=>{if(s.admin){$("#login").hidden=true;$("#studio").hidden=false;$("#logout").hidden=false;load();loadStationTools();refreshTimer=setInterval(()=>{load();loadStationTools();},12000);}}).catch(()=>{});


/* Collapsible Admin App feature sections: all start closed on every app launch. */
function setupFeatureSections(){
 const addToggle=(host,contentNodes,label)=>{
  if(!host||host.querySelector(":scope > .feature-collapse-toggle"))return;
  const button=document.createElement("button");
  button.type="button";
  button.className="quiet feature-collapse-toggle";
  button.textContent="Open "+label+" ↓";
  button.setAttribute("aria-expanded","false");
  button.addEventListener("click",()=>{
   const opening=button.getAttribute("aria-expanded")!=="true";
   contentNodes.forEach(node=>{node.hidden=!opening;});
   button.setAttribute("aria-expanded",String(opening));
   button.textContent=(opening?"Close ":"Open ")+label+(opening?" ↑":" ↓");
  });
  host.append(button);
  contentNodes.forEach(node=>{node.hidden=true;});
 };
 document.querySelectorAll(".control-card").forEach(card=>{
  const title=card.querySelector(".card-title");
  if(!title)return;
  const content=[...card.children].filter(node=>node!==title&& !node.classList.contains("card-icon"));
  addToggle(title,content,card.querySelector("h3")?.textContent.trim()||"feature");
 });
 document.querySelectorAll(".studio-panel").forEach(panel=>{
  const heading=panel.querySelector(":scope > .section-heading");
  if(!heading)return;
  const content=[...panel.children].filter(node=>node!==heading);
  addToggle(heading,content,heading.querySelector("h2")?.textContent.trim()||"section");
 });
 const consolePanel=document.querySelector(".hero-console");
 if(consolePanel){
  const heading=consolePanel.querySelector(".console-top");
  const content=[...consolePanel.children].filter(node=>node!==heading);
  addToggle(heading,content,"On-Air Monitor");
 }
 const library=$("#music-library-content"),libraryButton=$("#music-library-toggle");
 if(library&&libraryButton){
  library.hidden=true;
  libraryButton.textContent="Open library";
  libraryButton.setAttribute("aria-expanded","false");
 }
}
setupFeatureSections();

setupMicControls();

// Keep the complete administration interface inside the Android Admin app WebView.
const fullAdminToggle=$("#full-admin-toggle");
if(fullAdminToggle){fullAdminToggle.onclick=()=>{const panel=$("#full-admin-content");const opening=panel.hidden;panel.hidden=!opening;fullAdminToggle.textContent=opening?"Close controls ↑":"Open controls ↓";fullAdminToggle.setAttribute("aria-expanded",String(opening));if(opening)panel.scrollIntoView({behavior:"smooth",block:"start"});};}

// Native Android Admin APK build refresh.


/* HI5TZ Admin station tools: playlist automation, programme planner, announcements and health. */
let musicCache=[];
async function loadStationTools(){
 try{
  const [music,tracks,calendar,announcements,audience,overview,queueData]=await Promise.all([
   api("/api/music/playlists"),api("/api/tracks"),api("/api/admin/calendar"),api("/api/announcements"),api("/api/audience"),api("/api/admin/operations/overview"),api("/api/admin/broadcast/queue")
  ]);
  const active=$("#active-playlist"), previous=music.activePlaylistId||"", playlists=music.playlists||[];
  musicCache=playlists;
  active.innerHTML='<option value="">All eligible library music</option>'+playlists.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join("");
  active.value=previous;
  $("#saved-playlist-count").textContent=playlists.length;
  const trackById=new Map(tracks.map(t=>[t.id,t]));
  $("#saved-playlists").innerHTML=playlists.length?playlists.map(p=>{
   const selected=p.id===previous, ids=p.trackIds||[], count=ids.length;
   const songRows=ids.map(id=>{
    const track=trackById.get(id);if(!track)return "";
    return '<div class="playlist-track-row"><span><b>'+esc(track.name)+'</b><small>'+(track.artist?esc(track.artist)+' · ':'')+(track.onAir===false?'OFF AIR':'ON AIR')+'</small></span><div class="playlist-track-actions"><button type="button" class="secondary" data-playlist-track-play="'+esc(track.id)+'">PLAY NOW</button><button type="button" class="quiet" data-playlist-track-next="'+esc(track.id)+'">PLAY NEXT</button><button type="button" class="quiet" data-playlist-move="up" data-playlist-id="'+esc(p.id)+'" data-track-id="'+esc(track.id)+'" '+(ids.indexOf(id)===0?'disabled':'')+'>↑</button><button type="button" class="quiet" data-playlist-move="down" data-playlist-id="'+esc(p.id)+'" data-track-id="'+esc(track.id)+'" '+(ids.indexOf(id)===count-1?'disabled':'')+'>↓</button><button type="button" class="quiet" data-playlist-track-remove="'+esc(p.id)+'" data-track-id="'+esc(track.id)+'" '+(count<=1?'disabled title="A playlist must contain at least one song"':'')+'>REMOVE</button></div></div>';
   }).join('');
   return '<div class="saved-playlist-card"><div class="saved-playlist-info"><b>'+esc(p.name)+'</b><small>'+count+' '+(count===1?'song':'songs')+' · '+(selected?'Currently active':'Saved playlist')+'</small></div><div class="saved-playlist-actions">'+(selected?'<span class="playlist-active-tag">ON AIR QUEUE</span>':'<button type="button" class="quiet" data-playlist-activate="'+esc(p.id)+'">Use for Auto DJ</button>')+'<button type="button" class="quiet playlist-delete" data-playlist-delete="'+esc(p.id)+'">Delete playlist</button></div><div class="playlist-track-list">'+(songRows||'<small class="muted">No available songs in this playlist.</small>')+'</div></div>';
  }).join(''): '<div class="empty-playlists">No playlists saved yet. Select songs above and create your first playlist.</div>';
  $("#repeat-mode").value=music.repeatMode||"normal";
  const queuePick=$("#queue-track-pick");
  queuePick.innerHTML='<option value="">Choose a song to add…</option>'+tracks.map(t=>'<option value="'+esc(t.id)+'">'+esc(t.name)+'</option>').join('');
  const queued=queueData.queue||[];
  $("#up-next-queue").innerHTML=queued.length?queued.map((t,i)=>'<div class="queue-track-row"><span class="queue-position">'+(i+1)+'</span><span class="queue-track-name"><b>'+esc(t.name)+'</b><small>'+(t.artist?esc(t.artist)+' · ':'')+(i===0?'NEXT TO PLAY':'UPCOMING')+'</small></span><div class="queue-track-actions"><button type="button" class="quiet" data-queue-move="up" data-queue-id="'+esc(t.id)+'" '+(i===0?'disabled':'')+'>↑</button><button type="button" class="quiet" data-queue-move="down" data-queue-id="'+esc(t.id)+'" '+(i===queued.length-1?'disabled':'')+'>↓</button><button type="button" class="quiet" data-queue-remove="'+esc(t.id)+'">REMOVE</button></div></div>').join(''):'<div class="empty-playlists">No songs waiting. Add music to Up Next.</div>';
  $("#playlist-track-picks").innerHTML=tracks.map(t=>'<label class="pick-item"><input type="checkbox" value="'+esc(t.id)+'"> <span>'+esc(t.name)+'</span></label>').join("")||'<small>No tracks uploaded yet.</small>';
  $("#calendar-list").innerHTML=(calendar||[]).filter(x=>Date.parse(x.start)>=Date.now()-86400000).slice(0,8).map(x=>'<div class="tool-list-item"><span><b>'+esc(x.title)+'</b><small>'+esc(x.kind)+' · '+new Date(x.start).toLocaleString()+'</small></span></div>').join("")||'<small>No upcoming programme entries.</small>';
  $("#announcement-list").innerHTML=(announcements||[]).map(x=>'<div class="tool-list-item"><span>'+esc(x.text)+'<small>'+new Date(x.createdAt).toLocaleString()+'</small></span><button class="quiet" data-announcement-delete="'+esc(x.id)+'" type="button">Delete</button></div>').join("")||'<small>No published announcements.</small>';
  $("#tool-stream-health").textContent=overview.streamStatus||"Unknown";
  $("#tool-listeners").textContent=overview.listenerCount==null?"Not reported":Number(overview.listenerCount).toLocaleString();
  $("#tool-countries").textContent=Object.keys(audience.total?.countries||{}).length.toString();
  const sources=Object.entries(audience.total?.sources||{}).sort((a,b)=>b[1]-a[1]);
  $("#tool-referrer").textContent=sources[0]?.[0]||"Not available";
  $("#tool-health-note").textContent=overview.streamHealthNote||"No health detail available.";
 }catch(e){$("#tool-health-note").textContent=e.message;}
}
$("#tools-refresh")?.addEventListener("click",loadStationTools);
$("#active-playlist")?.addEventListener("change",async e=>{try{await api("/api/music/active-playlist",{method:"PUT",body:JSON.stringify({playlistId:e.target.value})});toast("Active Auto DJ playlist updated.");await loadStationTools();}catch(err){toast(err.message);}});
$("#repeat-mode")?.addEventListener("change",async e=>{try{await api("/api/music/automation",{method:"PUT",body:JSON.stringify({repeatMode:e.target.value})});toast("Playback repeat mode saved.");}catch(err){toast(err.message);await loadStationTools();}});
$("#playlist-create")?.addEventListener("click",async()=>{const name=$("#playlist-name").value.trim(),trackIds=[...$("#playlist-track-picks").querySelectorAll("input:checked")].map(x=>x.value);try{await api("/api/music/playlists",{method:"POST",body:JSON.stringify({name,trackIds})});$("#playlist-name").value="";toast("Playlist created.");await loadStationTools();}catch(e){$("#playlist-status").textContent=e.message;}});
$("#calendar-add")?.addEventListener("click",async()=>{const title=$("#calendar-title").value.trim(),local=$("#calendar-start").value;if(!title||!local){toast("Enter a programme title and date/time.");return;}try{await api("/api/admin/calendar",{method:"POST",body:JSON.stringify({title,kind:$("#calendar-kind").value,start:new Date(local).toISOString(),notes:$("#calendar-notes").value})});$("#calendar-title").value="";$("#calendar-notes").value="";toast("Programme added to calendar.");await loadStationTools();}catch(e){toast(e.message);}});
$("#announcement-add")?.addEventListener("click",async()=>{const text=$("#announcement-text").value.trim();if(!text)return toast("Write an announcement first.");try{await api("/api/announcements",{method:"POST",body:JSON.stringify({text})});$("#announcement-text").value="";toast("Announcement published.");await loadStationTools();}catch(e){toast(e.message);}});
$("#tracks").addEventListener("click",async e=>{
 const del=e.target.closest("[data-delete-track]");if(!del)return;
 if(!confirm("Permanently delete this song and its audio file? It will also be removed from saved playlists. This cannot be undone."))return;
 del.disabled=true;
 try{await api("/api/tracks/"+encodeURIComponent(del.dataset.deleteTrack),{method:"DELETE"});toast("Song permanently deleted from the music library.");await Promise.all([load(),loadStationTools()]);}
 catch(err){toast(err.message);del.disabled=false;}
});
$("#queue-add")?.addEventListener("click",async()=>{
 const trackId=$("#queue-track-pick").value;if(!trackId)return toast("Choose a song first.");
 const button=$("#queue-add");button.disabled=true;
 try{const d=await api("/api/admin/broadcast/queue",{method:"POST",body:JSON.stringify({trackId})});toast(d.message||"Added to Up Next.");await loadStationTools();}
 catch(err){toast(err.message);}finally{button.disabled=false;}
});
$("#up-next-queue")?.addEventListener("click",async e=>{
 const remove=e.target.closest("[data-queue-remove]");
 if(remove){remove.disabled=true;try{await api("/api/admin/broadcast/queue/"+encodeURIComponent(remove.dataset.queueRemove),{method:"DELETE"});toast("Song removed from Up Next.");await loadStationTools();}catch(err){toast(err.message);remove.disabled=false;}return;}
 const move=e.target.closest("[data-queue-move]");if(!move)return;
 const queue=(await api("/api/admin/broadcast/queue")).queue||[],index=queue.findIndex(t=>t.id===move.dataset.queueId),target=index+(move.dataset.queueMove==="up"?-1:1);
 if(index<0||target<0||target>=queue.length)return;
 [queue[index],queue[target]]=[queue[target],queue[index]];
 move.disabled=true;try{await api("/api/admin/broadcast/queue",{method:"PUT",body:JSON.stringify({ids:queue.map(t=>t.id)})});toast("Up Next order saved.");await loadStationTools();}catch(err){toast(err.message);move.disabled=false;}
});
$("#saved-playlists").addEventListener("click",async e=>{
 const next=e.target.closest("[data-playlist-track-next]");
 if(next){next.disabled=true;try{const d=await api("/api/admin/broadcast/queue",{method:"POST",body:JSON.stringify({trackId:next.dataset.playlistTrackNext})});toast(d.message||"Added to Up Next.");await loadStationTools();}catch(err){toast(err.message);}finally{next.disabled=false;}return;}
 const move=e.target.closest("[data-playlist-move]");
 if(move){const playlist=musicCache.find(p=>p.id===move.dataset.playlistId);if(!playlist)return;const ids=[...(playlist.trackIds||[])],index=ids.indexOf(move.dataset.trackId),target=index+(move.dataset.playlistMove==="up"?-1:1);if(index<0||target<0||target>=ids.length)return;[ids[index],ids[target]]=[ids[target],ids[index]];move.disabled=true;try{await api("/api/music/playlists/"+encodeURIComponent(playlist.id),{method:"PUT",body:JSON.stringify({trackIds:ids})});toast("Playlist order saved.");await loadStationTools();}catch(err){toast(err.message);move.disabled=false;}return;}
 const play=e.target.closest("[data-playlist-track-play]");
 if(play){play.disabled=true;try{const d=await api("/api/admin/broadcast/track",{method:"POST",body:JSON.stringify({trackId:play.dataset.playlistTrackPlay})});toast(d.message||"Selected song sent to the broadcast engine.");}catch(err){toast(err.message);}finally{play.disabled=false;}return;}
 const remove=e.target.closest("[data-playlist-track-remove]");
 if(remove){const playlist=musicCache.find(p=>p.id===remove.dataset.playlistTrackRemove);if(!playlist)return;const next=(playlist.trackIds||[]).filter(id=>id!==remove.dataset.trackId);if(!next.length){toast("A playlist must contain at least one song. Delete the playlist if you no longer need it.");return;}remove.disabled=true;try{await api("/api/music/playlists/"+encodeURIComponent(playlist.id),{method:"PUT",body:JSON.stringify({trackIds:next})});toast("Song removed from playlist. The music file remains in your library.");await loadStationTools();}catch(err){toast(err.message);remove.disabled=false;}return;}
 const delPlaylist=e.target.closest("[data-playlist-delete]");
 if(delPlaylist){if(!confirm("Delete this saved playlist? The original music files will remain in your library."))return;delPlaylist.disabled=true;try{await api("/api/music/playlists/"+encodeURIComponent(delPlaylist.dataset.playlistDelete),{method:"DELETE"});toast("Playlist deleted; music files kept.");await loadStationTools();}catch(err){toast(err.message);delPlaylist.disabled=false;}return;}
 const activate=e.target.closest("[data-playlist-activate]");
 if(activate){activate.disabled=true;try{await api("/api/music/active-playlist",{method:"PUT",body:JSON.stringify({playlistId:activate.dataset.playlistActivate})});toast("Playlist selected for Auto DJ.");await loadStationTools();}catch(err){toast(err.message);activate.disabled=false;}}
});
$("#announcement-list")?.addEventListener("click",async e=>{const b=e.target.closest("[data-announcement-delete]");if(!b)return;try{await api("/api/announcements/"+encodeURIComponent(b.dataset.announcementDelete),{method:"DELETE"});await loadStationTools();toast("Announcement deleted.");}catch(err){toast(err.message);}});
