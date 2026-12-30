// Local, volatile equivalents of D1 and R2. Never use hosted data for development.
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {extname} from 'node:path'
import {api} from '../worker/api.js'
import {env} from './local-data.mjs'
const args=process.argv.slice(2)
function option(name, fallback) {
  const pos=args.indexOf('--'+name)
  return pos===-1?fallback:args[pos+1]
}
const port=Number(option('port',process.env.PORT||5173))
const host=option('host',process.env.HOST||'127.0.0.1')
const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'application/javascript','.svg':'image/svg+xml','.woff':'font/woff'}
const server=createServer(async(req,res)=>{
  try{
    const origin='http://'+req.headers.host
    const url=new URL(req.url,origin)
    if(url.pathname.startsWith('/api/')){
      const request=new Request(url,{method:req.method,headers:req.headers,
        body:['POST','DELETE'].includes(req.method)?req:undefined,duplex:'half'})
      const response=await api(request,env)
      res.writeHead(response.status,Object.fromEntries(response.headers))
      if(response.body)for await(const chunk of response.body)res.write(chunk)
      res.end()
      return
    }
    const path=url.pathname==='/'?'/index.html':url.pathname
    if(!/^\/(fonts\/)?[a-z0-9-]+\.(html|js|css|svg|woff)$/.test(path))throw Error('missing')
    const body=await readFile(new URL('../client'+path,import.meta.url))
    res.writeHead(200,{'content-type':mime[extname(path)],'cache-control':'no-store'})
    res.end(body)
  }catch{
    if(!res.headersSent)res.writeHead(404)
    res.end()
  }
})
server.listen(port,host,()=>console.log('Ntube dev server running on port',port))
