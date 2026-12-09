// Cue-sheet parsing and sample access, checked frame by frame on three forms of the same disc; de-emphasis response.   node test/image-check.js
const G = require('./mkimg.js'); const { IMG, TMP, load } = require('./common.js');
{
  const a=load(TMP+'test.cue'), b=load(TMP+'multi.cue'), c=load(TMP+'moto.cue');
  console.log(JSON.stringify(a.d.tracks)); console.log(JSON.stringify(a.d.segs)); console.log('frames',a.d.frames,'notes',a.d.notes);
  console.log('multi same tracks:', JSON.stringify(a.d.tracks)===JSON.stringify(b.d.tracks), 'segs', b.d.segs.length);
  // every absolute frame: samples identical across the three images, and equal to the generator
  let bad=0, checked=0; const fileOf=af=>{ const l=af-150; return l<G.T3? l : l<G.T3+150 ? -1 : l-150; };
  for(let af=0; af<a.d.frames+10; af+=1){ const pa=a.pcm(af); const A=pa?Array.from(pa.subarray(0,8)).join():'null'; const pb=b.pcm(af); const B=pb?Array.from(pb.subarray(0,8)).join():'null'; const pc=c.pcm(af); const C=pc?Array.from(pc.subarray(0,8)).join():'null';
    const F=fileOf(af); let E='null'; if(F>=0&&F<G.NF&&af>=150){ if(G.silent(F)) E='0,0,0,0,0,0,0,0'; else { const x=[]; for(let i=0;i<4;i++){ const s=G.sample(F,i); x.push(s[0],s[1]); } E=x.join(); } }
    checked++; if(A!==E||B!==E||C!==E){ if(bad++<5) console.log('MISMATCH af',af,'F',F,A,'|',B,'|',C,'| want',E); } }
  console.log('frames checked',checked,'mismatches',bad);
  // de-emphasis response against the analogue curve
  const de=IMG.deemph().coef; const row=[]; for(const f of [100,1000,3000,5000,10000,15000,20000]){ const w=2*Math.PI*f/44100; const num=Math.hypot(1-de.z*Math.cos(w), de.z*Math.sin(w)), den=Math.hypot(1-de.p*Math.cos(w), de.p*Math.sin(w)); const dig=20*Math.log10(de.g*num/den); const W=2*Math.PI*f; const ana=10*Math.log10((1+(W*15e-6)**2)/(1+(W*50e-6)**2)); row.push(f+' Hz: '+dig.toFixed(2)+' dB (ideal '+ana.toFixed(2)+')'); } console.log(row.join('\n'));
}
