import test from 'node:test'
import assert from 'node:assert/strict'
import {frames,key,codexClock} from '../scripts/clocks.mjs'
import {measure,refine} from '../src/tokenSpeed.ts'
import {fixture} from './fixture.mjs'
const rows=[['start',10],['output',100],['output',1010],['finish',3020],['start',3050],['output',5050],['finish',5100]].map(([kind,at])=>({kind,at}))
const usage=[{at:3020,tokens:310},{at:5100,tokens:390}]
test('Codex excludes two seconds after last output and before the next call',()=>{
 assert.deepEqual(codexClock(rows,usage),{ms:3000,count:2,total:700})
})
test('Codex missing, retried and mismatched requests fail closed',()=>{
 for(const r of [rows.slice(1),rows.slice(0,-1),[rows[0],...rows]])assert.equal(codexClock(r,usage),null)
 assert.equal(codexClock(rows,usage.slice(1)),null)
})
function sample(change=()=>{}){
 const result=[]
 const accept=frames('t',()=>null,(hash,r)=>result.push([hash,r]))
 const p=[
 {type:'stream_event',event:{type:'message_start',message:{id:'m'}},ttft_ms:800},
 {type:'assistant',uuid:'cursor'},
 {type:'stream_event',event:{type:'message_delta',usage:{output_tokens:700}}},
 {type:'stream_event',event:{type:'message_stop'}},
 {type:'result',subtype:'success',duration_api_ms:900000,usage:{output_tokens:700}}]
 change(p)
 p.forEach((v,i)=>accept({providerSessionId:'a',event:{payload:{session_id:'s',api_message_id:'m',...v}}},2000+i*500))
 return result
}
test('Claude pairs a single request and ignores cumulative API duration',()=>{
 assert.deepEqual(sample(),[[key('t','claudeAgent','cursor'),{ms:2300,stream:1500,count:1,total:700,end:4000,driver:'claudeAgent'}]])
})
test('Claude never fills gaps across sessions, child events or interrupted messages',()=>{
 for(const edit of [p=>p[2].api_message_id='foreign',p=>p[2].session_id='foreign',p=>p[3].parent_tool_use_id='child',p=>p[3].abandoned_blocks=[1],p=>p[4].usage.output_tokens++,p=>delete p[0].ttft_ms])assert.deepEqual(sample(edit),[])
})
test('local clock must match native identity, timing, provider and output',()=>{
 const p=fixture()
 p.thread={id:'t'}
 p.providerTurns[0].nativeTurnRef={driver:'codex',nativeId:'native'}
 const base=measure(p,'r'),clock={ms:5000,count:2,end:11000,total:700,driver:'codex',textMs:2000,textTokens:100}
 assert.equal(refine(base,clock).tps,140)
 assert.equal(refine(base,clock).local.textRate,50)
 for(const patch of [{driver:'claudeAgent'},{end:20000},{total:1},{ms:0},{ms:22000},{count:0}])assert.equal(refine(base,{...clock,...patch}),base)
 delete p.providerTurns[0].nativeTurnRef
 assert.equal(refine(measure(p,'r'),clock).local,null)
})
test('subagent lifetime is not a blocking wait',()=>{
 const p=fixture()
 p.turnItems[2].type='subagent'
 assert.equal(measure(p,'r').seconds,10)
})
test('Codex late diagnostic flush preserves separate native text counts',()=>{
 let retry,ready=false
 const out=[]
 const accept=frames('t',c=>ready?codexClock(rows,c.usage):null,(k,r)=>out.push([k,r]),(_,fn)=>retry=fn)
 const send=(at,method,data)=>accept({event:{payload:{method,params:{threadId:'s',turnId:'n',...data}}}},at)
 const item={type:'agentMessage',id:'a'}
 send(5,'turn/started')
 send(3020,'thread/tokenUsage/updated',{tokenUsage:{last:{outputTokens:310}}})
 send(3100,'item/started',{item,startedAtMs:3100})
 send(4900,'item/completed',{item,completedAtMs:4900,contentTokenCount:100})
 send(5100,'thread/tokenUsage/updated',{tokenUsage:{last:{outputTokens:390}}})
 send(5200,'turn/completed',{turn:{status:'completed'}})
 assert.equal(out.length,0)
 ready=true
 assert.equal(retry(),true)
 assert.deepEqual(out,[[key('t','codex','n'),{ms:3000,count:2,total:700,end:5200,driver:'codex',textMs:1800,textTokens:100}]])
})

import {job} from '../scripts/autostart.mjs'
test('macOS job passes local paths as separate arguments and retries on login and timer',()=>{
 const home='/example/my home'
 const target=home+'/dist & test'
 const config=job(home,'/example/node 24',target)
 assert.deepEqual(config.ProgramArguments,['/bin/sh',home+'/Library/Application Support/Tokmeter/start.sh',
   target,'/example/node 24',home+'/Library/Application Support/Tokmeter/clocks.mjs'])
 assert.equal(config.RunAtLoad,true)
 assert.equal(config.StartInterval,15)
})
