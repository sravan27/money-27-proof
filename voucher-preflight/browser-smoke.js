const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
class El {
 constructor(){this.children=[];this.events={};this.value='';this.textContent='';this.disabled=false}
 append(...x){this.children.push(...x)}
 replaceChildren(...x){this.children=x}
 addEventListener(event,fn){this.events[event]=fn}
 click(){if(this.events.click)this.events.click()}
}
const fields=Object.fromEntries(['input','partial','complete','run','download','error','counts','rows','output'].map(id=>[id,new El()]));
const document={getElementById:id=>fields[id],createElement:()=>new El()};
const sandbox={document,console,Blob,URL,setTimeout};vm.createContext(sandbox);
const html=fs.readFileSync('demo.html','utf8'),scripts=Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g),m=>m[1]);
assert.equal(scripts.length,3);for(const code of scripts)vm.runInContext(code,sandbox);
assert.equal(fields.error.textContent,'');
assert.equal(fields.rows.children.length,12);
assert.equal(JSON.parse(fields.output.textContent).rows.find(r=>r.guid==='S4').action,'NO_ACTION_PARTIAL');
fields.complete.click();assert.equal(JSON.parse(fields.output.textContent).rows.find(r=>r.guid==='S4').action,'REVIEW_ABSENCE');
fields.input.value='{bad json';fields.run.click();assert.ok(fields.error.textContent);assert.equal(fields.download.disabled,true);
fields.partial.click();assert.equal(fields.error.textContent,'');assert.equal(fields.download.disabled,false);
console.log('PASS browser script smoke (VM with minimal DOM; not a visual real-browser check)');
