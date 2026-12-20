import * as THREE from "https://esm.sh/three@0.160.0";
import { OrbitControls } from "https://esm.sh/three@0.160.0/examples/jsm/controls/OrbitControls.js";
import { VRButton } from "https://esm.sh/three@0.160.0/examples/jsm/webxr/VRButton.js";
const panel=document.querySelector(".virtual-studio-panel");
if(panel){
 const content=panel.querySelector(".admin-section-content")||panel;
 const shell=document.createElement("section");shell.className="vr-world-shell";
 shell.innerHTML='<div class="vr-world-head"><div><strong>HI5TZ VIRTUAL BROADCAST WORLD</strong><small>INTERACTIVE 3D RADIO STUDIO · WEBXR HEADSET SUPPORT</small></div><div class="vr-world-actions"><button id="vr-enter" class="vr-world-launch">ENTER 3D WORLD</button><button id="vr-reset">RESET VIEW</button></div></div><div id="vr-stage" class="vr-world-stage"><div class="vr-world-hud"><span>HI5TZ RADIO · BROADCAST FLOOR</span><span id="vr-mode">DESKTOP 3D MODE</span></div><div id="vr-button-slot" class="vr-button"></div></div><div class="vr-world-help"><span>Drag to look · Scroll to zoom · Click glowing equipment to open its controls.</span><span>For headset mode, use a WebXR-compatible headset and browser.</span></div>';
 content.prepend(shell);
 const stage=shell.querySelector("#vr-stage"),clickables=[],ray=new THREE.Raycaster(),pointer=new THREE.Vector2();
 let renderer,scene,camera,orbit,started=false;
 const mat=(color,emissive=0)=>new THREE.MeshStandardMaterial({color,emissive,metalness:.55,roughness:.4});
 function cube(name,pos,size,material,action){const m=new THREE.Mesh(new THREE.BoxGeometry(...size),material);m.name=name;m.position.set(...pos);m.castShadow=true;m.receiveShadow=true;scene.add(m);if(action){m.userData.action=action;clickables.push(m);}return m;}
 function strip(pos,size,color){return cube("LED",pos,size,new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:2.2}));}
 function textSprite(txt,pos,color){const c=document.createElement("canvas");c.width=512;c.height=128;const x=c.getContext("2d");x.font="bold 44px Arial";x.textAlign="center";x.fillStyle=color;x.shadowColor=color;x.shadowBlur=18;x.fillText(txt,256,78);const t=new THREE.CanvasTexture(c),s=new THREE.Sprite(new THREE.SpriteMaterial({map:t,transparent:true,depthWrite:false}));s.position.set(...pos);s.scale.set(2.5,.62,1);scene.add(s);}
 function build(){
  scene=new THREE.Scene();scene.background=new THREE.Color(0x030916);scene.fog=new THREE.Fog(0x030916,14,30);
  camera=new THREE.PerspectiveCamera(62,1,.1,80);camera.position.set(0,4.6,10);
  renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.7));renderer.shadowMap.enabled=true;renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.xr.enabled=true;stage.prepend(renderer.domElement);
  orbit=new OrbitControls(camera,renderer.domElement);orbit.target.set(0,1.8,0);orbit.enableDamping=true;orbit.maxPolarAngle=Math.PI*.49;orbit.minDistance=4;orbit.maxDistance=16;
  scene.add(new THREE.HemisphereLight(0xa4eaff,0x11172b,2));
  const spot=new THREE.SpotLight(0x70eaff,95,26,Math.PI/4,.6);spot.position.set(0,9,4);spot.target.position.set(0,1,0);spot.castShadow=true;scene.add(spot,spot.target);
  const warm=new THREE.PointLight(0xffc35a,35,12);warm.position.set(-4,3,0);scene.add(warm);
  const cyan=new THREE.PointLight(0x20cfff,40,14);cyan.position.set(4,3,-1);scene.add(cyan);
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(18,18),mat(0x101d32));floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;scene.add(floor);const grid=new THREE.GridHelper(18,36,0x24758b,0x18334b);grid.position.y=.015;scene.add(grid);
  cube("rear wall",[0,3,-5],[12,6,.25],mat(0x0a1830));cube("left wall",[-6,3,0],[.25,6,10],mat(0x0b1a30));cube("right wall",[6,3,0],[.25,6,10],mat(0x10243b));cube("ceiling",[0,6,-.2],[12,.16,10],mat(0x071326));
  for(let i=-2;i<=2;i++)strip([i*2.1,5.87,-.1],[.035,.025,9],i?0x167da1:0x49edff);
  cube("station display",[0,3.8,-4.72],[5.4,2,.12],mat(0x071a2d,0x082d4a));strip([0,4.83,-4.6],[5.5,.035,.035],0x39eaff);textSprite("HI5TZ RADIO",[0,4.05,-4.57],"#8af7ff");textSprite("LIVE BROADCAST",[0,3.35,-4.56],"#f6cc6c");
  for(let i=-4;i<=4;i++)cube("acoustic wall panel",[i*.95,2.7,-4.78],[.55,2.7,.06],mat(i%2?0x122d49:0x0c2038));
  cube("broadcast desk",[0,1.12,-.4],[7.6,.48,2.35],mat(0x101c30));cube("desk top",[0,1.4,-.4],[7.8,.12,2.5],mat(0x20354c));strip([0,1.33,.83],[7.6,.035,.035],0x37e5f3);
  for(const [x,id,color,action] of [[-2.35,"DECK A",0x3adfff,"deckA"],[2.35,"DECK B",0xffc55a,"deckB"]]){
   cube(id+" base",[x,1.55,-.45],[1.9,.18,1.45],mat(0x071423));
   const disk=new THREE.Mesh(new THREE.CylinderGeometry(.49,.49,.055,48),mat(0x20394c,color));disk.position.set(x,1.67,-.45);scene.add(disk);
   const ring=new THREE.Mesh(new THREE.TorusGeometry(.41,.025,8,48),new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:2}));ring.rotation.x=Math.PI/2;ring.position.set(x,1.71,-.45);scene.add(ring);
   for(let j=0;j<5;j++)strip([x-.6+j*.3,1.67,.17],[.13,.025,.07],color);
   const hit=cube(id+" touch target",[x,1.9,-.45],[2,.15,1.5],new THREE.MeshBasicMaterial({transparent:true,opacity:0,depthWrite:false}),action);
   textSprite(id,[x,2.22,-.45],id==="DECK A"?"#78edff":"#ffda8a");
  }
  cube("mixer console",[0,1.59,-.35],[1.9,.2,1.55],mat(0x081525));
  for(let x=-.65;x<=.66;x+=.43)for(let z=-.75;z<=.2;z+=.34){const knob=new THREE.Mesh(new THREE.CylinderGeometry(.075,.09,.09,16),mat(0x31556b,0x15556b));knob.position.set(x,1.73,z);scene.add(knob);}
  for(let i=0;i<4;i++)strip([-.58+i*.38,1.74,.45],[.09,.025,.45],0x39e9f2);
  cube("mixer touch target",[0,1.93,-.35],[2,.16,1.6],new THREE.MeshBasicMaterial({transparent:true,opacity:0,depthWrite:false}),"mixer");textSprite("MASTER MIXER",[0,2.3,-.4],"#8af7ff");
  const boom=cube("mic boom",[-.7,2.1,.52],[1.1,.05,.05],mat(0xa5b8c7));boom.rotation.z=-.22;
  const mic=new THREE.Mesh(new THREE.CylinderGeometry(.1,.13,.48,20),mat(0x29475e,0x1587a4));mic.rotation.z=Math.PI/2;mic.position.set(-1.2,2.3,.55);scene.add(mic);
  cube("mic touch target",[-1.2,2.3,.55],[.6,.6,.6],new THREE.MeshBasicMaterial({transparent:true,opacity:0,depthWrite:false}),"mic");textSprite("MIC INPUT",[-1.2,2.75,.55],"#8af7ff");
  cube("presenter chair",[0,1,2.15],[1.2,1.5,.25],mat(0x142b48));cube("chair seat",[0,.8,1.9],[1.2,.18,1],mat(0x101b30));
  for(const x of [-4.6,4.6]){cube("studio speaker",[x,2.3,-1.6],[.8,1.7,.7],mat(0x091728));for(const y of [1.9,2.55]){const sp=new THREE.Mesh(new THREE.CylinderGeometry(.22,.22,.08,32),mat(0x23465d,0x0d91b2));sp.rotation.x=Math.PI/2;sp.position.set(x,y,-1.2);scene.add(sp);}cube("rack",[x,1,-3.3],[.8,1.6,.8],mat(0x07111f));for(let j=0;j<5;j++)strip([x,1.55-j*.23,-2.88],[.48,.035,.025],j%2?0x30d8e9:0xffc45a);}
  for(let r=2.4;r<5;r+=.55){const torus=new THREE.Mesh(new THREE.TorusGeometry(r,.012,6,100),new THREE.MeshBasicMaterial({color:r<3.5?0x20b9d9:0x98702e,transparent:true,opacity:.42}));torus.rotation.x=Math.PI/2;torus.position.y=.025;scene.add(torus);}
  // XR hand-controller rays let headset users point and select studio equipment.
  for(let i=0;i<2;i++){const ctl=renderer.xr.getController(i);ctl.addEventListener("selectstart",()=>{const o=new THREE.Vector3(),d=new THREE.Vector3();ctl.getWorldPosition(o);ctl.getWorldDirection(d);ray.set(o,d);const h=ray.intersectObjects(clickables,false)[0];if(h)activate(h.object.userData.action);});scene.add(ctl);const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3(0,0,-5)]),new THREE.LineBasicMaterial({color:0x7cf3ff}));ctl.add(line);}
  renderer.setAnimationLoop(()=>{orbit.update();renderer.render(scene,camera);});
  const vr=VRButton.createButton(renderer);shell.querySelector("#vr-button-slot").append(vr);vr.addEventListener("click",()=>setTimeout(()=>{shell.querySelector("#vr-mode").textContent=renderer.xr.isPresenting?"HEADSET IMMERSIVE MODE":"DESKTOP 3D MODE";},500));
  started=true;resize();
 }
 function resize(){if(!renderer)return;const w=Math.max(1,stage.clientWidth),h=Math.max(1,stage.clientHeight);renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}
 function activate(action){const map={deckA:"vs-a-track",deckB:"vs-b-track",mixer:"vs-cross",mic:"vs-mic-mute"};const el=document.getElementById(map[action]);if(!el)return;el.scrollIntoView({behavior:"smooth",block:"center"});el.focus({preventScroll:true});}
 function onPointer(e){if(!renderer||renderer.xr.isPresenting)return;const r=renderer.domElement.getBoundingClientRect();pointer.x=(e.clientX-r.left)/r.width*2-1;pointer.y=-((e.clientY-r.top)/r.height*2-1);ray.setFromCamera(pointer,camera);const hit=ray.intersectObjects(clickables,false)[0];if(hit)activate(hit.object.userData.action);}
 shell.querySelector("#vr-enter").addEventListener("click",()=>{if(!started){const b=shell.querySelector("#vr-enter");b.disabled=true;b.textContent="BUILDING 3D WORLD…";try{build();b.textContent="3D WORLD READY";}catch(err){console.error(err);b.disabled=false;b.textContent="RETRY 3D WORLD";const p=document.createElement("p");p.className="vr-world-error";p.textContent="Could not start the 3D world. Update your browser and try again.";shell.append(p);}}else shell.scrollIntoView({behavior:"smooth",block:"center"});});
 shell.querySelector("#vr-reset").addEventListener("click",()=>{if(orbit){camera.position.set(0,4.6,10);orbit.target.set(0,1.8,0);orbit.update();}});
 stage.addEventListener("click",onPointer);new ResizeObserver(()=>{if(started)resize();}).observe(stage);
 const accordion=panel.querySelector("details");if(accordion)accordion.addEventListener("toggle",()=>{if(accordion.open&&started)resize();});
}