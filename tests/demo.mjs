// Optional README capture. Use the real tooltip, synthetic provider events and a diagram.
import {fixture,time} from './fixture.mjs'
import {measure} from '../src/tokenSpeed.ts'
import {readFileSync,readdirSync,mkdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
export async function record(browser,script){
 const dir='.work/frames'
 mkdirSync(dir,{recursive:true})
 const css=readFileSync('dist/assets/'+readdirSync('dist/assets').find(f=>/^ownerWindow-.*css$/.test(f)),'utf8')
 for(const language of ['zh','en']){
  const zh=language==='zh'
  for(const [frame,delay] of [3,10].entries()){
   const data=fixture(),end=8000+delay*1000
   data.runs[0].completedAt=data.providerTurns[0].completedAt=data.turnItems[3].completedAt=data.turnItems[4].startedAt=data.turnItems[4].completedAt=time(end)
   data.turnItems[2].completedAt=data.turnItems[3].startedAt=time(end-5000)
   const m=measure(data,'r')
   assert.equal(m.tps,100)
   const page=await browser.newPage({viewport:{width:880,height:384},deviceScaleFactor:1.5,reducedMotion:'reduce'})
   await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:'<html class="dark"><body><article></article><main></main></body></html>'}):r.abort())
   await page.goto('http://tokmeter.test/')
   await page.addStyleTag({content:css})
   await page.addStyleTag({content:`
   body{background:#101417;color:#f1f5f6;font:16px -apple-system,BlinkMacSystemFont,sans-serif;font-variant-numeric:tabular-nums}
   article{position:absolute;left:36px;top:34px;width:470px}
   main{position:absolute;right:0;top:0;width:338px;height:384px;border-left:1px solid #343a40;display:flex;align-items:center;justify-content:center;padding-bottom:290px}
   main:before{content:"Worked for ${delay+8}s";color:#b8c2c8;font-size:14px}
   main>#toggle,main>div:last-child{display:none}
   small{color:#9eaab4;font-size:14px}h2{font-size:25px;font-weight:600;letter-spacing:-.4px;margin:10px 0 26px}
   section{display:flex;gap:3px}section b{height:36px;border-radius:5px;display:grid;place-items:center;color:#0c2523;font-size:15px}
   aside{display:flex;justify-content:space-between;margin:10px 0 27px;font-size:14px}
   footer{display:flex;justify-content:space-between;border-top:1px solid #343a40;padding-top:18px}
   strong{display:block;font-weight:550}footer strong{font-size:23px;margin-top:6px}
   `})
   const labels=zh?['推理','工具 · 扣除','正文']:['Reasoning','Tool · excluded','Text']
   await page.locator('article').evaluate((el,html)=>el.innerHTML=html,`
    <small>Tokmeter　 /　 ${zh?'模拟一轮对话':'Synthetic turn'}　 ·　 0${frame+1} / 02</small>
    <h2>${zh?'工具运行 '+delay+' 秒，计时仍是 7 秒':'A '+delay+'s tool call. Still 7s counted.'}</h2>
    <section>${[2,delay,5].map((n,i)=>`<b style="flex:${n};background:${['#a2c2fb','#424b55','#75dec0'][i]};color:${i===1?'#fff':'#102421'}">${n}s</b>`).join('')}</section>
    <aside>${labels.map((s,i)=>`<span style="color:${['#a2c2fb','#b2bbc6','#75dec0'][i]}">${s}</span>`).join('')}</aside>
    <footer><div><small>${zh?'按服务商全程':'Provider clock'}</small><strong>${(700/(7+delay)).toFixed(1)} tok/s</strong></div><div><small>${zh?'扣除工具后':'Excluding tools'}</small><strong style="color:#75dec0">${m.tps.toFixed(1)} tok/s</strong></div></footer>
    <div style="margin-top:21px"><small>${zh?'总输出 700 tok（含推理 200 tok）':'700 output tokens including 200 reasoning tokens'}</small></div>`)
   await page.evaluate(({data,language})=>Object.assign(window,{data,language}),{data,language})
   await page.addScriptTag({content:script})
   await page.locator('button[aria-label*="100.0 tok/s"]').first().hover()
   await page.locator('[data-tokmeter-formula]').first().waitFor()
   await page.waitForTimeout(400)
   await page.screenshot({path:`${dir}/${language}${frame}.png`})
   await page.close()
  }
  execFileSync('ffmpeg',['-loglevel','error','-y','-framerate','1/3','-i',dir+'/'+language+'%d.png','-filter_complex','split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=none','-loop','0','-final_delay','300','docs/turn-'+language+'.gif'])
 }
}
