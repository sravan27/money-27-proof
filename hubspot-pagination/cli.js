const fs=require('node:fs'),V=require('./verifier'),F=require('./fixtures');
const arg=process.argv[2]||'success';
const input=Object.hasOwn(F.examples,arg)?F.examples[arg]:JSON.parse(fs.readFileSync(arg,'utf8'));
console.log(JSON.stringify(V.verify(input),null,2));
