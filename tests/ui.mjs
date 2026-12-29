import {key} from "../scripts/clocks.mjs"
import {build} from "esbuild"
import {chromium} from "playwright-core"
import {resolve} from "node:path"
import assert from "node:assert/strict"
import {fixture,item} from "./fixture.mjs"

// Bundle the patched components against the upstream UI, replacing only host state and locale.
const result=await build({stdin:{resolveDir:resolve(".work/t3/apps/web"),loader:"jsx",contents:`
import {createRoot} from 'react-dom/client'
import {TooltipProvider} from './src/components/ui/tooltip'
import {useTokenSpeed,SidebarSpeed,TurnSpeed} from './src/components/chat/Tokmeter'
const scope={environmentId:"test",threadId:"test"}
function Demo(){
 const [enabled,setEnabled]=useTokenSpeed()
 return <TooltipProvider><button id="toggle" onClick={()=>setEnabled(!enabled)}>toggle</button><TurnSpeed runId="r" scope={scope}/><SidebarSpeed scope={scope}/></TooltipProvider>
}
createRoot(document.querySelector("main")).render(<Demo/>)
`},bundle:true,write:false,jsx:"automatic",define:{"location.protocol":'"t3code:"',"location.hostname":'"app"',"process.env.NODE_ENV" :'"production"'},plugins:[{name:'host',setup(b){
 b.onResolve({filter:/state\/(entities|threads|use-atom-command)$|^gt-react$|^\.\/utils$|^~\/lib\/utils$/},a=>({path:a.path,namespace:'fixture'}))
 b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:a.path==='gt-react'?'export const useLocale=()=>window.language':a.path.includes('use-atom-command')?'export const useAtomCommand=()=>()=>{}':a.path.includes('threads')?'export const threadEnvironment={}':a.path.includes('entities')?'export const useQuietThreadProjection=()=>({projection:window.data})':'export const cn=(...s)=>s.filter(Boolean).join(" "),isMacPlatform=()=>true,isWindowsPlatform=()=>false'}))
}}]})
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome'})
try{
 for(const language of ['en','zh']){
 const page=await browser.newPage()
 const data=fixture()
 data.turnItems.push(item('dynamic_tool',5000,8000))
 await page.route('**/*', route=>route.fulfill({contentType:'text/html',body:'<main></main>'}))
 await page.goto('http://tokmeter.test/')
 await page.evaluate(({data,language})=>Object.assign(window,{data,language}),{data,language})
 await page.addScriptTag({content:result.outputFiles[0].text})
 const buttons=page.locator('button[aria-label*="100.0 tok/s"]')
 await buttons.first().waitFor()
 assert.equal(await buttons.count(),2)
 assert.equal(await buttons.locator('svg').count(),0)
 const note=page.getByText(language==='zh'?'工具运行时':'The model and a tool',{exact:false})
 assert.equal(await note.isVisible(),false)
 await buttons.first().hover()
 await note.waitFor()
 assert.equal(await page.locator('[data-tokmeter-formula]').first().innerText(),'700 tok ÷ 7.00 s ≈ 100.0 tok/s')
 await page.mouse.move(1,1)
 await note.waitFor({state:'hidden'})
 await page.locator('#toggle').focus()
 await page.keyboard.press('Tab')
 await note.waitFor()
 await page.locator('#toggle').click()
 await buttons.first().waitFor({state:'detached'})
 await page.close()
 console.log(language,'passed: timeline, sidebar, hover, focus, toggle')
 }
 for(const [driver,rate] of [['codex','50.0'],['claudeAgent','175.0']]){
  const page=await browser.newPage()
  const data=fixture(driver)
  data.thread={id:'test'}
  data.providerTurns[0].nativeTurnRef={driver,nativeId:'demo'}
  const index={[key('test',driver,'demo')]:{driver,count:2,end:11000,total:700,ms:5000,
    ...(driver==='codex'?{textMs:2000,textTokens:100}:{stream:4000})}}
  await page.route('**/*',route=>route.request().url().endsWith('/tokmeter-local.json')
    ?route.fulfill({json:index}):route.fulfill({contentType:'text/html',body:'<main></main>'}))
  await page.goto("https://tokmeter.test/")
  await page.evaluate(data=>Object.assign(window,{data,language:'en'}),data)
  await page.addScriptTag({content:result.outputFiles[0].text})
  const buttons=page.locator('button[aria-label*="140.0 tok/s"]')
  await buttons.first().waitFor({timeout:5000})
  assert.equal(await buttons.count(),2)
  await buttons.first().hover()
  await page.getByText('≈ '+rate+' tok/s',{exact:true}).waitFor({timeout:4000})
  await page.close()
  console.log(driver,'local index matched in both views')
 }
 if(process.env.TOKMETER_DEMO==='1'){
   const {record}=await import('./demo.mjs')
   await record(browser,result.outputFiles[0].text)
 }
}finally{await browser.close()}
