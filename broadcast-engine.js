"use strict";
const http=require("http"),fs=require("fs"),path=require("path"),crypto=require("crypto"),net=require("net");
const {spawn}=require("child_process");
const {S3Client}=require("@aws-sdk/client-s3");
const {Upload}=require("@aws-sdk/lib-storage");
const PORT=Number(process.env.PORT||3001),TOKEN=process.env.BROADCAST_ENGINE_TOKEN||"";
const CONFIG_URL=process.env.BROADCAST_CONFIG_URL||"",FFMPEG=process.env.FFMPEG_PATH||"ffmpeg";
const HOST=process.env.ICECAST_HOST||"hi5tz-radio-icecast-stream.railway.internal";
const ICECAST_PORT=Number(process.env.ICECAST_PORT||8000),MOUNT=process.env.ICECAST_MOUNT||"/stream";
const PASSWORD=process.env.ICECAST_SOURCE_PASSWORD||"",ACTIVE=process.env.BROADCAST_ENGINE_ACTIVE==="true";
const REDIS_HOST=process.env.REDIS_HOST||"",REDIS_PORT=Number(process.env.REDIS_PORT||6379),LEASE_KEY="hi5tz:broadcast:leader",LEASE_OWNER=crypto.randomUUID();
let leader=false,leaseBusy=false,radioJamboFailedKey="",activeRadioJamboKey="";
const ready=()=>!!(process.env.S3_ENDPOINT&&process.env.S3_BUCKET&&process.env.AWS_ACCESS_KEY_ID&&process.env.AWS_SECRET_ACCESS_KEY);
const s3=new S3Client({region:process.env.S3_REGION||"auto",endpoint:process.env.S3_ENDPOINT,credentials:ready()?{accessKeyId:process.env.AWS_ACCESS_KEY_ID,secretAccessKey:process.env.AWS_SECRET_ACCESS_KEY}:undefined});
let config=null,processOnAir=null,recording=null,recordingFile=null,mode="Standby",slotKey=null,holdUntil=0,lastIds="",lastFirstTrackId="",playlistRefreshAt=0,autoDjPreparing=false,playlistPreparing=false,handledPriorityRequestId='',refreshing=false,refreshAgain=false,warmTrackPromise=null,warmTrackFile=null,warmTrackId="",statusSyncBusy=false,statusSyncAgain=false,configRetryTimer=null,autoDjRemainingFiles=[];
const playlist="/tmp/hi5tz-autodj-playlist.txt",normalizedDir="/tmp/hi5tz-autodj-normalized",target=()=>"icecast://source:"+encodeURIComponent(PASSWORD)+"@"+HOST+":"+ICECAST_PORT+MOUNT;
const log=(...x)=>console.log(new Date().toISOString(),...x),auth=req=>!!TOKEN&&req.headers.authorization==="Bearer "+TOKEN;
function redisCommand(parts){return new Promise((resolve,reject)=>{if(!REDIS_HOST)return reject(new Error("REDIS_HOST is not configured"));const socket=net.createConnection({host:REDIS_HOST,port:REDIS_PORT});let data="",done=false;const finish=(err,value)=>{if(done)return;done=true;socket.destroy();err?reject(err):resolve(value);};const args=parts.map(v=>String(v));const payload="*"+args.length+"\r\n"+args.map(v=>"$"+Buffer.byteLength(v)+"\r\n"+v+"\r\n").join("");socket.setTimeout(2500,()=>finish(new Error("Redis command timed out")));socket.once("error",e=>finish(e));socket.once("connect",()=>socket.write(payload));socket.on("data",chunk=>{data+=chunk.toString();const end=data.indexOf("\r\n");if(end<0)return;const line=data.slice(0,end);if(line.startsWith("+"))finish(null,line.slice(1));else if(line.startsWith("-"))finish(new Error("Redis: "+line.slice(1)));else if(line.startsWith(":"))finish(null,Number(line.slice(1)));else if(line.startsWith("$")){const n=Number(line.slice(1));if(n===-1)finish(null,null);else if(data.length>=end+2+n+2)finish(null,data.slice(end+2,end+2+n));}});});}
async function leadershipTick(){if(!ACTIVE||leaseBusy)return;leaseBusy=true;try{let ok=false;if(leader){const renewed=await redisCommand(["EVAL","if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('pexpire',KEYS[1],20000) else return 0 end","1",LEASE_KEY,LEASE_OWNER]);ok=renewed===1;}else{const acquired=await redisCommand(["SET",LEASE_KEY,LEASE_OWNER,"NX","PX","20000"]);ok=acquired==="OK";}if(ok&&!leader){leader=true;log("Broadcast leadership acquired; this replica is ON AIR controller.");await refresh();}else if(!ok&&leader){leader=false;log("Broadcast leadership lost; stopping local audio output.");stopMain("Leadership lease lost");slotKey=null;stopRecording("Leadership lease lost");setMode("Standby");}}catch(error){if(leader){leader=false;stopMain("Coordination service unavailable");slotKey=null;stopRecording("Coordination service unavailable");setMode("Standby");}log("Broadcast coordination unavailable:",error.message);}finally{leaseBusy=false;}}
log("FFmpeg startup probe deferred; playback checks the encoder when the first track is prepared.");
function apiUrl(pathname){return CONFIG_URL.replace(/\/internal\/broadcast\/config\/?$/,"")+pathname;}
function tz(){return Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:"Africa/Dar_es_Salaam",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(new Date()).filter(x=>x.type!=="literal").map(x=>[x.type,x.value]));}
async function postStatus(){if(!leader||!CONFIG_URL||!TOKEN)return;if(statusSyncBusy){statusSyncAgain=true;return;}statusSyncBusy=true;const body={mode,autoDjRunning:mode==="Auto DJ",dwRelayOnAir:mode==="Scheduled DW relay",recordingActive:!!recording,priorityRequestId:handledPriorityRequestId};try{const r=await fetch(apiUrl("/internal/broadcast/status"),{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+TOKEN},body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error("HTTP "+r.status);}catch(e){log("Status sync failed:",e.message);}finally{statusSyncBusy=false;if(statusSyncAgain){statusSyncAgain=false;setTimeout(postStatus,1000);}}}
function setMode(v){
 if(mode!==v){mode=v;log("Mode:",v);}
 postStatus();
}
function stopMain(reason){if(!processOnAir)return;const c=processOnAir;processOnAir=null;log("Stopping",mode,reason);c.kill("SIGTERM");}
function stopRecording(reason){if(!recording)return;const c=recording;recording=null;recordingFile=null;log("Stop relay recorder:",reason);c.kill("SIGTERM");}
function handleStreamError(child,label,chunk){const message=String(chunk).trim();log(label+":",message.slice(0,300));if(/broken pipe|connection refused|connection reset|i\/o error|error writing header|http error 403|403 forbidden|access denied|server returned 5\d\d/i.test(message)&&processOnAir===child){processOnAir=null;child.kill("SIGTERM");slotKey=null;stopRecording("DW relay output lost");setMode("Standby");log(label+" output lost; restarting broadcast automatically.");setTimeout(reconcile,0);}}
async function getConfig(){const r=await fetch(CONFIG_URL,{headers:{authorization:"Bearer "+TOKEN,"cache-control":"no-cache"},signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error("Config HTTP "+r.status);config=await r.json();if(config.handledPriorityRequestId)handledPriorityRequestId=String(config.handledPriorityRequestId);else if(config.priorityRequestId&&!config.priorityRequestAt)handledPriorityRequestId=String(config.priorityRequestId);const base=new URL(CONFIG_URL).origin;config.tracks=(config.tracks||[]).map(track=>({...track,url:track.url?new URL(track.url,base).href:""}));}
function runFfmpeg(args){
 return new Promise((resolve,reject)=>{
  const child=spawn(FFMPEG,["-nostdin",...args],{stdio:["ignore","ignore","pipe"]});let stderr="",settled=false;
  const prepTimeoutMs=Math.max(120000,Number(process.env.MAX_TRACK_PREP_SECONDS||900)*1000);const timer=setTimeout(()=>{if(settled)return;settled=true;child.kill("SIGKILL");reject(new Error("FFmpeg timed out while preparing track audio after "+Math.round(prepTimeoutMs/1000)+" seconds."));},prepTimeoutMs);
  child.stderr.on("data",b=>{stderr=(stderr+String(b)).slice(-3000);});
  child.once("error",e=>{if(settled)return;settled=true;clearTimeout(timer);reject(new Error("FFmpeg could not start: "+e.message));});
  child.once("exit",(code,signal)=>{if(settled)return;settled=true;clearTimeout(timer);code===0?resolve():reject(new Error((stderr.trim()||"FFmpeg exited "+code+" ("+signal+")").slice(-1200)));});
 });
}
async function normalizeTrack(track){
 fs.mkdirSync(normalizedDir,{recursive:true});
 const name=crypto.createHash("sha1").update(String(track.id)).digest("hex")+".mp3";
 const output=path.join(normalizedDir,name),temp=output+".tmp";
 if(fs.existsSync(output)&&fs.statSync(output).size>4096)return output;
 try{
  const trackUrl=String(track.url||"");if(!(trackUrl.startsWith("https://")||trackUrl.startsWith("http://")))throw Error("Track URL is missing or invalid");
  let probe=null,lastProbeError=null;
  for(let attempt=1;attempt<=4;attempt++){
   try{
    probe=await fetch(trackUrl,{headers:{range:"bytes=0-1023"},signal:AbortSignal.timeout(30000)});
    if(!probe.ok)throw Error("Audio source returned HTTP "+probe.status);
    break;
   }catch(error){
    lastProbeError=error;
    if(probe?.body)try{await probe.body.cancel();}catch{}
    if(attempt===4)throw lastProbeError;
    const wait=attempt*2000;
    log("Auto DJ source retry",attempt,"of 3:",String(track.name||track.id),error.message,"waiting",wait,"ms");
    await new Promise(resolve=>setTimeout(resolve,wait));
   }
  }
  const range=probe.headers.get("content-range")||"";
  const totalMatch=range.match(/\/(\d+)$/),totalBytes=totalMatch?Number(totalMatch[1]):0;
  log("Auto DJ source check:",String(track.name||track.id),"HTTP",probe.status,"type",probe.headers.get("content-type")||"unknown","size",totalBytes||"unknown");
  const maxTrackBytes=Number(process.env.MAX_AUTODJ_TRACK_BYTES||512*1024*1024);if(totalBytes>maxTrackBytes)throw Error("Skipped oversized mix (>"+Math.round(maxTrackBytes/1024/1024)+" MB) to protect Auto DJ resources.");
  if(probe.body)await probe.body.cancel();
  let transcodeError=null;
  for(let attempt=1;attempt<=3;attempt++){
   try{
    await runFfmpeg(["-y","-hide_banner","-loglevel","error","-rw_timeout","120000000","-reconnect","1","-reconnect_streamed","1","-reconnect_delay_max","5","-i",trackUrl,"-vn","-threads","1","-ac","2","-ar","44100","-c:a","libmp3lame","-b:a","128k","-f","mp3",temp]);
    transcodeError=null;break;
   }catch(error){
    transcodeError=error;try{fs.unlinkSync(temp);}catch{}
    if(attempt===3)throw transcodeError;
    const wait=attempt*3000;
    log("Auto DJ decode retry",attempt,"of 2:",String(track.name||track.id),error.message,"waiting",wait,"ms");
    await new Promise(resolve=>setTimeout(resolve,wait));
   }
  }
  if(!fs.existsSync(temp)||fs.statSync(temp).size<4096)throw Error("Decoded audio file is empty or too small");
  fs.renameSync(temp,output);return output;
 }catch(error){try{fs.unlinkSync(temp);}catch{}throw error;}
}
function warmAutoDjFirstTrack(){
 if(warmTrackFile&&fs.existsSync(warmTrackFile))return Promise.resolve(warmTrackFile);
 if(warmTrackPromise||!ACTIVE||!config?.autoDj||!config.tracks?.length)return warmTrackPromise;
 const priorityId=mode==="Admin track broadcast"?String(config.priorityTrackId||""):"";
 const tracks=config.tracks.filter(track=>!priorityId||String(track.id)!==priorityId);
 warmTrackPromise=(async()=>{
  for(const track of tracks){
   if(!ACTIVE||!config?.autoDj)return null;
   try{
    const file=await normalizeTrack(track);
    if(!ACTIVE||!config?.autoDj)return null;
    warmTrackFile=file;warmTrackId=String(track.id);
    log("Auto DJ handover track preloaded during relay:",String(track.name||track.id));
    return file;
   }catch(error){log("Auto DJ handover preload skipped:",String(track.name||track.id),error.message);}
  }
  log("Auto DJ handover preload found no playable track.");return null;
 })().finally(()=>{warmTrackPromise=null;});
 return warmTrackPromise;
}
function launchAutoDjFirstTrack(file){
 const c=spawn(FFMPEG,["-hide_banner","-loglevel","warning","-re",...(config?.repeatMode==="repeat-one"||config?.repeatMode==="repeat-all"?["-stream_loop","-1"]:[]),"-i",file,"-c:a","copy","-content_type","audio/mpeg","-f","mp3",target()],{stdio:["ignore","ignore","pipe"]});
 processOnAir=c;setMode("Auto DJ");c.stderr.on("data",b=>handleStreamError(c,"AutoDJ",b));
 c.on("exit",()=>{if(processOnAir!==c)return;processOnAir=null;setMode("Standby");setTimeout(reconcile,0);});
 c.on("error",e=>{log("AutoDJ first-track error:",e.message);if(processOnAir===c)processOnAir=null;setMode("Standby");setTimeout(reconcile,4000);});
}
function launchAutoDjPlaylist(){
 if(!autoDjRemainingFiles.length&&fs.existsSync(playlist)){
  autoDjRemainingFiles=fs.readFileSync(playlist,"utf8").split(/\r?\n/).map(line=>line.match(/^file '(.*)'$/)?.[1]).filter(Boolean);
 }
 const file=autoDjRemainingFiles.shift();
 if(!file){lastIds="";playlistRefreshAt=0;setMode("Standby");setTimeout(reconcile,0);return;}
 // Play one file per encoder process. This creates safe song boundaries where
 // the server-backed Admin Up Next queue can take control without cutting a song.
 const c=spawn(FFMPEG,["-hide_banner","-loglevel","warning","-re","-i",file,"-c:a","copy","-content_type","audio/mpeg","-f","mp3",target()],{stdio:["ignore","ignore","pipe"]});
 processOnAir=c;setMode("Auto DJ");c.stderr.on("data",b=>handleStreamError(c,"AutoDJ",b));
 c.on("exit",()=>{if(processOnAir!==c)return;processOnAir=null;setMode("Standby");setTimeout(reconcile,0);});
 c.on("error",e=>{log("AutoDJ error:",e.message);if(processOnAir===c)processOnAir=null;setMode("Standby");setTimeout(reconcile,4000);});
}
async function fileDigest(file){
 return new Promise((resolve,reject)=>{
  const hash=crypto.createHash("sha1"),stream=fs.createReadStream(file);
  stream.on("data",chunk=>hash.update(chunk));stream.on("end",()=>resolve(hash.digest("hex")));stream.on("error",reject);
 });
}
async function prepareRemainingTracks(tracks,normalized,ids){
 if(playlistPreparing)return;
 playlistPreparing=true;
 try{
  const seenFiles=new Set();
  for(const file of normalized)seenFiles.add(await fileDigest(file));
  for(let i=0;i<tracks.length;i++){
   if(!ACTIVE||!config?.autoDj||slotKey||Date.now()<holdUntil||(config.priorityRequestId&&config.priorityRequestId!==handledPriorityRequestId)||config.tracks.map(t=>t.id).join("|")!==ids){
    log("Background Auto DJ preparation paused; broadcast priority or playlist changed.");return;
   }
   const track=tracks[i];
   try{
    const file=await normalizeTrack(track),digest=await fileDigest(file);
    if(seenFiles.has(digest)){log("Auto DJ duplicate audio skipped:",String(track.name||track.id));continue;}
    seenFiles.add(digest);normalized.push(file);log("Auto DJ track prepared:",String(track.name||track.id));
   }catch(error){log("AutoDJ track skipped:",String(track.name||track.id),error.message);}
  }
  if(normalized.length<2&&config?.repeatMode!=="repeat-all"){
   fs.writeFileSync(playlist,"");
   lastIds=ids;playlistRefreshAt=Date.now()+5*60*1000;
   log("Auto DJ needs at least two different playable music tracks; single-track looping is disabled.");
   return;
  }
  if(config?.repeatMode==="shuffle"){for(let i=normalized.length-1;i>0;i--){const j=crypto.randomInt(i+1);[normalized[i],normalized[j]]=[normalized[j],normalized[i]];}}
  // The first normalized file is already on air when background preparation
  // runs. Keep only the remaining files so Auto DJ never repeats that opener.
  const remainingFiles=normalized.length&&tracks.length?normalized.slice(1):normalized;
  autoDjRemainingFiles=remainingFiles.slice();
  fs.writeFileSync(playlist,remainingFiles.map(file=>"file '"+file.replace(/\\/g,"/").replace(/'/g,"'\\''")+"'").join("\n")+(remainingFiles.length?"\n":""));
  lastIds=ids;playlistRefreshAt=Date.now()+45*60*1000;
  log("Shuffled Auto DJ queue ready:",normalized.length,"remaining different tracks; the next cycle will choose a fresh opening track.");
  if(!processOnAir&&config?.autoDj)setTimeout(startAutoDj,300);
 }catch(error){log("Background Auto DJ preparation failed:",error.message);}
 finally{playlistPreparing=false;if(!processOnAir&&(config?.autoDj||(config?.priorityRequestId&&config.priorityRequestId!==handledPriorityRequestId))){log("Playlist preparation finished while broadcast is idle; restarting the on-air scheduler.");setTimeout(reconcile,1500);}}
}
async function startAutoDj(){
 if(!ACTIVE||!leader||!PASSWORD||!config||!config.autoDj||!config.tracks?.length||Date.now()<holdUntil||slotKey||processOnAir||autoDjPreparing||playlistPreparing||(config.priorityRequestId&&config.priorityRequestId!==handledPriorityRequestId))return;
 autoDjPreparing=true;
 try{
  if(warmTrackPromise)await warmTrackPromise;
  const uniqueTracks=[...new Map(config.tracks.filter(t=>t&&t.id).map(t=>[String(t.id),t])).values()];
  const ids=uniqueTracks.map(t=>t.id).join("|");
  if(config.repeatMode==="repeat-one"){
   const track=uniqueTracks[0];if(!track)return;
   const file=await normalizeTrack(track);
   if(!config.autoDj||Date.now()<holdUntil||slotKey||processOnAir)return;
   lastFirstTrackId=track.id;lastIds=ids;log("Repeat One active:",String(track.name||track.id));launchAutoDjFirstTrack(file);return;
  }
  if(config.repeatMode==="repeat-all"&&uniqueTracks.length>1&&(ids!==lastIds||!fs.existsSync(playlist)||Date.now()>playlistRefreshAt)){
   autoDjPreparing=false;setTimeout(()=>prepareRemainingTracks(uniqueTracks,[],ids),0);return;
  }
  // Use the track decoded during the Admin broadcast immediately at handover.
  // This avoids a second download/transcode after the Admin song ends.
  if(config.repeatMode==="repeat-all"&&warmTrackFile){warmTrackFile=null;warmTrackId="";}
  if(warmTrackFile&&fs.existsSync(warmTrackFile)){
   const file=warmTrackFile,warmedId=warmTrackId;
   warmTrackFile=null;warmTrackId="";
   if(!config.autoDj||Date.now()<holdUntil||slotKey||processOnAir)return;
   lastFirstTrackId=warmedId;
   log("Starting preloaded Auto DJ handover track immediately:",warmedId);
   launchAutoDjFirstTrack(file);
   autoDjPreparing=false;
   setTimeout(()=>prepareRemainingTracks(uniqueTracks.filter(t=>String(t.id)!==warmedId),[file],ids),0);
   return;
  }
  if(ids!==lastIds||!fs.existsSync(playlist)||Date.now()>playlistRefreshAt){
   log("Preparing Auto DJ first track while the rest of the library loads:",uniqueTracks.length,"tracks");
   let firstFile=null,firstIndex=-1;
   const candidateOrder=uniqueTracks.map((_,i)=>i);
   if(config.repeatMode==="shuffle"){for(let i=candidateOrder.length-1;i>0;i--){const j=crypto.randomInt(i+1);[candidateOrder[i],candidateOrder[j]]=[candidateOrder[j],candidateOrder[i]];}}
   if(candidateOrder.length>1&&uniqueTracks[candidateOrder[0]].id===lastFirstTrackId){[candidateOrder[0],candidateOrder[1]]=[candidateOrder[1],candidateOrder[0]];}
   for(const i of candidateOrder){
    if(config.priorityRequestId&&config.priorityRequestId!==handledPriorityRequestId){log("Admin broadcast requested; Auto DJ preparation paused.");setTimeout(reconcile,0);return;}
    const track=uniqueTracks[i];
    try{firstFile=await normalizeTrack(track);firstIndex=i;log("First Auto DJ track ready:",String(track.name||track.id));break;}
    catch(error){log("AutoDJ first-track candidate skipped:",String(track.name||track.id),error.message);}
   }
   if(!firstFile)throw Error("No playable tracks could be prepared; check uploaded audio files and storage links.");
   fs.writeFileSync(playlist,"");
   if(!config.autoDj||Date.now()<holdUntil||slotKey||processOnAir)return;
   lastFirstTrackId=uniqueTracks[firstIndex].id;
   log("Starting HI5TZ Auto DJ with a randomized opening track; preparing the remaining queue in the background.");
   launchAutoDjFirstTrack(firstFile);
   autoDjPreparing=false;
   setTimeout(()=>prepareRemainingTracks(uniqueTracks.filter((_,i)=>i!==firstIndex),[firstFile],ids),0);
   return;
  }
  if(fs.existsSync(playlist)&&fs.statSync(playlist).size<10)return;
  log("Starting shuffled Auto DJ playlist:",uniqueTracks.length,"library tracks");
  launchAutoDjPlaylist();
 }catch(error){
  log("AutoDJ preparation failed:",error.message);
  if(!processOnAir&&config?.autoDj)setTimeout(reconcile,10000);
 }finally{
  autoDjPreparing=false;
  if(config?.priorityRequestId&&config.priorityRequestId!==handledPriorityRequestId&&!slotKey&&!processOnAir)setTimeout(reconcile,0);
 }
}
async function finalizeRecording(file,slot,sk,sourceLabel="DW Kiswahili"){
 if(!file||!fs.existsSync(file))return;
 if(recordingFile===file)recordingFile=null;
 try{
  const size=fs.statSync(file).size;if(size<4096||!ready())throw Error("Storage unavailable or recording too small");
  const id=crypto.randomUUID(),key="dw-recordings/"+id+".mp3";
  const task=new Upload({client:s3,params:{Bucket:process.env.S3_BUCKET,Key:key,Body:fs.createReadStream(file),ContentType:"audio/mpeg"},queueSize:2,partSize:10*1024*1024,leavePartsOnError:false});await task.done();
  const displayName=sourceLabel==="DW Kiswahili"?"DW Kiswahili · "+slot.label:sourceLabel+" · "+slot.label;
  const r=await fetch(apiUrl("/internal/broadcast/recordings"),{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+TOKEN},body:JSON.stringify({id,name:displayName,slot:slot.label,slotKey:sk,storageKey:key,size}),signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error("Archive metadata HTTP "+r.status);log(sourceLabel+" relay recording saved; website applies 12-hour expiry.");
 }catch(e){log(sourceLabel+" recording save failed:",e.message);}finally{try{fs.unlinkSync(file);}catch{}}
}
function startRecorder(url,slot,sk,sourceLabel="DW Kiswahili"){
 if(!ready()||recording)return;
 const file=path.join("/tmp","hi5tz-relay-"+Date.now()+".mp3");
 const c=spawn(FFMPEG,["-hide_banner","-loglevel","warning","-reconnect","1","-reconnect_streamed","1","-reconnect_delay_max","5","-i",url,"-vn","-c:a","libmp3lame","-b:a","128k","-f","mp3",file],{stdio:["ignore","ignore","pipe"]});
 recording=c;recordingFile=file;log(sourceLabel+" relay recording started:",slot.label);
 c.stderr.on("data",b=>log(sourceLabel+" recorder:",String(b).trim().slice(0,300)));
 c.on("exit",()=>{if(recording===c)recording=null;finalizeRecording(file,slot,sk,sourceLabel);});
 c.on("error",e=>{log(sourceLabel+" recorder error:",e.message);if(recording===c)recording=null;finalizeRecording(file,slot,sk,sourceLabel);});
}
function currentSlot(){
 if(!config?.dwEnabled)return null;const p=tz(),mins=Number(p.hour)*60+Number(p.minute);
 return (config.slots||[]).find(s=>{const d=mins-(s.hour*60+s.minute);return d>=0&&d<s.durationMinutes;})||null;
}
function startDw(slot,sk){
 if(!ACTIVE||!leader||!PASSWORD||!config?.dwStreamUrl||!/^https:\/\//i.test(config.dwStreamUrl))return;
 if(processOnAir&&mode!=="Scheduled DW relay")stopMain("DW schedule handover");
 if(processOnAir)return; slotKey=sk;const c=spawn(FFMPEG,["-hide_banner","-loglevel","warning","-reconnect","1","-reconnect_streamed","1","-reconnect_delay_max","5","-i",config.dwStreamUrl,"-vn","-af","aresample=44100,highpass=f=35,lowpass=f=7500,afftdn=nf=-35:tn=1,loudnorm=I=-18:TP=-2:LRA=11","-c:a","libmp3lame","-b:a","128k","-content_type","audio/mpeg","-f","mp3",target()],{stdio:["ignore","ignore","pipe"]});
 processOnAir=c;setMode("Scheduled DW relay");warmAutoDjFirstTrack();
 c.stderr.on("data",b=>handleStreamError(c,"DW relay",b));
 c.on("exit",()=>{if(processOnAir!==c)return;processOnAir=null;slotKey=null;stopRecording("DW relay ended");setMode("Standby");setTimeout(reconcile,0);});
 c.on("error",e=>{log("DW relay error:",e.message);if(processOnAir===c)processOnAir=null;slotKey=null;stopRecording("DW relay error");setMode("Standby");setTimeout(reconcile,0);});
 const p=tz(),elapsed=Number(p.hour)*60+Number(p.minute)-slot.hour*60-slot.minute;
 setTimeout(()=>{if(slotKey===sk){slotKey=null;stopMain("DW slot complete");stopRecording("DW slot complete");setMode("Standby");setTimeout(reconcile,0);}},Math.max(1000,(slot.durationMinutes-elapsed)*60000-Number(p.second)*1000));
}
async function playPriorityTrack(){
 const requestId=String(config?.priorityRequestId||"");
 if(!requestId||requestId===handledPriorityRequestId||!config?.priorityTrackId||!ACTIVE||!leader||!PASSWORD||slotKey||Date.now()<holdUntil||(processOnAir&&mode!=="Auto DJ")||autoDjPreparing)return;
 const track=config.tracks?.find(item=>item.id===config.priorityTrackId);
 if(!track){log("Admin broadcast request waiting: selected track is not yet available in the ON AIR library.");return;}
 autoDjPreparing=true;
 try{
  log("Preparing admin-selected broadcast:",String(track.name||track.id));
  let prepTimer;
  const file=await Promise.race([
   normalizeTrack(track),
   new Promise((_,reject)=>{prepTimer=setTimeout(()=>reject(new Error("Admin track preparation exceeded 180 seconds; keeping the current Auto DJ stream active.")),180000);})
  ]).finally(()=>clearTimeout(prepTimer));
  if(String(config?.priorityRequestId||"")!==requestId||slotKey||Date.now()<holdUntil)return;
  // Keep Auto DJ on air while the selected file is downloading and being transcoded.
  // Only switch the Icecast source after the normalized MP3 is ready.
  if(processOnAir&&mode==="Auto DJ"){stopMain("Admin-selected track is prepared; switching live source");setMode("Standby");}
  const c=spawn(FFMPEG,["-hide_banner","-loglevel","warning","-re","-i",file,"-vn","-c:a","copy","-content_type","audio/mpeg","-f","mp3",target()],{stdio:["ignore","ignore","pipe"]});
  processOnAir=c;handledPriorityRequestId=requestId;setMode("Admin track broadcast");
  // Prepare the next Auto DJ track while the Admin-selected song is playing,
  // so listeners do not lose the Icecast mount while the next track is decoded.
  warmAutoDjFirstTrack();
  c.stderr.on("data",b=>handleStreamError(c,"Admin track",b));
  c.on("exit",()=>{if(processOnAir!==c)return;processOnAir=null;if(track.musicRecordingId){fetch(apiUrl("/internal/broadcast/music-recording-finished"),{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+TOKEN},body:JSON.stringify({requestId}),signal:AbortSignal.timeout(8000)}).catch(e=>log("Music recording broadcast completion sync:",e.message));}setMode("Standby");setTimeout(reconcile,0);});
  c.on("error",e=>{log("Admin track broadcast error:",e.message);if(processOnAir===c)processOnAir=null;setMode("Standby");setTimeout(reconcile,0);});
 }catch(e){
  if(/exceeded 30 seconds/.test(e.message)){
   handledPriorityRequestId=requestId;
   log("Admin-selected track took too long to prepare; skipping this request and resuming Auto DJ.");
   setTimeout(reconcile,0);
  }else{
   log("Admin track broadcast failed; request will be retried:",e.message);
   setTimeout(reconcile,5000);
  }
 }
 finally{autoDjPreparing=false;}
}
async function playQueuedTrack(){
 const queued=config?.upNextQueue?.[0];
 if(!queued?.id||!ACTIVE||!leader||!PASSWORD||slotKey||Date.now()<holdUntil||processOnAir||autoDjPreparing)return;
 const track=queued;autoDjPreparing=true;
 try{
  log("Preparing Admin Play Next track:",String(track.name||track.id));
  let timer;
  const file=await Promise.race([
   normalizeTrack(track),
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error("Play Next track preparation exceeded 180 seconds.")),180000);})
  ]).finally(()=>clearTimeout(timer));
  if(config?.upNextQueue?.[0]?.id!==track.id||slotKey||Date.now()<holdUntil||processOnAir)return;
  const c=spawn(FFMPEG,["-hide_banner","-loglevel","warning","-re","-i",file,"-vn","-c:a","copy","-content_type","audio/mpeg","-f","mp3",target()],{stdio:["ignore","ignore","pipe"]});
  processOnAir=c;setMode("Admin Play Next");
  c.stderr.on("data",b=>handleStreamError(c,"Admin Play Next",b));
  const complete=()=>fetch(apiUrl("/internal/broadcast/queue/complete"),{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+TOKEN},body:JSON.stringify({trackId:track.id}),signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)throw Error("Queue completion HTTP "+r.status);}).catch(e=>log("Play Next queue completion sync failed:",e.message));
  c.on("exit",()=>{if(processOnAir!==c)return;processOnAir=null;complete();setMode("Standby");setTimeout(reconcile,0);});
  c.on("error",e=>{log("Admin Play Next broadcast error:",e.message);if(processOnAir===c)processOnAir=null;setMode("Standby");setTimeout(reconcile,4000);});
 }catch(e){log("Admin Play Next preparation failed; keeping the queue item for retry:",e.message);setTimeout(reconcile,10000);}
 finally{autoDjPreparing=false;}
}
function radioJamboSlot(){
 if(process.env.RADIO_JAMBO_ENABLED!=="true")return null;
 const url=String(process.env.RADIO_JAMBO_STREAM_URL||"").trim();
 if(!/^https:\/\//i.test(url))return null;
 const p=tz(),mins=Number(p.hour)*60+Number(p.minute),start=23*60+15,end=5*60;
 // Overnight slot: 23:15 through 05:00 in Africa/Dar_es_Salaam.
 if(mins>=start){
  return {url,key:p.year+"-"+p.month+"-"+p.day+"-radio-jambo",elapsed:mins-start,remaining:1440-mins+end};
 }
 if(mins<end){
  const previousDay=new Date(Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day))-86400000);
  const dayKey=previousDay.toISOString().slice(0,10);
  return {url,key:dayKey+"-radio-jambo",elapsed:1440-start+mins,remaining:end-mins};
 }
 return null;
}
async function completeRadioJamboSchedule(){
 config.autoDj=true;config.manualBroadcast=null;config.priorityTrackId="";config.priorityRequestId="";
 try{
  const r=await fetch(apiUrl("/internal/broadcast/radio-jambo-ended"),{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+TOKEN},body:"{}",signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw Error("HTTP "+r.status);
  log("Radio Jambo schedule ended; Auto DJ enabled automatically without admin action.");
 }catch(err){log("Radio Jambo ended; using in-memory Auto DJ fallback while settings sync retries:",err.message);}
 slotKey=null;stopMain("Radio Jambo programme ended");stopRecording("Radio Jambo programme ended");setMode("Standby");setTimeout(reconcile,0);
}
function startRadioJambo(slot){
 if(!ACTIVE||!leader||!PASSWORD||!slot)return;
 if(processOnAir&&mode!=="Scheduled Radio Jambo relay")stopMain("Radio Jambo schedule handover");
 if(processOnAir)return;
 const c=spawn(FFMPEG,["-hide_banner","-loglevel","warning","-rw_timeout","15000000","-reconnect","1","-reconnect_streamed","1","-reconnect_delay_max","5","-i",slot.url,"-vn","-c:a","libmp3lame","-b:a","128k","-content_type","audio/mpeg","-f","mp3",target()],{stdio:["ignore","ignore","pipe"]});
 slotKey=slot.key;activeRadioJamboKey=slot.key;processOnAir=c;setMode("Scheduled Radio Jambo relay");warmAutoDjFirstTrack();
 c.stderr.on("data",b=>handleStreamError(c,"Radio Jambo relay",b));
 c.on("exit",(code)=>{if(processOnAir!==c)return;processOnAir=null;stopRecording("Radio Jambo relay ended");radioJamboFailedKey=slot.key;slotKey=null;setMode("Standby");log("Radio Jambo relay ended unexpectedly; Auto DJ fallback enabled for this schedule window.",code);setTimeout(reconcile,0);});
 c.on("error",err=>{if(processOnAir!==c)return;processOnAir=null;stopRecording("Radio Jambo relay error");radioJamboFailedKey=slot.key;slotKey=null;log("Radio Jambo relay error:",err.message);setMode("Standby");setTimeout(reconcile,0);});
 setTimeout(()=>{if(slotKey===slot.key&&processOnAir===c){completeRadioJamboSchedule();}},Math.max(1000,(slot.remaining)*60000-(Number(tz().second)*1000)));
}
function startManualShow(show){
 if(!ACTIVE||!leader||!PASSWORD||!show?.streamUrl||!/^https:\/\//i.test(show.streamUrl)||processOnAir||Date.now()<holdUntil)return;
 const c=spawn(FFMPEG,["-hide_banner","-loglevel","warning","-reconnect","1","-reconnect_streamed","1","-reconnect_delay_max","5","-i",show.streamUrl,"-vn","-c:a","libmp3lame","-b:a","128k","-content_type","audio/mpeg","-f","mp3",target()],{stdio:["ignore","ignore","pipe"]});
 processOnAir=c;slotKey=null;setMode("Manual show: "+String(show.label||"Other show").slice(0,80));warmAutoDjFirstTrack();
 c.stderr.on("data",b=>handleStreamError(c,"Manual show",b));
 c.on("exit",()=>{if(processOnAir!==c)return;processOnAir=null;setMode("Standby");setTimeout(reconcile,2500);});
 c.on("error",err=>{log("Manual show relay error:",err.message);if(processOnAir===c)processOnAir=null;setMode("Standby");setTimeout(reconcile,4000);});
}
function reconcile(){
 if(!ACTIVE||!leader||!config)return;
 // DW is the absolute scheduled priority, including over Radio Jambo and presenter holds.
 const scheduledDw=currentSlot();
 if(scheduledDw&&config.dwStreamUrl){
  const p=tz(),sk=p.year+"-"+p.month+"-"+p.day+"-"+scheduledDw.hour;
  if(!(slotKey===sk&&mode==="Scheduled DW relay")){
   startDw(scheduledDw,sk);
  }
  if(mode==="Scheduled DW relay"||slotKey===sk)return;
 }
 // Keep an active DW relay protected even if its schedule configuration refreshes.
 if(slotKey&&mode==="Scheduled DW relay")return;
 // Scheduled Radio Jambo outranks presenter holds, manual shows, selected tracks and Auto DJ.
 const jambo=radioJamboSlot();
 if(jambo&&radioJamboFailedKey!==jambo.key){
  if(!(slotKey===jambo.key&&mode==="Scheduled Radio Jambo relay"))startRadioJambo(jambo);
  if(mode==="Scheduled Radio Jambo relay"||slotKey===jambo.key)return;
 }
 if(slotKey)return;
 if(Date.now()<holdUntil)return;
 const manual=config.manualBroadcast||null;
 if(manual?.mode==="show"){if(!processOnAir)startManualShow(manual);return;}
 if(config.priorityRequestId&&config.priorityRequestId!==handledPriorityRequestId){
  const requestedTrack=config.tracks?.find(item=>item.id===config.priorityTrackId);
  if(!requestedTrack){handledPriorityRequestId=config.priorityRequestId;log("Ignoring stale admin broadcast request: selected track is missing from the ON AIR library; Auto DJ may continue.");postStatus();}
  else{
   // Keep the current Auto DJ source on air while the Admin track is prepared.
   // playPriorityTrack switches sources only after the replacement MP3 is ready.
   if((!processOnAir||mode==="Auto DJ")&&!autoDjPreparing)playPriorityTrack();
   return;
  }
 }
 // Consume the editable Admin queue only at a song boundary; never interrupt
 // a current song or a scheduled relay.
 if(!processOnAir&&config.upNextQueue?.length){playQueuedTrack();return;}
 if(manual?.mode==="autoDj"){if(!processOnAir)startAutoDj();return;}
 if(!processOnAir&&config.autoDj)startAutoDj();else if(!processOnAir)setMode("Standby");
}
async function refresh(){
 if(refreshing){refreshAgain=true;return;}refreshing=true;
 try{
  do{
   refreshAgain=false;
   const previous=config?.tracks?.map(t=>t.id).join("|")||"",oldAuto=!!config?.autoDj,oldRepeat=config?.repeatMode||"normal",oldPlaylist=config?.activePlaylistId||"",oldPriority=config?.priorityRequestId||"",oldManual=config?.manualBroadcast?.requestId||"";
   await getConfig();
   const next=config.tracks?.map(t=>t.id).join("|")||"",newPriority=config.priorityRequestId||"",newManual=config?.manualBroadcast?.requestId||"";
   if(ACTIVE&&processOnAir&&newManual!==oldManual&&mode!=="Scheduled DW relay"&&mode!=="Scheduled Radio Jambo relay"){stopMain("Admin changed the broadcast source");slotKey=null;setMode("Standby");}
   else if(ACTIVE&&processOnAir&&newPriority!==oldPriority&&mode!=="Auto DJ"&&mode!=="Scheduled DW relay"&&mode!=="Scheduled Radio Jambo relay"){stopMain("Admin selected a track for broadcast");setMode("Standby");}
   else if(ACTIVE&&processOnAir&&mode==="Auto DJ"&&(previous!==next||oldAuto!==!!config.autoDj||oldRepeat!==(config.repeatMode||"normal")||oldPlaylist!==(config.activePlaylistId||""))){
    // Preserve the song already reaching Icecast. Apply playlist changes at
    // the next track boundary rather than restarting the live source.
    autoDjRemainingFiles=[];lastIds="";playlistRefreshAt=0;
    try{fs.writeFileSync(playlist,"");}catch{}
    log("Playlist updated; current song will finish before the new order takes effect.");
   }
   reconcile();
  }while(refreshAgain);
 }catch(e){log("Config refresh failed; retrying in 5 seconds:",e.message);if(configRetryTimer)clearTimeout(configRetryTimer);configRetryTimer=setTimeout(()=>{configRetryTimer=null;refresh();},5000);}
 finally{refreshing=false;if(refreshAgain)setTimeout(refresh,0);}
}
http.createServer((req,res)=>{
 if(req.url==="/health"){res.writeHead(200,{"content-type":"application/json"});return res.end(JSON.stringify({ok:true,active:ACTIVE,leader,mode,configConnected:!!config,trackCount:config?.tracks?.length||0,icecastConfigured:!!PASSWORD,storageReady:ready(),dwConfigured:!!config?.dwStreamUrl}));}
 if(req.url==="/status"){res.writeHead(200,{"content-type":"application/json"});return res.end(JSON.stringify({mode,active:ACTIVE,leader,held:Date.now()<holdUntil,recordingActive:!!recording}));}
 if(req.url==="/control/refresh"&&req.method==="POST"){
  if(!auth(req)){res.writeHead(401);return res.end();}
  // Invalidate the prepared queue and force a fresh config read without
  // interrupting the current Icecast source. Admin priority playback takes
  // over only after playPriorityTrack() has prepared its replacement MP3.
  lastIds="";playlistRefreshAt=0;
  refresh().catch(error=>log("Admin-triggered broadcast refresh failed:",error.message));
  res.writeHead(200,{"content-type":"application/json"});return res.end('{"ok":true,"message":"Playlist refresh accepted"}');
 }
 if(req.url==="/control/hold"&&req.method==="POST"){if(!auth(req)){res.writeHead(401);return res.end();}if(mode==="Scheduled DW relay"||mode==="Scheduled Radio Jambo relay"){res.writeHead(409);return res.end("Scheduled relay is on air");}holdUntil=Date.now()+45000;stopMain("Presenter microphone priority");setMode("Paused for live presenter");res.writeHead(200);return res.end('{"ok":true}');}
 if(req.url==="/control/release"&&req.method==="POST"){if(!auth(req)){res.writeHead(401);return res.end();}holdUntil=0;setMode("Standby");res.writeHead(200);res.end('{"ok":true}');setTimeout(reconcile,500);return;}
 res.writeHead(404);res.end();
}).listen(PORT,"0.0.0.0",()=>log("HI5TZ Broadcast Engine listening",PORT,"active",ACTIVE));
setInterval(refresh,15000);setInterval(leadershipTick,5000);setTimeout(leadershipTick,1000);setInterval(()=>{if(holdUntil&&Date.now()>=holdUntil){holdUntil=0;log("Presenter hold expired");setMode("Standby");reconcile();}},5000);setInterval(()=>{if(!ACTIVE||!leader||!config||Date.now()<holdUntil)return;if(slotKey&&!processOnAir){log("Recovery: clearing stale broadcast slot lock.");slotKey=null;}if(!processOnAir&&!slotKey&&!autoDjPreparing&&!playlistPreparing&&config.autoDj){log("Recovery watchdog: no source is on air; restarting scheduled broadcast/Auto DJ.");reconcile();}},5000);setInterval(postStatus,15000);refresh();