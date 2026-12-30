import {cp, mkdir, writeFile, readFile, rm} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)))
process.chdir(root)
await rm('dist/client',{recursive:true,force:true})
await mkdir('dist/server',{recursive:true})
for (const dir of ['.openai','client','drizzle']) await cp(dir,'dist/'+dir,{recursive:true})
const source=await readFile('worker/api.js','utf8')
const home=await readFile('client/index.html','utf8')
const entry=source+'\nconst home='+JSON.stringify(home)+'\n'+await readFile('worker/index.js','utf8')
await writeFile('dist/server/index.js',entry)
const {default:worker}=await import('../dist/server/index.js')
const response=await worker.fetch(new Request('https://ntube.example/'),{})
if(!response.ok||!(await response.text()).includes('Ntube'))throw Error('Missing Ntube entry')
console.log('Ntube worker and assets ready')
