// Parse only local timing metadata. Never persist provider frames, text, arguments or raw IDs.
import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {readFileSync,openSync,readSync,closeSync,readdirSync,lstatSync,writeFileSync,renameSync,existsSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
const positive=n=>Number.isSafeInteger(n)&&n>0
export const key=(thread,driver,native)=>createHash('sha256').update(JSON.stringify([thread,driver,native])).digest('hex')

// Codex logs include a connection event before stream_request. Only use the latter.
// Each complete response must have a matching usage frame and a final output boundary.
export function codexClock(rows,usage){
  let start=null,end=null,ms=0,count=0
  for(const {at,kind} of rows){
    if(!Number.isFinite(at))return null
    if(kind==='start'){
      if(start!=null)return null
      start=at
    }else if(kind==='output'){
      if(start==null||at<=start)return null
      end=at
    }else if(kind==='finish'){
      const u=usage[count++]
      if(start==null||end==null||end>at||!u||Math.abs(u.at-at)>2000||!positive(u.tokens))return null
      ms+=end-start
      start=end=null
    }
  }
  if(start!=null||count!==usage.length||ms<1000)return null
  return {ms:Math.round(ms),count,total:usage.reduce((n,x)=>n+x.tokens,0)}
}
function lookup(db,c){
  if(!db||!c.usage.length)return null
  const rows=[]
  for(const {at,target,body} of db.prepare(`SELECT ts*1000+ts_nanos/1000000.0 at,target,feedback_log_body body
    FROM logs WHERE thread_id=? AND ts BETWEEN ? AND ? AND instr(feedback_log_body,?)>0
    AND target IN ('feedback_tags','codex_core::stream_events_utils','codex_core::session::turn')
    ORDER BY ts,ts_nanos,id`).iterate(c.session,Math.floor(c.start/1000)-1,Math.ceil(c.end/1000)+1,c.id)){
    if(target==='feedback_tags'&&body.includes('responses_websocket.stream_request{')&&body.includes('websocket.warmup=false'))rows.push({at,kind:'start'})
    if(target==='codex_core::stream_events_utils'&&body.includes('handle_output_item_done'))rows.push({at,kind:'output'})
    if(target==='codex_core::session::turn'&&body.includes('total_usage_tokens='))rows.push({at,kind:'finish'})
  }
  return codexClock(rows,c.usage)
}
export function frames(thread,findClock,emit,defer){
  const codex=new Map(),claude=new Map()
  return (d,at)=>{
    const p=d?.event?.payload
    if(!p||!positive(at))return
    const v=p.params
    if(p.method&&v?.threadId){
      const id=v.turnId??v.turn?.id
      if(!id)return
      if(p.method==='turn/started')codex.set(id,{session:v.threadId,id,start:at,usage:[],messages:new Map(),textMs:0,textTokens:0})
      const c=codex.get(id)
      if(!c||c.session!==v.threadId)return
      if(p.method==='thread/tokenUsage/updated')c.usage.push({at,tokens:v.tokenUsage?.last?.outputTokens})
      if(v.item?.type==='agentMessage'){
        if(p.method==='item/started')c.messages.set(v.item.id,v.startedAtMs)
        if(p.method==='item/completed'){
          const a=c.messages.get(v.item.id),b=v.completedAtMs
          if(!positive(a)||!positive(b)||b<=a||!positive(v.contentTokenCount)||a<c.last)c.badText=true
          else { c.textMs+=b-a;c.textTokens+=v.contentTokenCount;c.last=b }
          c.messages.delete(v.item.id)
        }
      }
      if(p.method==='turn/completed'){
        codex.delete(id)
        if(v.turn.status!=='completed')return
        c.end=at
        const complete=()=>{
          const r=findClock(c)
          if(!r)return false
          if(r.ms>at-c.start+1000)return true
          if(!c.badText&&!c.messages.size&&c.textMs>=1000&&c.textTokens>=10&&c.textTokens<=r.total&&c.textMs<=r.ms){
            r.textMs=c.textMs;r.textTokens=c.textTokens
          }
          emit(key(thread,'codex',id),{...r,end:at,driver:'codex'})
          return true
        }
        if(!complete())defer?.(at,complete)
      }
      return
    }
    if(!p.session_id||p.parent_tool_use_id||!['stream_event','assistant','result'].includes(p.type))return
    const session=JSON.stringify([d.providerSessionId,p.session_id])
    let c=claude.get(session)
    if(!c){c={seen:new Set(),total:0,ms:0,stream:0,last:0};claude.set(session,c)}
    const e=p.event,id=p.api_message_id
    if(p.type==='assistant')c.cursor=p.uuid
    if(p.type==='stream_event'){
      if(e?.type==='message_start'){
        if(!id||c.active||c.seen.has(id)||e.message?.id!==id||!Number.isSafeInteger(p.ttft_ms)||p.ttft_ms<0||at-p.ttft_ms<c.last-50)c.bad=true
        c.seen.add(id);c.active=id;c.start=at;c.wait=p.ttft_ms;c.tokens=null
      }else if(e?.type==='message_delta'){
        if(!id||c.active!==id)c.bad=true
        c.tokens=e.usage?.output_tokens
      }else if(e?.type==='message_stop'){
        if(!id||c.active!==id||!positive(c.tokens)||at<=c.start||p.abandoned_blocks?.length||e.abandoned_blocks?.length)c.bad=true
        c.total+=c.tokens;c.stream+=at-c.start;c.ms+=at-c.start+c.wait;c.last=at;c.active=null
      }
    }
    if(p.type==='result'){
      claude.delete(session)
      if(c.bad||c.active||!c.cursor||p.is_error||p.subtype!=='success'||!positive(c.total)||c.total!==p.usage?.output_tokens||c.ms<1000)return
      emit(key(thread,'claudeAgent',c.cursor),{ms:c.ms,stream:c.stream,total:c.total,count:c.seen.size,end:at,driver:'claudeAgent'})
    }
  }
}
const base=join(homedir(),'.t3/userdata/logs/provider')
const dbFile=join(homedir(),'.codex/logs_2.sqlite')
// T3 normalizes names on disk and suffixes long delegated IDs with a digest.
// Map back using only thread IDs, never message data or fuzzy time matching.
export function segment(id){
  const part=id.trim().toLowerCase().replace(/[^a-z0-9_-]+/g,'-').replace(/-+/g,'-')
    .replace(/^[-_]+|[-_]+$/g,'').slice(0,80).replace(/[-_]+$/g,'')
  const name=part==='pending'?'_pending':part
  return id.length<=80?name:name+'-'+createHash('sha256').update(id).digest('hex').slice(0,16)
}
function threadMap(){
  const ids=new Map()
  const path=join(homedir(),'.t3/userdata/statev2.sqlite')
  if(!existsSync(path))return ids
  const t3=new DatabaseSync(path,{readOnly:true})
  try{
    for(const {thread_id:id} of t3.prepare('SELECT thread_id FROM orchestration_v2_projection_threads').iterate()){
      const name=segment(id)
      ids.set(name,ids.has(name)?null:id)
    }
  }finally{t3.close()}
  return ids
}
const state=new Map()
let db
function scan(){
  let ids
  const cutoff=Date.now()-48*3600000
  const files=new Set(readdirSync(base).filter(f=>/^events\.[\w-]+\.log$/.test(f)))
  for(const name of state.keys())if(!files.has(name))state.delete(name)
  try{
    for(const name of files){
      const path=join(base,name),stat=lstatSync(path)
      if(!stat.isFile()||stat.mtimeMs<cutoff||stat.size>32*1024*1024){state.delete(name);continue}
      let file=state.get(name)
      if(!file||file.inode!==stat.ino||stat.size<file.offset){
        const records={}
        ids??=threadMap()
        const nameId=name.slice(7,-4)
        const thread=ids.has(nameId)?ids.get(nameId):nameId
        if(!thread)continue
        const pending=[]
        const accept=frames(thread,c=>lookup(db,c),(k,v)=>{records[k]=v},(end,retry)=>{
          if(end>Date.now()-60000)pending.push({end,retry})
        })
        file={inode:stat.ino,offset:0,records,accept,pending}
        state.set(name,file)
      }
      if(stat.size===file.offset&&!file.pending.length)continue
      if(!db&&existsSync(dbFile))db=new DatabaseSync(dbFile,{readOnly:true})
      // The Codex SQLite writer can flush after T3 has finished its log.
      file.pending=file.pending.filter(x=>x.end>Date.now()-60000&&!x.retry())
      if(stat.size===file.offset)continue
      const fd=openSync(path,'r')
      try{
        const buf=Buffer.alloc(stat.size-file.offset)
        const n=readSync(fd,buf,0,buf.length,file.offset)
        const limit=buf.subarray(0,n).lastIndexOf(10)+1
        file.offset+=limit
        for(const line of buf.toString('utf8',0,limit).split('\n')){
          const idx=line.indexOf('] NTIVE: {')
          if(idx<0)continue
          try{file.accept(JSON.parse(line.slice(idx+9)),Date.parse(line.slice(1,idx)))}catch{ /* Missing metadata leaves the fallback in place. */ }
        }
      }finally{closeSync(fd)}
    }
  }finally{db?.close();db=undefined}
  return Object.assign({},...[...state.values()].map(x=>x.records))
}
// Keep earlier matched numeric samples when the CLI rotates its diagnostic logs.
function previousSamples(file){
  try{
    if(lstatSync(file).size>250000)return {}
    const saved=JSON.parse(readFileSync(file,'utf8'))
    return Object.fromEntries(Object.entries(saved).filter(([k,v])=>
      /^[a-f0-9]{64}$/.test(k) && v && ['codex','claudeAgent'].includes(v.driver) &&
      Object.entries(v).every(([field,n])=>field==='driver'||(['total','end','ms','count','stream','textMs','textTokens'].includes(field)&&positive(n)))))
  }catch{return {}}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const out=resolve(process.argv[2]||'dist','tokmeter-local.json')
  let last='',data=previousSamples(out)
  function refresh(){
    const now=Date.now()
    data=Object.fromEntries(Object.entries({...data,...scan()})
      .filter(([,v])=>v.end>now-48*3600000 && v.end<=now+2000)
      .sort((a,b)=>b[1].end-a[1].end).slice(0,512))
    const json=JSON.stringify(data)
    if(json===last)return
    const tmp=out+'.'+process.pid+'.tmp'
    writeFileSync(tmp,json,{mode:0o600,flag:'wx'})
    renameSync(tmp,out)
    last=json
    console.log('Timing candidates',Object.keys(data).length)
  }
  refresh()
  if(process.argv.includes('--watch'))setInterval(()=>{
    if(process.env.TOKMETER_PARENT_PID){
      try{process.kill(Number(process.env.TOKMETER_PARENT_PID),0)}catch{process.exit(0)}
    }
    try{refresh()}catch{console.warn('Local timing refresh failed')}
  },10000)
}
