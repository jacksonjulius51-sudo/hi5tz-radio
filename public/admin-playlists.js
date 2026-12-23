(()=>{"use strict";
const $=s=>document.querySelector(s);
const api=async(url,options={})=>{const headers={...(options.headers||{})};if(options.body&&!(options.body instanceof FormData))headers["Content-Type"]="application/json";const r=await fetch(url,{...options,headers,credentials:"same-origin",cache:"no-store"});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||"Request failed");return d;};
const note=m=>{const el=$("#playlist-message");if(el)el.textContent=m;};
const selected=()=>Array.from(document.querySelectorAll("#track-list [data-select-track]:checked")).map(x=>x.dataset.selectTrack);
let data={playlists:[],activePlaylistId:"",repeatMode:"normal"};
function render(){
 const select=$("#playlist-select");if(!select)return;
 select.innerHTML='<option value="">All ON AIR music (library order)</option>'+data.playlists.map(p=>'<option value="'+p.id.replace(/&/g,"&amp;").replace(/"/g,"&quot;")+'">'+p.name.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")+' ('+p.trackIds.length+')</option>').join("");
 select.value=data.activePlaylistId||"";
 $("#repeat-mode").value=data.repeatMode||"normal";
 const active=data.playlists.find(p=>p.id===data.activePlaylistId);
 $("#playlist-active-note").textContent=active?"Active broadcast playlist: "+active.name+" · "+active.trackIds.length+" songs.":"No named playlist selected. Auto DJ uses all ON AIR songs in library order.";
}
async function load(){try{data=await api("/api/music/playlists");render();}catch(e){note("Playlist manager: "+e.message);}}
$("#playlist-create").onclick=async()=>{const name=$("#playlist-name").value.trim(),ids=selected();if(!name){note("Enter a playlist name first.");return;}if(!ids.length){note("Select one or more songs in the ON AIR playlist below.");return;}try{const r=await api("/api/music/playlists",{method:"POST",body:JSON.stringify({name,trackIds:ids})});$("#playlist-name").value="";await api("/api/music/playlists/active",{method:"PUT",body:JSON.stringify({playlistId:r.playlist.id})});note("Playlist created and activated: "+r.playlist.name);await load();}catch(e){note(e.message);}};
$("#playlist-save").onclick=async()=>{const id=$("#playlist-select").value,ids=selected();if(!id){note("Choose a named playlist first.");return;}if(!ids.length){note("Select one or more songs in the library to replace this playlist's contents.");return;}try{await api("/api/music/playlists/"+encodeURIComponent(id),{method:"PUT",body:JSON.stringify({trackIds:ids})});note("Playlist songs updated.");await load();}catch(e){note(e.message);}};
$("#playlist-activate").onclick=async()=>{try{const id=$("#playlist-select").value;await api("/api/music/playlists/active",{method:"PUT",body:JSON.stringify({playlistId:id})});note(id?"Playlist activated. Auto DJ will use this playlist.":"All ON AIR library music selected.");await load();}catch(e){note(e.message);}};
$("#playlist-delete").onclick=async()=>{const id=$("#playlist-select").value;if(!id){note("Choose a named playlist to delete.");return;}if(!confirm("Delete this playlist? The songs in your Music Library will not be deleted."))return;try{await api("/api/music/playlists/"+encodeURIComponent(id),{method:"DELETE"});note("Playlist deleted. Music files remain in the library.");await load();}catch(e){note(e.message);}};
$("#repeat-mode").onchange=async()=>{try{const r=await api("/api/music/automation",{method:"PUT",body:JSON.stringify({repeatMode:$("#repeat-mode").value})});note("Auto DJ mode saved: "+r.repeatMode.replace("-"," ").toUpperCase()+". The broadcast engine is applying it.");await load();}catch(e){note(e.message);await load();}};
load();setInterval(()=>{if(!$("#studio")||!$("#studio").hidden)load();},20000);
})();