import {chromium} from 'playwright-core'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
const origin=process.env.TEST_URL
assert.match(origin||'',/^http:\/\/127\.0\.0\.1:\d+$/)
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true})
const issues=[],results=[]
try{
 for(const width of [1440,820,390]){
  const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'})
  const page=await context.newPage()
  page.setDefaultTimeout(7000)
  let view='landing'
  page.on('pageerror',e=>issues.push([width,view,e.name]))
  page.on('console',msg=>{if(msg.type()==='error')issues.push([width,view,msg.text().slice(0,85)])})
  await page.goto(origin)
  await page.getByRole('button',{name:'Launch private demo'}).click()
  await page.getByRole('button',{name:/Open quick search/}).waitFor()
  const menu=page.locator('.sidebar nav')
  const pages=await menu.locator('button span').allTextContents()
  assert.equal(pages.length,19)
  for(view of pages){
   const toggle=page.getByRole('button',{name:'Open navigation'})
   if(await toggle.isVisible())await toggle.click()
   const btn=menu.locator('button').filter({has:page.getByText(view,{exact:true})}).first()
   const group=btn.locator('xpath=ancestor::details[1]')
   if(!await group.evaluate(x=>x.open))await group.locator('summary').click()
   await btn.click()
   await page.locator('#workspace-content h1').filter({hasText:view==='Overview'?'great work':view}).waitFor()
   await page.waitForTimeout(250)
   const stats=await page.evaluate(()=>({
    overflow:document.documentElement.scrollWidth-innerWidth,
    buttons:document.querySelectorAll('main button').length,forms:document.querySelectorAll('main form').length,
    alerts:document.querySelectorAll('main [role=alert]').length}))
   if(stats.overflow>1||stats.alerts)issues.push([width,view,stats])
   results.push({width,view,...stats})
   if(view==='Command Center'){
    await page.getByRole('button',{name:'Run workflow',exact:true}).click()
    await page.getByText('Workflow processed.',{exact:false}).waitFor()
   }
   if(view==='Approvals'){
    await page.locator('textarea[name=body]').first().fill('Reviewed QA response')
    await page.getByRole('button',{name:'Save edit'}).first().click()
    await page.getByText('Draft saved.').waitFor()
    await page.getByRole('button',{name:'Approve saved draft'}).first().click()
    await page.getByText('Saved draft approved.').waitFor()
   }
   if(view==='Knowledge Base'&&width===390){
    const files=[{name:'sample.txt',mimeType:'text/plain',buffer:Buffer.from('Pine inventory shelf B')}]
    if(process.env.QA_FIXTURES)files.push(...['v02-test.pdf','v02-test.docx','qa.xlsx'].map(f=>process.env.QA_FIXTURES+'/'+f))
    for(const file of files){
     await page.locator('input[type=file]').first().setInputFiles(file)
     const done=page.waitForResponse(r=>r.url().endsWith('/api/beta')&&r.request().method()==='POST')
     await page.getByRole('button',{name:'Upload and index'}).click()
     const response=await done
     assert.equal(response.status(),200,await response.text())
     console.log('Upload',typeof file==='string'?file.split('/').pop():file.name,response.status())
    }
   }
   if(process.env.AXE_AUDIT==='true'&&width===1440){
    await page.addScriptTag({path:createRequire(import.meta.url).resolve('axe-core/axe.min.js')})
    const a=await page.evaluate(async()=> (await window.axe.run()).violations.map(v=>[v.id,v.impact,v.nodes.length]))
    if(a.some(([,impact])=>['critical','serious'].includes(impact)))issues.push([width,view,'accessible name']);
    if(a.length)console.log('axe',view,JSON.stringify(a))
   }
  }
  await page.getByRole('button',{name:'Toggle theme'}).click()
  await page.getByRole('button',{name:/Open quick search/}).click()
  await page.keyboard.press('Escape')
  await page.getByRole('button',{name:'Sign out'}).click()
  await page.getByRole('button',{name:'Launch private demo'}).waitFor()
  await context.close()
 }
}finally{
 await browser.close()
 console.log(JSON.stringify({results,issues}))
}
assert.equal(issues.length,0)
