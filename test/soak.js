// node test/soak.js [seed] [emulated minutes]
// Node-only soak: random front-panel activity for a long emulated time, checking the firmware keeps taking commands.
const { TMP, load, hx, machine } = require('./common.js'); require('./mkimg.js');
let seed=+process.argv[2]||1; const rnd=()=>{ seed=(seed*1103515245+12345)&0x7fffffff; return seed/0x7fffffff; };
const m=machine(); const img=load(TMP+'test.cue'); const DISC=img.d.tracks; const X={pcm:img.pcm,name:'t'}; let blocks=0, aud=0; m.onAudio=b=>{ blocks++; if(b.pcm&&b.open&&(b.mon||b.line)) aud++; }; m.loadDisc(DISC,1.25,X);
const run=s=>m.run(Math.round(s*m.CLOCK)); const key=c=>{ m.keyDown(c); run(0.12); m.keyUp(c); run(0.12); };
const KEYS=[0x80,0x81,0x82,0x83,0x84,0x85,0x91,0x92,0x94,0x48,0x44,0x42,0x41,0x20,0x22,0x24,0x28,0x26,0x2A,0x2C];
run(11); let stuck=0, n=0, modes={}; const minutes=+process.argv[3]||15;
while(m.seconds()<minutes*60 && !m.trap){
  const r=rnd(); n++;
  if(r<0.70) key(KEYS[(rnd()*KEYS.length)|0]);
  else if(r<0.80) m.dial(((rnd()*60)|0)-30);
  else if(r<0.84) m.setSwitch('autoPause', rnd()<0.5);
  else if(r<0.88) { m.setSwitch('faderStart', rnd()<0.5); m.setSwitch('faderUp', rnd()<0.3); }
  else if(r<0.90) m.world.frameErrRate = rnd()<0.5 ? 0 : 0.2;
  else if(!m.world.doorClosed) { if(rnd()<0.8) m.loadDisc(DISC,1.25,X); else m.removeDisc(); m.setDoor(true); }
  run(rnd()*rnd()*6);
  modes[hx(m.mode()&0xF0)]=(modes[hx(m.mode()&0xF0)]||0)+1;
  if(m.mem[0x8136]!==0xFF){ run(1.5); if(m.mem[0x8136]!==0xFF){ stuck++; console.log('command not taken: cmd',hx(m.mem[0x8136]),'mode',hx(m.mode()),'t',m.seconds().toFixed(1)); if(stuck>5)break; } }
}
// liveness at the end: get to stop, then standby at track 2
m.setSwitch('faderStart',false); m.setSwitch('faderUp',false); m.world.frameErrRate=0; key(0x2A); key(0x20); run(2);
if(!m.world.doorClosed){ m.loadDisc(DISC,1.25,X); m.setDoor(true); run(14); }
if((m.mode()&0xF0)===0x90){ key(0x2C); run(4); m.loadDisc(DISC,1.25,X); m.setDoor(true); run(14); }
key(0x20); key(0x94); key(0x80); key(0x82); key(0x24); run(8);
console.log('blocks/s',(blocks/m.seconds()).toFixed(3),'audible blocks',aud,'seed',process.argv[2]||1,'actions',n,'emulated min',(m.seconds()/60).toFixed(1),'modes seen',JSON.stringify(modes),'stuck',stuck,'trap',m.trap?m.trap.why:'none','badWrites',m.stats.badWrites,'unknownIO',m.stats.unknownIO,'final mode',hx(m.mode()),'start track',hx(m.mem[0x8154]),'cmd',hx(m.mem[0x8136]));
