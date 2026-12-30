export default {
  async fetch(request,env) {
    const {pathname}=new URL(request.url)
    if(pathname.startsWith('/api/')) return api(request,env)
    if (pathname==='/' || pathname==='/index.html') return new Response(home,{headers:{
      'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache','Referrer-Policy':'strict-origin-when-cross-origin','X-Content-Type-Options':'nosniff'
    }})
    if (env.ASSETS) return env.ASSETS.fetch(request)
    return new Response('Не найдено',{status:404})
  }
}
