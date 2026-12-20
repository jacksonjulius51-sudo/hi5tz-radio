(() => {
  const studio=document.getElementById("studio");
  if(!studio)return;
  const section=document.createElement("section");
  section.className="panel virtual-studio-panel";
  section.innerHTML='<p class="eyebrow">HI5TZ ON-AIR STUDIO · MASTER CONTROL</p>'+
    '<div class="vstudio-head"><div><h2>Virtual Broadcast Studio</h2><p>Live microphone · two music decks · audio mixer · station master</p></div><span id="vs-onair-badge" class="vs-badge">● CHECKING</span></div>'+
    '<div class="vs-status-strip"><div><small>ON-AIR SOURCE</small><strong id="vs-source">Checking connection</strong></div><div><small>STREAM ENGINE</small><strong id="vs-engine">Checking</strong></div><div><small>MICROPHONE</small><strong id="vs-mic-state">Not connected</strong></div></div>'+
    '<div class="vs-console"><div class="vs-decks">'+
    '<article class="vs-deck"><div class="vs-deck-head"><span>DECK A</span><b id="vs-a-state">READY</b></div><label>Choose music track<select id="vs-a-track"><option value="">Select from music library</option></select></label><div class="vs-track-name" id="vs-a-name">No track loaded</div><div class="vs-deck-buttons"><button type="button" id="vs-a-play">▶ PLAY</button><button type="button" id="vs-a-stop" class="vs-dark">■ STOP</button></div><label class="vs-slider-label">Deck A level <output id="vs-a-vol-out">80%</output><input id="vs-a-vol" type="range" min="0" max="100" value="80"></label></article>'+
    '<article class="vs-deck"><div class="vs-deck-head"><span>DECK B</span><b id="vs-b-state">READY</b></div><label>Choose music track<select id="vs-b-track"><option value="">Select from music library</option></select></label><div class="vs-track-name" id="vs-b-name">No track loaded</div><div class="vs-deck-buttons"><button type="button" id="vs-b-play">▶ PLAY</button><button type="button" id="vs-b-stop" class="vs-dark">■ STOP</button></div><label class="vs-slider-label">Deck B level <output id="vs-b-vol-out">80%</output><input id="vs-b-vol" type="range" min="0" max="100" value="80"></label></article></div>'+
    '<div class="vs-mixer"><div class="vs-mixer-title"><div><small>LIVE AUDIO MIXER</small><h3>Channel control</h3></div><span>OUTPUT METER</span></div><div class="vs-meter"><span id="vs-meter-fill"></span></div>'+
    '<label class="vs-slider-label">Crossfader <output id="vs-cross-out">CENTER</output><input id="vs-cross" type="range" min="-100" max="100" value="0"></label>'+
    '<div class="vs-channel-row"><div><strong>MIC CHANNEL</strong><small id="vs-mic-label">Microphone input</small></div><button type="button" id="vs-mic-mute" class="vs-dark" disabled>MIC MUTED</button></div>'+
    '<label class="vs-slider-label">Microphone gain <output id="vs-mic-vol-out">100%</output><input id="vs-mic-vol" type="range" min="0" max="150" value="100"></label>'+
    '<div class="vs-master"><div><strong>MASTER OUTPUT</strong><output id="vs-master-out">85%</output></div><input id="vs-master-vol" type="range" min="0" max="100" value="85"></div>'+
    '<label class="vs-monitor"><input id="vs-monitor" type="checkbox"> Monitor sound through this device (headphones recommended)</label></div>'+
    '<div class="vs-mic-panel"><div><small>LIVE MICROPHONE INPUT</small><h3>Presenter microphone</h3><p id="vs-mic-help">Connect your microphone when you are ready to go live.</p></div><label>Input device<select id="vs-mic-device"><option value="">Default microphone</option></select></label>'+
    '<div class="vs-actions"><button type="button" id="vs-go-live" class="vs-live-button">● GO LIVE</button><button type="button" id="vs-end-live" class="vs-end-button" disabled>■ END LIVE</button><button type="button" id="vs-refresh" class="vs-refresh-button">REFRESH STATUS & MUSIC</button></div><p id="vs-message" role="status" aria-live="polite">Ready. Live broadcast requires microphone permission and a configured station stream.</p></div></div>'+
    '<p class="vs-footnote">The microphone and both playing decks are mixed in your browser and sent to HI5TZ Radio. Auto DJ pauses during your live broadcast and resumes after you end it. Keep this admin page open while broadcasting.</p>';
  studio.prepend(section);
  const $=id=>document.getElementById(id);
  const audio={A:new Audio(),B:new Audio()};
  const gains={A:null,B:null};
  let context=null,destination=null,master=null,micGain=null,micStream=null,micSource=null,analyser=null;
  let recorder=null,socket=null,meterFrame=0,muted=true,live=false,tracks=[];
  audio.A.preload=audio.B.preload="metadata";
  audio.A.crossOrigin=audio.B.crossOrigin="same-origin";
  async function api(url,options={}){
    const response=await fetch(url,{...options,headers:{"Content-Type":"application/json",...(options.headers||{})}});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.error||"Request failed");
    return data;
  }
  function message(text){$("vs-message").textContent=text;}
  function updateDeckGain(){
    if(!gains.A||!gains.B)return;
    const cross=Number($("vs-cross").value)/100;
    gains.A.gain.setTargetAtTime(Number($("vs-a-vol").value)/100*(cross>0?1-cross:1),context.currentTime,.025);
    gains.B.gain.setTargetAtTime(Number($("vs-b-vol").value)/100*(cross<0?1+cross:1),context.currentTime,.025);
    $("vs-a-vol-out").textContent=$("vs-a-vol").value+"%";
    $("vs-b-vol-out").textContent=$("vs-b-vol").value+"%";
    $("vs-cross-out").textContent=cross===0?"CENTER":cross<0?"A "+Math.abs(Math.round(cross*100))+"%":"B "+Math.round(cross*100)+"%";
  }
  function updateMicGain(){
    if(micGain&&context)micGain.gain.setTargetAtTime(muted?0:Number($("vs-mic-vol").value)/100,context.currentTime,.025);
    $("vs-mic-vol-out").textContent=$("vs-mic-vol").value+"%";
    $("vs-mic-mute").textContent=muted?"MIC MUTED":"MIC LIVE";
    $("vs-mic-state").textContent=micStream?(muted?"Connected · muted":"Connected · live"):"Not connected";
    $("vs-mic-mute").classList.toggle("vs-unmuted",!muted);
  }
  function updateMaster(){
    if(master&&context)master.gain.setTargetAtTime(Number($("vs-master-vol").value)/100,context.currentTime,.025);
    $("vs-master-out").textContent=$("vs-master-vol").value+"%";
  }
  async function ensureGraph(){
    if(!context){
      const AudioCtx=window.AudioContext||window.webkitAudioContext;
      if(!AudioCtx)throw new Error("This browser does not support the audio mixer. Please use an updated Chrome browser.");
      context=new AudioCtx();destination=context.createMediaStreamDestination();master=context.createGain();analyser=context.createAnalyser();analyser.fftSize=256;
      master.connect(destination);master.connect(analyser);
      for(const deck of ["A","B"]){const source=context.createMediaElementSource(audio[deck]);gains[deck]=context.createGain();source.connect(gains[deck]);gains[deck].connect(master);}
      micGain=context.createGain();micGain.connect(master);
      $("vs-monitor").onchange=()=>{try{if($("vs-monitor").checked)master.connect(context.destination);else master.disconnect(context.destination);}catch(error){console.warn(error);}};
      updateDeckGain();updateMicGain();updateMaster();
      const samples=new Uint8Array(analyser.frequencyBinCount);
      const draw=()=>{if(!analyser)return;analyser.getByteTimeDomainData(samples);let sum=0;for(const n of samples){const v=(n-128)/128;sum+=v*v;}const rms=Math.sqrt(sum/samples.length);$("vs-meter-fill").style.width=Math.min(100,Math.max(2,rms*260))+"%";meterFrame=requestAnimationFrame(draw);};
      draw();
    }
    await context.resume();
  }
  async function refreshTracks(){
    tracks=await api("/api/tracks");
    for(const deck of ["A","B"]){
      const select=$("vs-"+deck.toLowerCase()+"-track"),current=select.value;
      select.innerHTML='<option value="">Select from music library</option>'+tracks.map(t=>'<option value="'+String(t.id).replace(/"/g,"&quot;")+'">'+String(t.name).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]))+(t.onAir===false?" · OFF AIR":"")+'</option>').join("");
      if(tracks.some(t=>t.id===current))select.value=current;
    }
  }
  function loadDeck(deck){
    const select=$("vs-"+deck.toLowerCase()+"-track"),track=tracks.find(t=>t.id===select.value);
    audio[deck].pause();
    if(!track){audio[deck].removeAttribute("src");$("vs-"+deck.toLowerCase()+"-name").textContent="No track loaded";return;}
    audio[deck].src=track.url;audio[deck].load();$("vs-"+deck.toLowerCase()+"-name").textContent=track.name+(track.onAir===false?" · Not in Auto DJ playlist":"");
  }
  async function refreshDevices(){
    if(!navigator.mediaDevices?.enumerateDevices)return;
    const inputs=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==="audioinput");
    const select=$("vs-mic-device"),chosen=select.value;
    select.innerHTML='<option value="">Default microphone</option>'+inputs.map((d,i)=>'<option value="'+d.deviceId.replace(/"/g,"&quot;")+'">'+String(d.label||("Microphone "+(i+1))).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]))+'</option>').join("");
    if(inputs.some(d=>d.deviceId===chosen))select.value=chosen;
  }
  async function refreshStatus(){
    try{
      const st=await api("/api/status"),source=st.hostLive?"LIVE PRESENTER":st.dwNewsLive?"DW KISWAHILI RELAY":st.autoDjRunning?"AUTO DJ":"STANDBY";
      $("vs-source").textContent=source;$("vs-engine").textContent=st.hostLive?"Live audio connected":st.dwNewsLive?"External relay active":st.autoDjRunning?"Automated stream running":"Stream idle";
      $("vs-onair-badge").textContent=st.hostLive?"● LIVE ON AIR":st.dwNewsLive?"● DW ON AIR":st.autoDjRunning?"● AUTO DJ ON AIR":"● OFF AIR";
      $("vs-onair-badge").className="vs-badge "+(st.hostLive?"vs-live":st.dwNewsLive||st.autoDjRunning?"vs-active":"");
      if(!live){$("vs-go-live").disabled=!!st.hostLive||!!st.dwNewsLive;$("vs-go-live").textContent=st.dwNewsLive?"DW RELAY ON AIR":st.hostLive?"LIVE SOURCE BUSY":"● GO LIVE";}
    }catch(error){$("vs-engine").textContent="Status unavailable";}
  }
  function cleanupLocal(){
    live=false;
    if(recorder&&recorder.state!=="inactive"){try{recorder.stop();}catch{}}
    recorder=null;
    if(socket){socket.onclose=null;if(socket.readyState<2)socket.close();socket=null;}
    if(micStream){micStream.getTracks().forEach(track=>track.stop());micStream=null;}
    if(micSource){try{micSource.disconnect();}catch{}micSource=null;}
    muted=true;updateMicGain();
    $("vs-go-live").disabled=false;$("vs-go-live").textContent="● GO LIVE";$("vs-go-live").classList.remove("vs-button-live");$("vs-end-live").disabled=true;
    $("vs-mic-help").textContent="Connect your microphone when you are ready to go live.";
  }
  async function startLive(){
    if(live)return;
    $("vs-go-live").disabled=true;message("Requesting microphone permission…");
    try{
      if(!navigator.mediaDevices?.getUserMedia)throw new Error("Microphone access requires HTTPS and a modern browser.");
      const deviceId=$("vs-mic-device").value;
      const constraints={audio:deviceId?{deviceId:{exact:deviceId},echoCancellation:false,noiseSuppression:false,autoGainControl:false}:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}};
      micStream=await navigator.mediaDevices.getUserMedia(constraints);await refreshDevices();await ensureGraph();
      micSource=context.createMediaStreamSource(micStream);micSource.connect(micGain);muted=false;updateMicGain();
      const tokenData=await api("/api/live/token",{method:"POST",body:"{}"});
      const scheme=location.protocol==="https:"?"wss:":"ws:";
      socket=new WebSocket(scheme+"//"+location.host+"/api/live?token="+encodeURIComponent(tokenData.token));
      await new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(new Error("Live audio connection timed out. Check the station stream service.")),12000);
        socket.onopen=()=>{clearTimeout(timeout);resolve();};
        socket.onerror=()=>{clearTimeout(timeout);reject(new Error("Could not connect to the live broadcast server."));};
        socket.onclose=event=>{clearTimeout(timeout);if(!live)reject(new Error(event.reason||"Live connection closed."));};
      });
      if(!window.MediaRecorder)throw new Error("This browser does not support live audio recording. Update Chrome or use another modern browser.");
      const mime=["audio/webm;codecs=opus","audio/webm"].find(type=>MediaRecorder.isTypeSupported(type));
      recorder=new MediaRecorder(destination.stream,mime?{mimeType:mime,audioBitsPerSecond:128000}:{audioBitsPerSecond:128000});
      recorder.ondataavailable=event=>{if(event.data.size&&socket?.readyState===WebSocket.OPEN)socket.send(event.data);};
      recorder.onerror=event=>message("Microphone encoder error: "+(event.error?.message||"unknown error"));
      recorder.start(250);live=true;socket.onclose=()=>{if(live){cleanupLocal();message("Live stream connection ended. Check the station stream before going live again.");refreshStatus();}};muted=false;updateMicGain();
      $("vs-go-live").textContent="● YOU ARE LIVE";$("vs-go-live").classList.add("vs-button-live");$("vs-go-live").disabled=true;$("vs-end-live").disabled=false;
      $("vs-mic-help").textContent="Your microphone mix is being sent to the HI5TZ Radio stream.";
      message("YOU ARE LIVE. Your mic and any playing music decks are now on air. Keep this page open.");await refreshStatus();
    }catch(error){
      if(socket&&socket.readyState<2)socket.close();cleanupLocal();$("vs-go-live").disabled=false;
      message(error.message||"Could not start the live broadcast.");await refreshStatus();
    }
  }
  async function endLive(){
    $("vs-end-live").disabled=true;message("Ending live broadcast and returning control to Auto DJ…");
    try{await api("/api/live/stop",{method:"POST",body:"{}"});}catch(error){message("Stop command: "+error.message);}
    cleanupLocal();await refreshStatus();message("Live broadcast ended. Auto DJ will resume if it is enabled.");
  }
  $("vs-a-track").onchange=()=>loadDeck("A");$("vs-b-track").onchange=()=>loadDeck("B");
  for(const deck of ["A","B"]){
    $("vs-"+deck.toLowerCase()+"-play").onclick=async()=>{try{await ensureGraph();if(!audio[deck].src)loadDeck(deck);if(!audio[deck].src)throw new Error("Choose a track first.");await audio[deck].play();$("vs-"+deck.toLowerCase()+"-state").textContent="PLAYING";$("vs-"+deck.toLowerCase()+"-state").style.color="#6ce0a5";}catch(error){message(error.message);}};
    $("vs-"+deck.toLowerCase()+"-stop").onclick=()=>{audio[deck].pause();audio[deck].currentTime=0;$("vs-"+deck.toLowerCase()+"-state").textContent="STOPPED";$("vs-"+deck.toLowerCase()+"-state").style.color="";};
    audio[deck].onended=()=>{$("vs-"+deck.toLowerCase()+"-state").textContent="ENDED";$("vs-"+deck.toLowerCase()+"-state").style.color="";};
  }
  $("vs-a-vol").oninput=updateDeckGain;$("vs-b-vol").oninput=updateDeckGain;$("vs-cross").oninput=updateDeckGain;
  $("vs-mic-vol").oninput=updateMicGain;$("vs-master-vol").oninput=updateMaster;
  $("vs-mic-mute").onclick=()=>{muted=!muted;updateMicGain();message(muted?"Microphone muted. Music decks remain on air.":"Microphone unmuted and live.");};
  $("vs-go-live").onclick=startLive;$("vs-end-live").onclick=endLive;
  $("vs-refresh").onclick=async()=>{try{await refreshTracks();await refreshDevices();await refreshStatus();message("Studio controls refreshed.");}catch(error){message(error.message);}};
  $("vs-mic-device").onchange=()=>{if(live)message("End the live broadcast before changing microphone input.");};
  $("vs-monitor").checked=false;
  const observer=new MutationObserver(async()=>{if(!studio.hidden){try{await refreshTracks();await refreshDevices();await refreshStatus();}catch(error){message(error.message);}}});
  observer.observe(studio,{attributes:true,attributeFilter:["hidden"]});
  if(!studio.hidden)refreshTracks().then(refreshDevices).then(refreshStatus).catch(error=>message(error.message));
  const statusTimer=setInterval(()=>{if(!studio.hidden)refreshStatus();},5000);
  window.addEventListener("beforeunload",()=>{if(socket&&socket.readyState<2)socket.close();if(micStream)micStream.getTracks().forEach(t=>t.stop());if(meterFrame)cancelAnimationFrame(meterFrame);clearInterval(statusTimer);});
})();