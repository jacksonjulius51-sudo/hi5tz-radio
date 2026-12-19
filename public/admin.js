const $=s=>document.querySelector(s);
let hostRecorder=null,hostStream=null,hostSocket=null,audioContext=null,micAnalyser=null,waveFrame=null,micGain=null,musicGain=null,mixDestination=null,micSource=null,musicSource=null;
const esc=s=>String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function api(url,options={}){const r=await fetch(url,{...options,headers:{"Content-Type":"application/json",...(options.headers||{})}});const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||"Request failed");return data;}
async function refresh(){const st=await api("/api/status");$("#login-panel").hidden=st.admin;$("#studio").hidden=!st.admin;if(!st.admin)return;
$("#used").textContent=(st.usedBytes/1048576).toFixed(1)+" MB";$("#bar-fill").style.width=Math.min(100,st.usedBytes/st.maxBytes*100)+"%";
const settings=await api("/api/settings");$("#dj-toggle").textContent=settings.autoDj?"Turn Auto DJ off":"Turn Auto DJ on";$("#broadcast-note").textContent=settings.autoDj?"Auto DJ is enabled. Listener devices can play the station playlist.":"Auto DJ is paused.";$("#stream-status").textContent=settings.liveStreamConfigured?"LISTENER STREAM URL CONFIGURED":"LISTENER STREAM URL NOT CONFIGURED";$("#host-status").textContent=st.hostLive?"HOST LIVE":"MIC OFF";$("#studio-indicator").textContent=st.hostLive?"ON AIR":(st.autoDjRunning?"AUTO DJ ON AIR":"STANDBY");$("#broadcast-note").textContent=settings.autoDj?(st.autoDjRunning?"Auto DJ is broadcasting continuously from the server, even with zero listeners.":"Auto DJ is enabled but the server stream process is not currently running.") : "Auto DJ is paused.";
const tracks=await api("/api/tracks");const trackSelect=$("#studio-track");if(trackSelect){const selected=trackSelect.value;trackSelect.innerHTML='<option value="">Choose music from library</option>'+tracks.map(t=>'<option value="'+esc(t.url)+'">'+esc(t.name)+'</option>').join("");if(tracks.some(t=>t.url===selected))trackSelect.value=selected;}$("#track-list").innerHTML=tracks.map((t,i)=>'<div class="track-row playlist-row"><span class="playlist-name"><b>'+(i+1)+'. '+esc(t.name)+'</b><small>'+(t.size/1048576).toFixed(1)+' MB · '+(t.onAir===false?"OFF AIR":"ON AIR")+'</small></span><div class="playlist-actions"><button type="button" data-preview="'+esc(t.url)+'" data-title="'+esc(t.name)+'">Preview</button><button type="button" data-move-up="'+esc(t.id)+'" '+(i===0?"disabled":"")+' aria-label="Move up">↑</button><button type="button" data-move-down="'+esc(t.id)+'" '+(i===tracks.length-1?"disabled":"")+' aria-label="Move down">↓</button><button type="button" data-air="'+esc(t.id)+'" data-enabled="'+(t.onAir===false?"false":"true")+'">'+(t.onAir===false?"Put on air":"Take off air")+'</button><button type="button" data-track="'+esc(t.id)+'">Remove</button></div></div>').join("")||'<p class="hint">No tracks uploaded.</p>'
const news=await api("/api/news");$("#news-list").innerHTML=news.map(n=>'<div class="track-row"><span><b>'+esc(n.title)+'</b><br>'+esc(n.body)+'</span><button data-news="'+esc(n.id)+'">Delete</button></div>').join("")||'<p class="hint">No news published.</p>';
const shows=await api("/api/shows");$("#show-list").innerHTML=shows.map(s=>'<div class="track-row"><span><b>'+esc(s.title)+'</b> · '+esc(s.time)+'<br>'+esc(s.description)+'</span><button data-show="'+esc(s.id)+'">Delete</button></div>').join("")||'<p class="hint">No programmes added.</p>';
const audience=await api("/api/audience");
$("#audience-today").textContent=audience.today.visits||0;
$("#audience-total").textContent=audience.total.visits||0;
const countryNames=new Intl.DisplayNames(["en"],{type:"region"});
const countries=Object.entries(audience.total.countries||{}).sort((a,b)=>b[1]-a[1]);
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
$("#dj-toggle").onclick=async()=>{const s=await api("/api/settings");await api("/api/settings",{method:"PUT",body:JSON.stringify({autoDj:!s.autoDj})});refresh();};
$("#upload-form").onsubmit=async e=>{e.preventDefault();const file=$("#audio-file").files[0];if(!file)return;$("#upload-message").textContent="Uploading…";const fd=new FormData();fd.append("audio",file);const r=await fetch("/api/upload",{method:"POST",body:fd});const d=await r.json();$("#upload-message").textContent=r.ok?"Upload complete.":(d.error||"Upload failed.");if(r.ok)e.target.reset();refresh();};
$("#news-form").onsubmit=async e=>{e.preventDefault();try{await api("/api/news",{method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});e.target.reset();$("#news-message").textContent="News published on the listener website.";refresh();}catch(err){$("#news-message").textContent=err.message;}};
$("#show-form").onsubmit=async e=>{e.preventDefault();try{await api("/api/shows",{method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});e.target.reset();$("#show-message").textContent="Programme added to the listener website.";refresh();}catch(err){$("#show-message").textContent=err.message;}};
refresh().catch(e=>console.error(e));
function drawMicWaveform(){
  const canvas=$("#mic-waveform");if(!canvas||!micAnalyser)return;
  const ctx=canvas.getContext("2d"),buffer=new Uint8Array(micAnalyser.fftSize);
  const draw=()=>{if(!micAnalyser)return;waveFrame=requestAnimationFrame(draw);micAnalyser.getByteTimeDomainData(buffer);let sum=0;for(let i=0;i<buffer.length;i++){const v=(buffer[i]-128)/128;sum+=v*v;}const rms=Math.sqrt(sum/buffer.length);const duck=$("#auto-duck")?.checked!==false;const base=(Number($("#music-level")?.value||35)/100);if(musicGain&&duck){const target=base*(rms>0.035?0.16:1);musicGain.gain.setTargetAtTime(target,audioContext.currentTime,0.12);}const w=canvas.width,h=canvas.height;ctx.clearRect(0,0,w,h);ctx.strokeStyle="#263b59";ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(0,h/2);ctx.lineTo(w,h/2);ctx.stroke();ctx.strokeStyle="#e7b83f";ctx.lineWidth=3;ctx.beginPath();for(let i=0;i<buffer.length;i++){const x=i/(buffer.length-1)*w,y=buffer[i]/255*h;if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);}ctx.stroke();};draw();
}
function stopMicVisualizer(){if(waveFrame)cancelAnimationFrame(waveFrame);waveFrame=null;micAnalyser=null;if(audioContext){audioContext.close().catch(()=>{});audioContext=null;}micGain=null;musicGain=null;mixDestination=null;micSource=null;musicSource=null;const canvas=$("#mic-waveform");if(canvas){const ctx=canvas.getContext("2d");ctx.clearRect(0,0,canvas.width,canvas.height);}$("#wave-caption").textContent="MICROPHONE SIGNAL WAITING";}
async function startHostMic(){
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw Error("Microphone streaming is not supported in this browser. Use Chrome over HTTPS.");
  const token=await api("/api/live/token",{method:"POST"});
  hostStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
  audioContext=new (window.AudioContext||window.webkitAudioContext)();await audioContext.resume();micAnalyser=audioContext.createAnalyser();micAnalyser.fftSize=2048;micSource=audioContext.createMediaStreamSource(hostStream);micGain=audioContext.createGain();micGain.gain.value=Number($("#mic-level").value)/100;micSource.connect(micAnalyser);micSource.connect(micGain);musicGain=audioContext.createGain();musicGain.gain.value=Number($("#music-level").value)/100;const musicEl=$("#studio-music");musicSource=audioContext.createMediaElementSource(musicEl);musicSource.connect(musicGain);mixDestination=audioContext.createMediaStreamDestination();micGain.connect(mixDestination);musicGain.connect(mixDestination);musicGain.connect(audioContext.destination);drawMicWaveform();$("#wave-caption").textContent="LIVE MICROPHONE LEVEL — SPEAK TO SEE THE WAVE";
  const protocol=location.protocol==="https:"?"wss:":"ws:";
  hostSocket=new WebSocket(protocol+"//"+location.host+"/api/live?token="+encodeURIComponent(token.token));
  await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error("Live connection timed out. Please try again.")),10000);
    hostSocket.addEventListener("open",()=>{clearTimeout(timeout);resolve();},{once:true});
    hostSocket.addEventListener("error",()=>{clearTimeout(timeout);reject(Error("Could not connect to the broadcast server."));},{once:true});
  });
  const mime=["audio/webm;codecs=opus","audio/webm"].find(t=>MediaRecorder.isTypeSupported(t));
  hostRecorder=new MediaRecorder(mixDestination.stream,mime?{mimeType:mime}:{});
  hostRecorder.ondataavailable=e=>{if(e.data.size&&hostSocket?.readyState===WebSocket.OPEN)hostSocket.send(e.data);};
  hostRecorder.start(500);
  hostSocket.onclose=()=>{if(hostRecorder&&hostRecorder.state!=="inactive")stopHostMic();};
  $("#host-live").textContent="■ STOP LIVE";
  $("#host-status").textContent="HOST LIVE";$("#studio-indicator").textContent="ON AIR";
  $("#host-message").textContent="You are live. Your microphone and music deck are mixed into one broadcast. Press PLAY MUSIC to bring in a track.";
}
function stopHostMic(){
  const recorder=hostRecorder,socket=hostSocket,stream=hostStream;const oldMusic=$("#studio-music");if(oldMusic){oldMusic.pause();oldMusic.currentTime=0;const freshMusic=oldMusic.cloneNode();oldMusic.replaceWith(freshMusic);}stopMicVisualizer();
  hostRecorder=null;hostSocket=null;hostStream=null;
  if(recorder&&recorder.state!=="inactive")recorder.stop();
  if(stream)stream.getTracks().forEach(t=>t.stop());
  if(socket&&socket.readyState<2)socket.close();
  $("#host-live").textContent="🎙 GO LIVE";
  $("#host-status").textContent="MIC OFF";$("#studio-indicator").textContent="AUTO DJ";
  $("#host-message").textContent="Live microphone stopped. Auto DJ will resume if enabled.";
}
$("#studio-track").onchange=()=>{const el=$("#studio-music");el.pause();el.src=$("#studio-track").value;el.load();};
$("#music-play").onclick=async()=>{const el=$("#studio-music");if(!el.src){$("#host-message").textContent="Choose a track from the music deck first.";return;}try{if(audioContext)await audioContext.resume();await el.play();$("#host-message").textContent=hostRecorder?"Music is playing in the live broadcast mix.":"Music preview is playing. Go LIVE to broadcast the mixed audio.";}catch(e){$("#host-message").textContent="Could not play this track. Select it again and retry.";}};
$("#music-stop").onclick=()=>{$("#studio-music").pause();$("#studio-music").currentTime=0;};
$("#auto-duck").onchange=e=>{if(musicGain&&audioContext&&!e.target.checked)musicGain.gain.setTargetAtTime(Number($("#music-level").value)/100,audioContext.currentTime,0.08);};
$("#music-level").oninput=e=>{const v=Number(e.target.value);$("#music-level-value").textContent=v+"%";if(musicGain)musicGain.gain.setTargetAtTime(v/100,audioContext.currentTime,0.04);};
$("#mic-level").oninput=e=>{const v=Number(e.target.value);$("#mic-level-value").textContent=v+"%";if(micGain)micGain.gain.setTargetAtTime(v/100,audioContext.currentTime,0.04);};
$("#host-live").onclick=async()=>{
  if(hostRecorder){stopHostMic();return;}
  $("#host-message").textContent="Requesting microphone permission and connecting…";
  try{await startHostMic();}
  catch(error){if(hostStream)hostStream.getTracks().forEach(t=>t.stop());if(hostSocket)hostSocket.close();const oldMusic=$("#studio-music");if(oldMusic){oldMusic.pause();oldMusic.currentTime=0;oldMusic.replaceWith(oldMusic.cloneNode());}hostStream=null;hostSocket=null;hostRecorder=null;stopMicVisualizer();$("#host-status").textContent="MIC OFF";$("#studio-indicator").textContent="STANDBY";$("#host-live").textContent="🎙 GO LIVE";$("#host-message").textContent=error.message;}
};
window.addEventListener("beforeunload",()=>{if(hostRecorder)stopHostMic();});
