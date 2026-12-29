import test from 'node:test'
import assert from 'node:assert/strict'
import {measure} from '../src/tokenSpeed.ts'
import {delivery,recordPacket,streamKey,interrupt} from '../src/tokenWindows.ts'
import {labels} from '../src/labels.ts'
import {fixture,item,time} from './fixture.mjs'
const read=p=>measure(p,'r')
for(const driver of ['codex','claudeAgent','opencode']){
 test(driver+' counts reasoning exactly once and excludes tools',()=>{
 const r=read(fixture(driver));assert.equal(r.tps,100);assert.equal(r.total,700);assert.equal(r.firstText,6);assert.equal(r.reasoning,200)
 })
}
for(const kind of ['web_search','dynamic_tool','approval_request','user_input_request','secret_request','compaction','file_change']){
 test('overlap with '+kind,()=>{const p=fixture();p.turnItems.push(item(kind,2800,5000));p.turnItems[1].completedAt=time(2800);assert.equal(read(p).estimate.excluded,3200)})
}
test('background work preserves concurrent output',()=>{const p=fixture();p.turnItems.push(item('dynamic_tool',5000,9000));assert.ok(read(p).estimate.concurrent);assert.equal(read(p).seconds,7)})
test('request waits deducted once',()=>{const p=fixture();p.runtimeRequests.push({providerTurnId:'pt',createdAt:time(3500),resolvedAt:time(5500)});assert.equal(read(p).seconds,7)})
test('child requests are separate',()=>{const p=fixture();p.runtimeRequests.push({providerTurnId:'child',createdAt:time(1000),resolvedAt:null});assert.equal(read(p).seconds,7)})
test('unknown split does not affect total',()=>{const p=fixture();delete p.providerTurns[0].turnTokenUsage.reasoningTokens;assert.equal(read(p).tps,100);assert.equal(read(p).reasoning,null)})
test('two attempts with a gap',()=>{const p=fixture();p.providerTurns.push({...p.providerTurns[0],id:'pt2',startedAt:time(30000),completedAt:time(40000)});p.runs[0].completedAt=time(41000);assert.equal(read(p).seconds,17);assert.equal(read(p).total,1400)})
test('OpenCode native blocks omit gaps and merge overlap',()=>{const p=fixture('opencode');p.turnItems.splice(2,1);assert.equal(read(p).seconds,7);p.turnItems[1].completedAt=time(7000);assert.ok(read(p).overlap);assert.equal(read(p).seconds,10)})
for(const [name,change] of Object.entries({
 deferred:p=>p.turnItems[2].deferredWork={cursor:'a'},
 unresolved:p=>p.runtimeRequests.push({providerTurnId:'pt',resolvedAt:null}),
 missing:p=>p.turnItems[2].completedAt=null,
 unknown:p=>p.providerThreads[0].driver='other',
 short:p=>p.providerTurns[0].completedAt=time(1200),
 overlap:p=>p.providerTurns.push({...p.providerTurns[0],id:'pt2'})
}))test('totals only for '+name,()=>{const p=fixture();change(p);assert.equal(read(p).combined,false)})
for(const [name,change] of Object.entries({
 partial:p=>p.providerTurns[0].turnTokenUsage.usageStatus='partial',
 running:p=>p.runs[0].status='running',
 child:p=>p.providerTurns[0].runAttemptId=null,
 local:p=>p.providerTurns[0].turnTokenUsage.localCommand=true,
 unknown:p=>delete p.providerTurns[0].turnTokenUsage
}))test('no reading for '+name,()=>{const p=fixture();change(p);assert.equal(read(p),null)})
test('burst warning and thread isolation',()=>{let k=streamKey('env','a','m');[10,20,30,40,200].forEach((n,i)=>recordPacket(k,i*300,n));assert.ok(delivery('env','a','m').buffered);assert.equal(delivery('env','b','m').first,null)})
test('interrupted stream keeps first observed timestamp',()=>{let k=streamKey('env','b','m');recordPacket(k,300,10);interrupt('env','b');recordPacket(k,500,40);assert.equal(delivery('env','b','m').first,300)})
for(const l of ['en','fr','zh','zh-CN','zh-TW'])test('locale '+l,()=>assert.equal(labels(l).speed,l.startsWith('zh')?'综合速度':'Generation'))

function twoTurns() {
  const p = fixture()
  p.attempts.push({id:'a2',runId:'r',providerTurnId:'pt2'})
  p.providerTurns.push({...p.providerTurns[0],id:'pt2',runAttemptId:'a2',startedAt:time(12000),completedAt:time(22000)})
  p.runs[0].completedAt=time(22000)
  return p
}
test('an attempt referencing a missing turn cannot contribute a partial total',()=>{
  const p=twoTurns()
  p.providerTurns.pop()
  assert.equal(read(p),null)
})
test('missing output is different from a reported zero',()=>{
  const p=twoTurns()
  const usage={...p.providerTurns[1].turnTokenUsage,reasoningTokens:0}
  p.providerTurns[1].turnTokenUsage=usage
  delete usage.outputTokens
  assert.equal(read(p),null)
  usage.outputTokens=0
  assert.equal(read(p).total,700)
})
test('a wait cannot remove time from the next provider turn',()=>{
  const p=twoTurns()
  p.runtimeRequests.push({providerTurnId:'pt',createdAt:time(9000),resolvedAt:time(15000)})
  assert.equal(read(p).seconds,17)
  p.turnItems.push(item('dynamic_tool',9000,15000))
  assert.equal(read(p).seconds,17)
})
test('output from another turn cannot cancel a tool wait',()=>{
  const p=twoTurns()
  p.turnItems.push({...item('reasoning',3000,6000),providerTurnId:'pt2'})
  assert.equal(read(p).seconds,17)
})
test('unassigned tool spanning two turns leaves totals only',()=>{
  const p=twoTurns()
  p.turnItems.push({...item('dynamic_tool',9000,15000),providerTurnId:null})
  assert.equal(read(p).combined,false)
})
test('reversed runtime wait leaves totals only',()=>{
  const p=fixture()
  p.runtimeRequests.push({providerTurnId:'pt',createdAt:time(9000),resolvedAt:time(6000)})
  assert.equal(read(p).combined,false)
})
test('known pauses cancel, hidden latency remains in provider time',()=>{
  for(const delay of [3,10,30,60]){
    for(const hidden of [0,1,3]){
      const p=fixture()
      const start=3000+1000*delay
      const end=start+5000
      p.runs[0].completedAt=p.providerTurns[0].completedAt=time(end+1000*hidden)
      p.turnItems[2].completedAt=p.turnItems[3].startedAt=time(start)
      p.turnItems[3].completedAt=p.turnItems[4].startedAt=p.turnItems[4].completedAt=time(end)
      const m=read(p)
      assert.equal(m.seconds,7+hidden)
      assert.equal(m.tps,700/(7+hidden))
    }
  }
})
for(const driver of ['codex','claudeAgent'])test(driver+' separates provider averages from visible text',()=>{
 const p=fixture(driver)
 p.turnItems.splice(1,2)
 p.turnItems[1].tokmeterChars=125
 const r=read(p)
 assert.equal(r.tps,70)
 assert.equal(r.providerAverage,true)
 assert.equal(r.visible.cps,25)
 assert.equal(measure(p,'r',()=>({first:null,buffered:true})).visible,null)
})
test('visible rate counts overlapping message intervals once, never fills missing text',()=>{
 const p=fixture()
 p.turnItems[3].tokmeterChars=100
 p.turnItems.push({...item('assistant_message',8000,11000),tokmeterChars:50})
 assert.equal(read(p).visible.cps,30)
 assert.equal(read(p).providerAverage,false)
 p.turnItems[3].textOmitted=true
 assert.equal(read(p).visible,null)
})
test('no visible rate for brief, incomplete or deferred messages',()=>{
 for(const patch of [{tokmeterChars:10},{startedAt:time(10999)},{streaming:true},{deferredWork:{}}]){
  const p=fixture()
  Object.assign(p.turnItems[3],{tokmeterChars:150},patch)
  assert.equal(read(p).visible,null)
 }
})
