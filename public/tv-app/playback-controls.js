(()=>{"use strict";
const video=document.getElementById("video"),screen=document.querySelector(".player .screen"),player=document.getElementById("player");
if(!video||!screen||!player)return;
const RECENT="hi5tz-recent-v1";
let hideTimer=null,lastTap=0,lastKey={key:"",time:0},controlsVisible=true;
video.controls=false;
const style=document.createElement("style");
style.textContent=`
.player .screen{position:relative;overflow:hidden}
#video{width:100%;height:100%;object-fit:contain}
.hi5tz-playback-controls{position:absolute;inset:auto 0 0;z-index:20;display:flex;align-items:center;justify-content:center;gap:10px;padding:54px 14px 16px;background:linear-gradient(transparent,rgba(2,8,20,.92));transition:opacity .22s ease}
.hi5tz-playback-controls button,.hi5tz-resume{border:1px solid rgba(218,177,75,.65);background:rgba(8,22,43,.92);color:#f6d889;border-radius:999px;padding:10px 15px;font-weight:800;cursor:pointer}
.hi5tz-playback-controls button:focus,.hi5tz-resume:focus{outline:3px solid #f3ca65;outline-offset:3px}
.hi5tz-playback-controls .hi5tz-control-main{background:#d9ae4d;color:#07172b}
.hi5tz-playback-controls.is-hidden{opacity:0;pointer-events:none}
.hi5tz-playback-hint{position:absolute;top:12px;left:12px;z-index:19;background:rgba(2,8,20,.75);color:#fff;padding:7px 10px;border-radius:8px;font-size:11px;letter-spacing:.08em;pointer-events:none}
.hi5tz-resume-wrap{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:8px 0}
.hi5tz-resume-note{color:#b9c5d7;font-size:12px}
.player .screen.hi5tz-fullscreen{width:100vw;height:100vh;max-width:none;max-height:none;background:#000}
body.hi5tz-fullscreen-active{overflow:hidden}
@media(max-width:600px){.hi5tz-playback-controls{gap:6px;padding:45px 6px 10px}.hi5tz-playback-controls button{padding:9px 10px;font-size:11px}}
`;
document.head.appendChild(style);
const controls=document.createElement("div");controls.className="hi5tz-playback-controls";controls.setAttribute("aria-label","Live TV playback controls");
controls.innerHTML='<button type="button" data-action="previous">◀ CHANNEL</button><button type="button" class="hi5tz-control-main" data-action="play">Ⅱ / ▶</button><button type="button" data-action="next">CHANNEL ▶</button><button type="button" data-action="fullscreen">FULL SCREEN</button><button type="button" data-action="exit">BACK</button>';
screen.appendChild(controls);
const hint=document.createElement("div");hint.className="hi5tz-playback-hint";hint.textContent="LIVE TV  ·  ↑↓ CHANNELS  ·  OK CONTROLS";screen.appendChild(hint);
function visible(){controlsVisible=true;controls.classList.remove("is-hidden");hint.hidden=false;clearTimeout(hideTimer);if(!video.paused&&!video.ended)hideTimer=setTimeout(hide,4000)}
function hide(){controlsVisible=false;controls.classList.add("is-hidden");hint.hidden=true}
function activeId(){try{const a=JSON.parse(localStorage.getItem(RECENT)||"[]");return Array.isArray(a)?a[0]||"":""}catch(_){return""}}
function channelButtons(){return [...document.querySelectorAll('#channel-grid [data-id],#discovery-shelves [data-id]')].filter((b,i,a)=>a.findIndex(x=>x.dataset.id===b.dataset.id)===i)}
function switchChannel(direction){const list=channelButtons();if(!list.length)return;const current=activeId();let i=list.findIndex(b=>decodeURIComponent(b.dataset.id)===current);if(i<0)i=direction>0?-1:0;const next=list[(i+direction+list.length)%list.length];if(next){next.click();visible()}}
function fullscreen(){if(document.fullscreenElement){document.exitFullscreen?.();return}const target=screen; if(target.requestFullscreen)target.requestFullscreen().catch(()=>{});else if(video.webkitEnterFullscreen)video.webkitEnterFullscreen();visible()}
controls.addEventListener("click",e=>{const b=e.target.closest("[data-action]");if(!b)return;const action=b.dataset.action;if(action==="previous")switchChannel(-1);if(action==="next")switchChannel(1);if(action==="play"){if(video.paused)video.play().catch(()=>{});else video.pause();visible()}if(action==="fullscreen")fullscreen();if(action==="exit"){if(document.fullscreenElement)document.exitFullscreen?.();else document.getElementById("close-channel")?.click()}});
video.addEventListener("play",visible);video.addEventListener("pause",visible);video.addEventListener("click",()=>{if(controlsVisible)hide();else visible()});
screen.addEventListener("pointerup",e=>{if(e.target.closest(".hi5tz-playback-controls"))return;const now=Date.now();if(now-lastTap<360){const r=screen.getBoundingClientRect();switchChannel(e.clientX<r.left+r.width/2?-1:1);lastTap=0}else lastTap=now;visible()});
document.addEventListener("keydown",e=>{
 if(!document.body.classList.contains("watching-channel"))return;
 const tag=(e.target&&e.target.tagName||"").toLowerCase();if(["input","textarea","select"].includes(tag))return;
 if(e.key==="ArrowUp"){e.preventDefault();switchChannel(-1);return}
 if(e.key==="ArrowDown"){e.preventDefault();switchChannel(1);return}
 if(e.key==="Enter"||e.key===" "||e.key==="MediaPlayPause"||e.key==="ContextMenu"){e.preventDefault();if(controlsVisible)hide();else visible();return}
 if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();const now=Date.now();if(lastKey.key===e.key&&now-lastKey.time<500){switchChannel(e.key==="ArrowLeft"?-1:1);lastKey={key:"",time:0}}else{lastKey={key:e.key,time:now};visible()}return}
 if(e.key==="Escape"&&document.fullscreenElement){document.exitFullscreen?.();visible()}
});
document.addEventListener("fullscreenchange",()=>{const full=!!document.fullscreenElement;document.body.classList.toggle("hi5tz-fullscreen-active",full);screen.classList.toggle("hi5tz-fullscreen",full);visible()});
const resumeWrap=document.createElement("div");resumeWrap.className="hi5tz-resume-wrap";
const head=player.querySelector(".section-head");if(head)head.insertAdjacentElement("afterend",resumeWrap);
function offerResume(){let id="";try{const a=JSON.parse(localStorage.getItem(RECENT)||"[]");id=Array.isArray(a)?a[0]||"":""}catch(_){}
 if(!id||resumeWrap.dataset.id===id)return;resumeWrap.dataset.id=id;
 const b=document.createElement("button");b.type="button";b.className="hi5tz-resume";b.textContent="▶ RESUME LAST CHANNEL";b.addEventListener("click",()=>{const card=channelButtons().find(x=>decodeURIComponent(x.dataset.id)===id);if(card)card.click();else{b.textContent="LAST CHANNEL NOT IN CURRENT CATALOGUE";b.disabled=true}});const note=document.createElement("span");note.className="hi5tz-resume-note";note.textContent="Your last watched channel is saved on this device.";resumeWrap.replaceChildren(b,note);
}
offerResume();
new MutationObserver(offerResume).observe(document.getElementById("channel-grid"),{childList:true,subtree:true});
})();