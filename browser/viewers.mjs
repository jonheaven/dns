// Files a web browser can't show by itself. Each viewer is a small page in the same closed box as a site, and it loads
// its library from the chain. So the browser stays small, and everything else in it works when a library is missing.

/** Libraries on the chain, whose bytes never change. */
const LIB = {
  three: '/content/33424c7bbf10205085047cfa047ea905884683662faeb76a8684e91c5e56ed5ai0',
  tone: '/content/0917aaeef2257f3cd7f10e461f0a814c1561a6eb86700d72385f1c805f3ac88ci0',
  midi: '/content/59cdfdfc48db6975dac0e3719a4f44a2609f63616d6c3be8413540927b3d13a3i0',
};
const page = (title, head, body, code) => `<!doctype html><title>${title}</title><style>:root{color-scheme:light dark}html,body{margin:0;height:100%;overflow:hidden;background:light-dark(#f7f2e4,#14120d);color:light-dark(#2a2417,#f4eddc);font:15px/1.5 system-ui,sans-serif}canvas{display:block;width:100%;height:100%;touch-action:none}#say{position:fixed;inset:auto 0 24px;text-align:center;pointer-events:none;padding:0 20px}button{font:inherit;font-weight:600;padding:9px 20px;border-radius:10px;border:0;background:#f0c04a;color:#1d1705;cursor:pointer;pointer-events:auto}</style>${head}<canvas id="c"></canvas><div id="say">Loading…</div>${body}<script type="module">
const say=(t)=>document.getElementById('say').textContent=t;const c=document.getElementById('c');
try{${code}}catch(e){say('This did not open. '+e.message)}<\/script>`;

const model = (ref) => page('3D model', `<script src="${LIB.three}" data-imports="{}"><\/script>`, '', `
const THREE=await import('three');
const {OrbitControls}=await import('three/addons/controls/OrbitControls.js');
const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
const bytes=await (await fetch(${JSON.stringify(ref)})).arrayBuffer();
const {scene:thing,animations}=await new Promise((ok,no)=>new GLTFLoader().parse(bytes,'',ok,no));
const gl=new THREE.WebGLRenderer({canvas:c,antialias:true,alpha:true});
gl.setPixelRatio(Math.min(2,devicePixelRatio));
const scene=new THREE.Scene(),cam=new THREE.PerspectiveCamera(40,1,.01,100);
scene.add(new THREE.HemisphereLight(0xffffff,0x8a7a5a,2.4));
const sun=new THREE.DirectionalLight(0xffffff,2.6);sun.position.set(2,4,3);scene.add(sun);
const box=new THREE.Box3().setFromObject(thing),size=box.getSize(new THREE.Vector3()).length()||1;
const all=new THREE.Group();thing.position.sub(box.getCenter(new THREE.Vector3()));all.add(thing);all.scale.setScalar(2/size);scene.add(all);
cam.position.set(1.6,1,2.4);
const turn=new OrbitControls(cam,c);turn.enableDamping=true;turn.autoRotate=true;turn.autoRotateSpeed=1.2;turn.addEventListener('start',()=>turn.autoRotate=false);
const mix=animations.length?new THREE.AnimationMixer(thing):null;mix?.clipAction(animations[0]).play();
const fit=()=>{gl.setSize(innerWidth,innerHeight,false);cam.aspect=innerWidth/innerHeight;cam.updateProjectionMatrix()};addEventListener('resize',fit);fit();
let last=performance.now();gl.setAnimationLoop((t)=>{mix?.update(Math.min(.1,(t-last)/1000));last=t;turn.update();gl.render(scene,cam)});
say('');`);

const midi = (ref) => page('Music', `<script src="${LIB.tone}"><\/script><script src="${LIB.midi}"><\/script>`, '', `
const read=globalThis.Midi?.Midi??globalThis.Midi;
const song=new read(await (await fetch(${JSON.stringify(ref)})).arrayBuffer());
const notes=song.tracks.flatMap((t,n)=>t.notes.map((k)=>({t:k.time,d:Math.max(.05,k.duration),m:k.midi,v:k.velocity,n,drum:t.instrument?.percussion}))).sort((a,b)=>a.t-b.t);
if(!notes.length)throw new Error('There are no notes in it.');
const end=Math.max(...notes.map((k)=>k.t+k.d)),low=Math.min(...notes.map((k)=>k.m))-2,high=Math.max(...notes.map((k)=>k.m))+2;
const g=c.getContext('2d'),go=document.createElement('button');go.textContent='Play';
const synth=new Tone.PolySynth(Tone.Synth,{maxPolyphony:48,options:{oscillator:{type:'triangle'},envelope:{attack:.01,decay:.2,sustain:.35,release:.5}}}).toDestination();synth.volume.value=-12;
const drum=new Tone.NoiseSynth({envelope:{attack:.001,decay:.09,sustain:0}}).toDestination();drum.volume.value=-24;
const T=Tone.getTransport();let hit=-1;
new Tone.Part((at,k)=>{if(k.drum){if(at-hit>.02){hit=at;drum.triggerAttackRelease(.08,at,k.v)}}else synth.triggerAttackRelease(Tone.Frequency(k.m,'midi').toFrequency(),k.d,at,k.v)},notes.map((k)=>({time:k.t,...k}))).start(0);
T.schedule(()=>{T.stop();go.textContent='Play again'},end+1);
go.onclick=async()=>{await Tone.start();if(T.state==='started'){T.pause();go.textContent='Play'}else{T.start();go.textContent='Pause'}};
const draw=()=>{const r=Math.min(2,devicePixelRatio),w=c.width=innerWidth*r,h=c.height=innerHeight*r,s=T.seconds,x=(t)=>w*.3+(t-s)*110*r,u=h*.8/(high-low);
for(const k of notes){const a=x(k.t),b=x(k.t+k.d);if(b<0||a>w)continue;const on=T.state==='started'&&s>=k.t&&s<=k.t+k.d;g.fillStyle=on?'#f0c04a':'hsl('+(35+k.n*47)%360+' 45% 55% / .7)';g.beginPath();g.roundRect(a,h*.05+(high-k.m)*u,Math.max(3,b-a-2),Math.max(3,u*.85),4);g.fill()}
g.fillStyle='#f0c04a';g.fillRect(w*.3,0,2,h);requestAnimationFrame(draw)};draw();
document.getElementById('say').replaceChildren(go);if(song.name)document.title=song.name;`);

/** { opens, page(ref) }: `ref` is what the page fetches, `/content/<id>` or a path on this device. */
export const VIEWERS = [
  { opens: ['model/*'], page: model },
  { opens: ['audio/midi', 'audio/mid', 'audio/x-midi', 'audio/sp-midi'], page: midi },
];
