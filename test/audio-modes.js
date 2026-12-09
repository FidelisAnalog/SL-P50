// What leaves the audio path in each mode, with the position-coded image.   node test/audio-modes.js
const G=require('./mkimg.js'); const { TMP, load, hx, machine } = require('./common.js');
const img=load(TMP+'test.cue'); const m=machine(); m.loadDisc(img.d.tracks,1.25,{pcm:img.pcm,name:'test'});
const run=s=>m.run(Math.round(s*m.CLOCK)); const key=c=>{ m.keyDown(c); run(0.12); m.keyUp(c); run(0.12); };
let blocks=[]; m.onAudio=b=>blocks.push({af:b.af, has:!!b.pcm, open:b.open, mon:b.mon, line:b.line, emph:b.emph, s0:b.pcm?b.pcm[0]:0, s1:b.pcm?b.pcm[1]:0, t:m.T()});
function phase(tag,s){ blocks=[]; const t0=m.seconds(); run(s); const n=blocks.length, aud=blocks.filter(b=>b.has&&b.open&&(b.mon||b.line));
  let seq=0, br=0; for(let i=1;i<aud.length;i++){ if(aud[i].af===aud[i-1].af+1) seq++; else br++; }
  console.log(tag.padEnd(30),'mode',hx(m.mode()),'blocks',String(n).padStart(4),'('+(n/(m.seconds()-t0)).toFixed(2)+'/s)','audible',String(aud.length).padStart(4),'consecutive',seq,'breaks',br,'emph',blocks.filter(b=>b.emph).length,'mon',blocks.filter(b=>b.mon).length,'line',blocks.filter(b=>b.line).length,'['+m.display().text+']'); return aud; }
phase('boot + read-in',11); console.log('TOC first',hx(m.mem[0x812C]),'last',hx(m.mem[0x812F]),'lead-out',hx(m.mem[0x8132])+':'+hx(m.mem[0x8133])+':'+hx(m.mem[0x8134]), 'starts',[0,1,2,3].map(i=>hx(m.mem[0x8000+i])+':'+hx(m.mem[0x8064+i])+':'+hx(m.mem[0x80C8+i])).join(' '));
phase('stop (hold)',3);
key(0x22); let a=phase('monitor play 6 s',6);
// sample-exact check of what was audible against the generator
let wrong=0; a.forEach(b=>{ const l=b.af-150, F=l<G.T3?l:l-150; const e=G.silent(F)?[0,0]:G.sample(F,0); if(b.s0!==e[0]||b.s1!==e[1]) wrong++; }); console.log('   first audible frame', a[0].af, 'last', a[a.length-1].af, 'samples wrong', wrong);
key(0x20); phase('stop',2);
key(0x26); phase('on line play 4 s',4); key(0x2A); phase('on line stop',2);
key(0x80); key(0x83); key(0x24); phase('auto search track 3',7); console.log('   start location track',hx(m.mem[0x8154]),hx(m.mem[0x8156])+':'+hx(m.mem[0x8157])+':'+hx(m.mem[0x8158]));
key(0x22); phase('monitor play track 3 (PRE)',3); key(0x20); phase('stop',1);
key(0x80); key(0x84); key(0x24); phase('auto search track 4 (100 silent)',8); console.log('   start location track',hx(m.mem[0x8154]),hx(m.mem[0x8156])+':'+hx(m.mem[0x8157])+':'+hx(m.mem[0x8158]));
key(0x28); phase('search slow idle',3); m.dial(20); phase('search slow dial +20',3);
key(0x28); phase('search fast idle',3); m.dial(10); phase('search fast dial +10',3); key(0x20); phase('stop',1);
// index 02 of track 2: play across it
key(0x80); key(0x82); key(0x80); key(0x80); key(0x81); key(0x87); key(0x24); phase('standby t2 00:17:00',4); key(0x22); phase('play across index 02',3); key(0x44); run(0.3); console.log('   ACTUAL display ['+m.display().text+']');
