#!/usr/bin/env node
// Run: node receipts/cli.cjs path/to/session.jsonl [more files or folders]
const fs=require("node:fs"),path=require("node:path"),readline=require("node:readline"),engine=require("./engine.js");
async function main(){
 const args=process.argv.slice(2);if(!args.length){console.error("Usage: node receipts/cli.cjs <JSONL file or folder> [...]");process.exitCode=2;return}
 const list=new Set();function walk(p){const s=fs.lstatSync(p);if(s.isSymbolicLink())return;if(s.isDirectory()){for(const n of fs.readdirSync(p))walk(path.join(p,n))}else if(s.isFile()&&p.endsWith(".jsonl"))list.add(path.resolve(p))}
 for(const a of args)walk(a);
 const stats={},parts=[];for(const f of list){const s=engine.scanner(stats);const lines=readline.createInterface({input:fs.createReadStream(f),crlfDelay:Infinity});for await(const l of lines)s.add(l);parts.push(s.finish())}
 const result=engine.analyze(parts,stats);result.files=list.size;process.stdout.write(JSON.stringify(result,null,2)+"\n");
}
main().catch(()=>{console.error("Could not read selected logs. Check paths and permissions.");process.exitCode=1});
