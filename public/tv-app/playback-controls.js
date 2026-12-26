(()=>{"use strict";
const video=document.getElementById("video"),screen=document.querySelector(".player .screen"),player=document.getElementById("player");
if(!video||!screen||!player)return;
const RECENT="hi5tz-recent-v1";
let hideTimer=null,lastTap=0,lastKey={key:"",time:0},controlsVisible=false,externalPlaying=false;
video.controls=false;
const style=document.createElement("style");
style.textContent=`
.player .screen{position:relative;overflow:hidden}
#video{width:100%;height:100%;object-fit:contain}
.hi5tz-playback-controls{position:absolute;inset:auto 0 0;z-index:20;display:flex;align-items:center;justify-content:center;gap:10px;padding:18px 10px 10px;background:linear-gradient(transparent,rgba(2,8,20,.82));transition:opacity .22s ease,transform .22s ease}
.hi5tz-playback-controls button,.hi5tz-resume{border:1px solid rgba(218,177,75,.72);background:rgba(8,22,43,.94);color:#f6d889;border-radius:50%;width:42px;height:42px;padding:0;display:grid;place-items:center;font-size:0;font-weight:800;cursor:pointer;box-shadow:0 3px 14px #0008}
.hi5tz-playback-controls button svg{width:19px;height:19px;display:block}.hi5tz-playback-controls button:focus,.hi5tz-resume:focus{outline:3px solid #f3ca65;outline-offset:3px}
.hi5tz-playback-controls .hi5tz-control-main{background:#d9ae4d;color:#07172b}
.hi5tz-playback-controls.is-hidden{opacity:0;visibility:hidden;transform:translateY(8px);pointer-events:none}
.hi5tz-youtube-player{position:absolute;inset:0;width:100%;height:100%;border:0;background:#000;z-index:1;pointer-events:none}.hi5tz-youtube-surface{position:absolute;inset:0;z-index:2;background:transparent;touch-action:manipulation}
.hi5tz-resume-wrap{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:8px 0}
.hi5tz-resume-note{color:#b9c5d7;font-size:12px}
.player .screen.hi5tz-fullscreen{width:100vw;height:100vh;max-width:none;max-height:none;background:#000}
body.hi5tz-fullscreen-active{overflow:hidden}
body.watching-channel .hi5tz-volume,body.watching-channel .browse-hint,body.watching-channel #favorite-active,body.watching-channel #close-channel{display:none!important}@media(max-width:600px){.hi5tz-playback-controls{gap:8px;padding:14px 6px 8px}.hi5tz-playback-controls button{width:38px;height:38px}}
`;
document.head.appendChild(style);
const controls=document.createElement("div");controls.className="hi5tz-playback-controls";controls.setAttribute("aria-label","Live TV playback controls");
controls.innerHTML='<button type="button" data-action="previous" aria-label="Previous channel" title="Previous channel"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 5 9 12l9 7M6 5v14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button><button type="button" class="hi5tz-control-main" data-action="play" aria-label="Play or pause" title="Play or pause"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg></button><button type="button" data-action="next" aria-label="Next channel" title="Next channel"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 5 9 7-9 7M18 5v14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button><button type="button" data-action="fullscreen" aria-label="Full screen" title="Full screen"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button><button type="button" data-action="exit" aria-label="Close player" title="Close player"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button>';
controls.classList.add("is-hidden");screen.appendChild(controls);

function visible(){controlsVisible=true;controls.classList.remove("is-hidden");clearTimeout(hideTimer);if((!video.paused&&!video.ended)||externalPlaying)hideTimer=setTimeout(hide,4000)}
function hide(){controlsVisible=false;controls.classList.add("is-hidden")}window.hi5tzSetExternalPlaying=playing=>{externalPlaying=!!playing;if(externalPlaying)visible();else hide()};window.hi5tzShowPlaybackControls=visible;window.hi5tzHandleRemoteKey=key=>{if(!document.body.classList.contains("watching-channel"))return false;if(key==="ArrowUp"){switchChannel(-1);return true}if(key==="ArrowDown"){switchChannel(1);return true}if(key==="Enter"){if(controlsVisible)hide();else visible();return true}if(key==="ArrowLeft"||key==="ArrowRight"){const now=Date.now();if(lastKey.key===key&&now-lastKey.time<500){switchChannel(key==="ArrowLeft"?-1:1);lastKey={key:"",time:0}}else{lastKey={key,time:now};visible()}return true}return false};
function activeId(){try{const a=JSON.parse(localStorage.getItem(RECENT)||"[]");return Array.isArray(a)?a[0]||"":""}catch(_){return""}}
function channelButtons(){return [...document.querySelectorAll('#channel-grid [data-id],#discovery-shelves [data-id]')].filter((b,i,a)=>a.findIndex(x=>x.dataset.id===b.dataset.id)===i)}
function switchChannel(direction){const list=channelButtons();if(!list.length)return;const current=activeId();let i=list.findIndex(b=>decodeURIComponent(b.dataset.id)===current);if(i<0)i=direction>0?-1:0;const next=list[(i+direction+list.length)%list.length];if(next){next.click();visible()}}
function fullscreen(){if(document.fullscreenElement){document.exitFullscreen?.();return}const target=screen; if(target.requestFullscreen)target.requestFullscreen().catch(()=>{});else if(video.webkitEnterFullscreen)video.webkitEnterFullscreen();visible()}
controls.addEventListener("click",e=>{const b=e.target.closest("[data-action]");if(!b)return;const action=b.dataset.action;if(action==="previous")switchChannel(-1);if(action==="next")switchChannel(1);if(action==="play"){if(externalPlaying){const frame=screen.querySelector(".hi5tz-youtube-player");frame?.contentWindow?.postMessage(JSON.stringify({event:"command",func:"pauseVideo",args:[]}),"https://www.youtube-nocookie.com");externalPlaying=false;b.textContent="▶"}else if(video.dataset.externalPlayer==="true"){const frame=screen.querySelector(".hi5tz-youtube-player");frame?.contentWindow?.postMessage(JSON.stringify({event:"command",func:"playVideo",args:[]}),"https://www.youtube-nocookie.com");externalPlaying=true;b.textContent="Ⅱ"}else if(video.paused)video.play().catch(()=>{});else video.pause();visible()}if(action==="fullscreen")fullscreen();if(action==="exit"){if(document.fullscreenElement)document.exitFullscreen?.();else document.getElementById("close-channel")?.click()}});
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