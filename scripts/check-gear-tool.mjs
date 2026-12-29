#!/usr/bin/env node
// Tests scripts/gear.mjs on invented pages in a temporary folder: that a piece is found however a page writes it, and that
// nothing is filed on matches nobody read or on a survey that has changed since. Run it after a change to that script:
//   node scripts/check-gear-tool.mjs
import {execFileSync as x} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash as h} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const tool=path.join(path.dirname(fileURLToPath(import.meta.url)),'gear.mjs'),d=fs.mkdtempSync(path.join(os.tmpdir(),'gear-tool-'))+'/';
const run=(...a)=>{try{return x('node',[tool,...a],{encoding:'utf8',stdio:['ignore','pipe','pipe']})}catch(e){return 'EXIT'+e.status+' '+e.stdout+e.stderr}};
const pf=u=>d+'pages/'+h('md5').update(u).digest('hex').slice(0,12)+'.txt',J=f=>JSON.parse(fs.readFileSync(d+f)),W=(f,v)=>fs.writeFileSync(d+f,JSON.stringify(v));
let bad=0;const ok=(n,c,o='')=>{if(!c)bad++;console.log((c?'ok   ':'FAIL ')+n+(c?'':'\n'+String(o).slice(0,500)))};
const setup=(mine,other,genre='ancientgreek')=>{fs.rmSync(d,{recursive:true,force:true});fs.mkdirSync(d+'pages',{recursive:true});const s={genre,what:'others',how:'invented',artists:{},elsewhere:{},leftOut:[],review:{leftOut:[],note:''}};
 mine.forEach((t,i)=>{const u='https://e.com/a'+i;s.artists['A'+i]=[u];if(t!=null)fs.writeFileSync(pf(u),'T\n'+t)});other.forEach((t,i)=>{const u='https://e.com/b'+i;s.elsewhere['E'+i]=[u];if(t!=null)fs.writeFileSync(pf(u),'T\n'+t)});W('survey.json',s);return s};
const judge=(id,f=()=>'I love my gear and it is the TR-808 most of the time')=>{const r=J(`read-${id}.json`);for(const k of['artists','elsewhere'])for(const[a,l]of Object.entries(r[k]))l.forEach(m=>{if(m.use===null)m.use=f(k,a,m)});W(`read-${id}.json`,r)};
// 1 each piece by its bare model name, plural and unhyphenated
const one=(id,t)=>{setup([t],['nothing at all']);const o=run('read',d,id);return /: 1 acts of the genre/.test(o)};
for(const[id,...ts]of[['lespaul','two Les Pauls'],['stratocaster','a Stratocaster','old Strats'],['telecaster','a Telecaster'],['sh101','an SH-101','the SH101s'],['juno','a Juno-106','Juno 60','Roland Juno-106'],['tr808','TR808','TR 808s','the 808’s boom'],['dx7','a DX-7'],['jazzchorus','a JC120'],['jupiter8','a Jupiter 8'],['ac30','an AC-30'],['spaceecho','a Roland 555','the 301 echo unit'],['farfisa','a Farfisia'],['ms20','MS20'],['prophet5','a Prophet V','the Prophet 5'],['hammond','a B3 organ, a Hammond'],['moogmodular','a modular Moog'],['vcs3','a VCS3'],['lm1','the LinnDrum','a Linn'],['mpc','an MPC3000'],['flugelhorn','a flügelhorn'],['massive','I use Massive'],['rat','a RAT pedal'],['marshall','a Marshall'],['twinreverb','a Twin'],['mesaboogie','a Mesa'],['sub37','a Sub-37'],['cs60','a CS50'],['voxcontinental','a Vox Continental'],['akais','an S-900']])for(const t of ts)ok(id+' ← '+t,one(id,t));
for(const[id,...ts]of[['fairlight','a Fairlight'],['solina','a Solina'],['slapback','some slapback'],['sidechain','sidechaining it'],['dr55','a Dr Rhythm','a DR-55'],['turntable','SL1200MK2s'],['akais','an S3000XL'],['dx7','a DX7IID'],['twinreverb','my old Twin']])for(const t of ts)ok(id+' ← '+t,one(id,t));
ok('Aphex Twin is no amp',!one('twinreverb','Aphex Twin and the Cocteau Twins'));
// every piece with a model number, by that number alone
for(const g of JSON.parse(fs.readFileSync(path.join(path.dirname(tool),'../data/gear.json')))){const m=g.name.match(/^(?:[A-Z][\w/-]+ )+?((?:[A-Z]+[\w'-]*[ -]?)*\d+)$/);if(m&&/[A-Za-z]/.test(m[1]))ok(g.id+' ← '+m[1],one(g.id,'a '+m[1]+' here'))}
ok('massive the adjective is no match',!one('massive','a massive sound'));ok('reason the noun is no match',!one('reason','the reason why'));
// 2 the checker's stale case
const T='I love my gear and it is the TR-808 most of the time';
setup([T,T,T,T,...Array(6).fill('x')],[T,T,T,T,...Array(16).fill('x')]);run('read',d,'tr808');judge('tr808');
let s=J('survey.json');delete s.artists.A1;W('survey.json',s);let o=run('file',d);ok('a dropped act is not counted',/3 of 9, against 4 of 20/.test(o),o);
fs.writeFileSync(pf('https://e.com/b5'),'T\n'+T);o=run('file',d);ok('a new page stops file',/^EXIT2/.test(o)&&/1 matches unread/.test(o),o);judge('tr808');o=run('file',d);ok('then 3 of 9 against 5 of 20 fails',/3 of 9, against 5 of 20 elsewhere · does not pass/.test(o),o);
// 3 moved side keeps judgement; extra words keep true, reopen false; capitals
setup([T,T,T,'my old MC-505 is what I start with, an 808'],Array(30).fill('x'));run('read',d,'tr808');judge('tr808',(k,a)=>a==='A3'?false:T);o=run('read',d,'tr808','MC-505');let r=J('read-tr808.json');ok('extra words keep the yes',r.artists.A0[0].use===T);ok('and reopen a no with something new',r.artists.A3[0].use===null,JSON.stringify(r.artists.A3));o=run('read',d,'tr808');ok('extra words are remembered',J('read-tr808.json').more==='MC-505');
ok('capitals in the words',/: 1 acts of the genre/.test(run('read',d,'mc505','MC-505')));ok('bad regex is explained',/not a regex/.test(run('read',d,'zz','(')));
// 4 guards
judge('tr808',()=>false);fs.rmSync(d+'read-mc505.json');r=J('read-tr808.json');r.artists.A0[0].use='this sentence is on no page of anybody here';W('read-tr808.json',r);o=run('file',d);ok('a passage not on the page stops it',/word for word/.test(o),o);
setup([T,T,T],[null]);run('read',d,'tr808');judge('tr808');ok('nobody to compare with',/nobody to compare/.test(run('file',d)));
setup([T,T,T,null],Array(30).fill('x'));run('read',d,'tr808');judge('tr808');o=run('file',d);ok('files; an act without a page is not counted',/3 of 3, against 0 of 30/.test(o)&&J('additions.json').gearUsed[0].by.length===3&&J('additions.json').gearSurvey.ancientgreek.artists.length===3,o);
for(const[k,m,yes]of[[3,5,true],[3,6,false],[2,0,false]]){setup([...Array(k).fill(T),...Array(9-k).fill('x')],[...Array(m).fill(T),...Array(30-m).fill('x')]);run('read',d,'tr808');judge('tr808');ok(`${k} of 9 against ${m} of 30 ${yes?'passes':'fails'}`,/· passes/.test(run('file',d))===yes)}
setup(['a Hammond'],Array(30).fill('x'),'ska');run('read',d,'hammond');judge('hammond',()=>'a Hammond');o=run('file',d);ok('Key Gear is not left out',/already Key Gear/.test(o)&&!J('additions.json').gearReview.ska.leftOut,o);
fs.rmSync(d,{recursive:true,force:true});
console.log(bad?bad+' failed':'all ok');
process.exit(bad?1:0);
