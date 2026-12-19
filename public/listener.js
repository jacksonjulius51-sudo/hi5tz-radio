const audio=document.querySelector("#audio"),play=document.querySelector("#play");
let tracks=[],index=0;
async function load(){try{const s=await fetch("/api/status").then(r=>r.json());const t=await fetch("/api/tracks").then(r=>r.json());tracks=t;if(s.liveStreamUrl){audio.src=s.liveStreamUrl;document.querySelector("#track-sub").textContent="Live broadcast";document.querySelector("#player-note").textContent="Connected to the HI5TZ live stream."; }else if(tracks.length){document.querySelector("#track-sub").textContent=tracks.length+" tracks in the Auto DJ library";document.querySelector("#player-note").textContent="Tap play to start the station playlist on this device."; } }catch(e){}}
function startTrack(){if(!tracks.length)return;audio.src=tracks[index].url;document.querySelector("#track-name").textContent=tracks[index].name;document.querySelector("#track-sub").textContent="HI5TZ Auto DJ";audio.play().catch(()=>{});}
play.addEventListener("click",()=>{if(audio.paused){if(!audio.src&&tracks.length)startTrack();else audio.play().catch(()=>{});}else audio.pause();});
audio.addEventListener("play",()=>play.textContent="Ⅱ");audio.addEventListener("pause",()=>play.textContent="▶");
audio.addEventListener("ended",()=>{index=(index+1)%tracks.length;startTrack();});
document.querySelector("#year").textContent=new Date().getFullYear();load();