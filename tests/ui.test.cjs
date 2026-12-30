const {JSDOM}=require('jsdom'), vm=require('node:vm'), fs=require('node:fs'),assert=require('node:assert/strict')
const read=file=>fs.readFileSync('client/'+file,'utf8')
const dom=new JSDOM(read('index.html'),{url:'https://ntube.example/',runScripts:'outside-only',pretendToBeVisual:true})
const win=dom.window,ctx=dom.getInternalVMContext(),doc=win.document
let errors=[]
win.addEventListener('error',e=>errors.push(e.message))
win.scrollTo=()=>{}

let user=null,listing=[]
const account={id:'test',name:'Олег_50'}
const requests=[]
const socialWrites=[]
const subscriptions=new Set(),subscriptionWrites=[],votes=new Map()
const edits=[]
let comments=[{id:'c1',ownerId:'another',author:'Тест',body:'Открытый комментарий',created:Date.now()}]
const channelState=()=>({subscribed:subscriptions.has(user?.id),subscribers:1+subscriptions.size})
let studioDelay
let expire=false
win.fetch=async (url,opt={})=>{
 requests.push(url)
 if(url.endsWith('/view')){assert.equal(opt.method,'POST');return Response.json({views:1})}
 if(url==='/api/channels/'+account.id+'/subscription'){
   const data=JSON.parse(opt.body)
   subscriptionWrites.push(data)
   assert.equal(opt.method,'POST')
   assert.ok(user&&user.id!==account.id)
   if(data.subscribed)subscriptions.add(user.id)
   else subscriptions.delete(user.id)
   return Response.json(channelState())
 }
 if(url==='/api/studio'){
   assert.equal(opt.method,'GET')
   if(studioDelay)await studioDelay
   const videos=listing.filter(v=>v.ownerId===user.id).map(v=>({
     ...v,...channelState(),views:v.id==='one'?123:30,likes:4,dislikes:3,comments:v.id==='one'?comments.length:0
   }))
   return Response.json({subscribers:channelState().subscribers,videos,comments:comments.map(c=>({...c,videoId:'one'}))})
 }
 if(url==='/api/videos/one/edit'){
   assert.equal(opt.method,'POST')
   const data=JSON.parse(opt.body)
   edits.push(data)
   Object.assign(listing.find(v=>v.id==='one'),data)
   return Response.json({ok:true})
 }
 if(url.startsWith('/api/social/')){
   const key=user?.id+':'+url
   if(opt.method==='POST'){
     const action=JSON.parse(opt.body)
     socialWrites.push(action)
     if(expire)return Response.json({error:'Войдите в аккаунт Ntube.'},{status:401})
     if(action.type==='delete'&&url==='/api/social/one')comments=comments.filter(c=>c.id!==action.id)
     else votes.set(key,action.liked?'like':action.disliked?'dislike':null)
   }
   const liked=votes.get(key)==='like',disliked=votes.get(key)==='dislike'
   return Response.json({comments,likes:Number(liked),dislikes:(url.endsWith('/short')?7:0)+Number(disliked),liked,disliked})
 }
 if(url.endsWith('password'))return Response.json({user})
 if(url.endsWith('feed'))return Response.json({user,videos:listing.map(v=>({...v,...channelState()}))})
 if(url.endsWith('logout')||url.endsWith('delete')){user=null;return Response.json({user})}
 if(url.endsWith('login')||url.endsWith('register')){
  const {username,password}=JSON.parse(opt.body)
  if(username!==account.name||password!=='local-tests-only')return Response.json({error:'Неверный пароль'},{status:401})
  user=account;return Response.json({user})
 }
 return Response.json({comments:[],likes:0,liked:false})
}
win.HTMLMediaElement.prototype.pause=()=>{}
win.HTMLMediaElement.prototype.play=async ()=>{}
win.HTMLDialogElement.prototype.showModal=function(){this.open=true}
win.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new win.Event('close'))}
const run=code=>vm.runInContext(code,ctx)
const scripts=Array.from(doc.scripts,el=>el.getAttribute('src'))
assert.deepEqual(scripts,['/icons.js','/studio.js','/app.js'])
for(const file of scripts)run(read(file.slice(1)))
const $=q=>doc.querySelector(q),$$=q=>Array.from(doc.querySelectorAll(q))
const route=hash=>{win.history.replaceState(null,'','#'+hash);run('render()')}
const click=selector=>{const el=$(selector);assert.ok(el,selector);el.click()}
const checkAssets=()=>{
 for(const element of $$('img,video,audio,link[href^="/"]')){
   const path=new URL(element.src||element.href).pathname
   assert.ok(fs.existsSync('client'+path),'missing '+path)
 }
 for(const i of $$('svg.i'))assert.ok(i.children.length>0,'empty '+i.getAttribute('class'))
}
const tick=()=>new Promise(resolve=>setImmediate(resolve))
const sub='#subscription [data-do=sub]',dislike='#react [data-do=dislike]'
const text=selector=>{const el=$(selector);assert.ok(el,selector);return el.textContent.trim()}
function guestSubscription(selector){
 assert.equal($(selector)?.dataset.id,'u-'+account.id)
 click(selector)
 assert.ok($('#auth'))
 click('#dialog [data-do=close]')
 assert.equal(requests.some(url=>url.endsWith('/subscription')),false)
 assert.equal($$('.channelrow').length,0)
}
async function clickRoute(selector,hash){
 const changed=new Promise(resolve=>win.addEventListener('hashchange',resolve,{once:true}))
 click(selector)
 let timer
 const timeout=new Promise((_,reject)=>{timer=win.setTimeout(()=>reject(Error('No navigation to '+hash)),1500)})
 try{await Promise.race([changed,timeout])}finally{win.clearTimeout(timer)}
 assert.equal(win.location.hash,hash)
 await tick()
}
async function auth(pass='local-tests-only'){
 const f=$('#auth')
 f.elements.username.value=account.name
 f.elements.password.value=pass
 f.requestSubmit()
 await tick()
}
async function testSubscriptions(){
 const viewer={id:'viewer',name:'Зритель'}
 user=viewer
 await run('loadFeed()')
 route('watch/one');await tick()
 assert.equal(text('[data-subs]'),'1 подписчик')
 click(sub);await tick()
 assert.deepEqual(subscriptionWrites,[{subscribed:true}])
 assert.equal(text('[data-subs]'),'2 подписчика')
 assert.equal($$('#rail .channelrow[href="#channel/u-test"]').length,1)
 route('channel/u-test')
 assert.equal(text('[data-subs]'),'2 подписчика')
 assert.match(text('.channelhead [data-do=sub]'),/подписаны/i)
 route('subscriptions')
 assert.ok($('#main a[href="#watch/one"]'))
 assert.ok($('#main a[href="#shorts/short"]'))
 route('shorts/short');await tick()
 assert.match(text(sub),/подписаны/i)
 assert.equal(text('[data-subs]'),'2 подписчика')
 click(sub);await tick()
 assert.deepEqual(subscriptionWrites,[{subscribed:true},{subscribed:false}])
 assert.equal(text('[data-subs]'),'1 подписчик')
 assert.equal($$('#rail .channelrow').length,0)
 route('subscriptions')
 assert.equal($('#main a[href="#watch/one"]'),null)
 route('channel/u-test')
 assert.equal(text('[data-subs]'),'1 подписчик')
 click('.channelhead [data-do=sub]');await tick()
 assert.equal(text('[data-subs]'),'2 подписчика')
 assert.deepEqual(subscriptionWrites[2],{subscribed:true})

 user=account
 await run('loadFeed()')
 for(const path of ['channel/u-test','watch/one','shorts/short']){
   route(path);await tick()
   assert.equal($('#main [data-do=sub]'),null)
   assert.ok($('#main [data-do=studio], #main a[href="#studio"]'),path)
   assert.equal($$('#rail .channelrow').length,0)
 }
 await testStudio()
 // A fresh device should recover membership from the feed without local state.
 win.localStorage.removeItem('ntube.v2.'+viewer.id)
 user=viewer
 await run('loadFeed()')
 route('subscriptions')
 assert.ok($('#main a[href="#watch/one"]'))
 route('watch/one');await tick()
 assert.match(text(sub),/подписаны/i)
 // A change from another device should override the stale browser preference.
 subscriptions.clear()
 await run('loadFeed()');route('watch/one');await tick()
 assert.equal(text(sub),'Подписаться')
 assert.equal(text('[data-subs]'),'1 подписчик')
 // Local subscriptions from an earlier version need an explicit import.
 user=null;await run('loadFeed()')
 win.localStorage.setItem('ntube.v2.'+viewer.id,JSON.stringify({subscriptions:['u-test']}))
 user=viewer;await run('loadFeed()')
 route('subscriptions')
 assert.equal(subscriptionWrites.length,3)
 assert.equal($('#main a[href="#watch/one"]'),null)
 click('#main [data-do=import-subs]');await tick()
 assert.deepEqual(subscriptionWrites[3],{subscribed:true})
 assert.ok($('#main a[href="#watch/one"]'))
 assert.equal($('#main [data-do=import-subs]'),null)
 route('watch/one');await tick()
 console.log('PASS guest, own-channel and signed-in subscriptions, channel totals, cross-route and feed synchronization')
}
async function testStudio(){
 let ready
 studioDelay=new Promise(resolve=>{ready=resolve})
 click('#top [data-do=profile]')
 await clickRoute('#pop [data-do=studio]','#studio')
 assert.ok(requests.includes('/api/studio'))
 assert.ok($('#studioBody[aria-busy=true] [role=status]'))
 assert.doesNotMatch(text('#main'),/Тестовая публикация/)
 ready();studioDelay=null
 await tick()
 assert.deepEqual($$('.studio-metrics strong').map(x=>x.textContent),['2','153','8','6','1'])
 await clickRoute('#main a[href="#studio/content"]','#studio/content')
 assert.match(text('#main'),/Тестовая публикация/)
 assert.match(text('#main'),/Новый короткий ролик/)
 const query=$('#studioQuery')
 query.value='ПУБЛИКАЦИЯ'
 query.dispatchEvent(new win.Event('input',{bubbles:true}))
 assert.equal($$('#studioList .studio-name').length,1)
 click('#studioList [data-do=studio-edit][data-id=one]')
 const form=$('#studioEdit')
 assert.equal(form.elements.title.value,'Тестовая публикация')
 const changes={title:'Изменённый заголовок',description:'Новый текст',category:'Наука'}
 for(const [name,value] of Object.entries(changes))form.elements[name].value=value
 form.requestSubmit();await tick()
 assert.deepEqual(edits,[changes])
 assert.equal($('#dialog').open,false)
 assert.equal(text('#studioList .studio-name a[href="#watch/one"]'),changes.title)
 await clickRoute('#rail a[href="#studio/analytics"]','#studio/analytics')
 assert.deepEqual($$('#studioChart b').map(b=>b.textContent),['123','30'])
 click('[data-do=studio-metric][data-id=dislikes]')
 assert.deepEqual($$('#studioChart b').map(b=>b.textContent),['3','3'])
 await clickRoute('#rail a[href="#studio/comments"]','#studio/comments')
 assert.equal(text('.studio-comment p'),'Открытый комментарий')
 assert.equal(text('.studio-comment a'),changes.title)
 click('[data-do=studio-remove-comment]')
 click('#dialog [data-do=close]')
 assert.equal(socialWrites.some(item=>item.type==='delete'),false)
 click('[data-do=studio-remove-comment]')
 click('#dialog [data-do=studio-confirm-comment]');await tick()
 assert.deepEqual(socialWrites.at(-1),{type:'delete',id:'c1'})
 assert.equal($('#dialog').open,false)
 assert.equal($('.studio-comment'),null)
 assert.match(text('#studioBody'),/нет комментариев/)
 console.log('PASS studio loading, content search, metadata edits, analytics and comment moderation')
}
async function test(){
 await tick()
 const guest=()=>{
   assert.ok($('#top [data-do=register]'))
   assert.ok($('#top [data-do=login]'))
   assert.equal($$('.card,video,audio,iframe').length,0)
   assert.doesNotMatch(doc.body.innerHTML,/chatgpt|youtube|iceland/i)
 }
 guest()
 assert.match($('#main').textContent,/Пока нет видео/)
 checkAssets()
 for(const path of ['shorts','topic/Музыка','mine','subscriptions','watch/iceland','shorts/basket','library','popular','home']){
   route(path)
   assert.equal($$('.card,video,audio,iframe').length,0)
   assert.equal($$('.channelrow').length,0)
   checkAssets()
 }
 click('[data-do=register]')
 assert.ok($('#auth [autocomplete=new-password]'))
 click('[data-do=reveal]');assert.equal($('#auth [name=password]').type,'text')
 click('[data-do=reveal]');assert.equal($('#auth [name=password]').type,'password')
 await auth()
 assert.ok(requests.includes('/api/auth/register'))
 assert.ok($('#top [data-do=profile]'))
 click('#main [data-do=upload]');assert.equal($('#uploadForm input[name=channel]').value,account.name)
 click('#dialog [data-do=close]')
 click('[data-do=profile]');click('[data-do=logout]');await tick()
 guest()
 click('#main [data-do=upload]')
 click('#auth [data-do=swap]');click('#auth [data-do=swap]')
 await auth('wrong_password')
 assert.match($('#authError').textContent,/Неверный/)
 await auth()
 assert.ok($('#uploadForm'))
 click('#dialog [data-do=close]')
 click('[data-do=profile]');click('#pop [data-do=settings]');click('#dialog [data-do=theme]');assert.ok(doc.documentElement.classList.contains('light'))
 click('#dialog [data-do=delete-account]');$('#delete-account [name=password]').value='local-tests-only';$('#delete-account').requestSubmit()
 await tick()
 guest()
 assert.ok(requests.includes('/api/auth/delete'))
 assert.equal(Object.values(win.localStorage).some(x=>x.includes('local-tests-only')),false)
 for(const path of ['studio','studio/content','studio/analytics','studio/comments']){
   route(path)
   click('#main [data-do=login]');assert.ok($('#auth'));click('#dialog [data-do=close]')
 }
 assert.equal(requests.includes('/api/studio'),false)
 listing=[{id:'one',ownerId:account.id,title:'Тестовая публикация',cover:'/api/media/one.jpg',src:'/api/media/one.mp4',description:'',channel:account.name,category:'Музыка',duration:30,views:0,created:Date.now()}]
 await run('loadFeed()');route('home')
 assert.equal($$('.card').length,1)
 click('#main .more');click('#pop [data-do=later]');route('later');assert.equal($$('.card').length,1)
 route('watch/one');assert.ok($('#movie'))
 const viewsSent=()=>requests.filter(url=>url.endsWith('/view'))
 const emit=event=>$('#movie').dispatchEvent(new win.Event(event))
 emit('loadedmetadata');await tick()
 assert.deepEqual(viewsSent(),[])
 emit('playing');emit('playing');await tick()
 assert.deepEqual(viewsSent(),['/api/videos/one/view'])
 assert.equal($('.details [data-views]').textContent,'1 просмотр')
 assert.equal(text(dislike),'0')
 assert.equal(text('[data-subs]'),'1 подписчик')
 function guestActions(){
   assert.equal($('#commentForm'),null)
   assert.match($('#comments').textContent,/Открытый комментарий/)
   click('#comments [data-do=login]');assert.ok($('#auth'));click('#dialog [data-do=close]')
   for(const action of ['like','dislike']){
     click('#react [data-do='+action+']');assert.ok($('#auth'));click('#dialog [data-do=close]')
     assert.equal($('#react .voted'),null)
   }
   assert.equal(run('state.likes.length+state.dislikes.length'),0)
   assert.deepEqual(socialWrites,[])
 }
 guestActions()
 guestSubscription(sub)
 route('channel/u-test')
 guestSubscription('.channelhead [data-do=sub]')
 listing.push({...listing[0],id:'short',title:'Новый короткий ролик',category:'Shorts Музыка'})
 await run('loadFeed()');route('shorts/short')
 emit('playing');await tick()
 assert.equal($('.caption [data-views]').textContent,'1 просмотр')
 assert.equal(text(dislike),'7')
 guestSubscription(sub)
 click('[data-do=comments]')
 guestActions()
 assert.deepEqual(viewsSent(),['/api/videos/one/view','/api/videos/short/view'])
 console.log('PASS guest views, read-only comments and reaction login prompts on regular videos and Shorts')
 requests.length=0
 user={id:'owner-id',name:'SiteOwner',role:'owner'}
 await run('loadFeed()');route('watch/one')
 emit('loadedmetadata');emit('play');await tick()
 assert.deepEqual(viewsSent(),[])
 emit('playing');emit('pause');emit('playing');await tick()
 assert.deepEqual(viewsSent(),['/api/videos/one/view'])
 assert.equal($('.details [data-views]').textContent,'1 просмотр')
 assert.ok($('#commentForm'))
 assert.equal(text(dislike),'0')
 click('#react [data-do=like]');await tick()
 assert.ok($('#react [data-do=like].voted'))
 assert.equal(text('#react [data-do=like]'),'1')
 click('#react [data-do=dislike]');await tick()
 assert.ok($('#react [data-do=dislike].voted'))
 assert.equal(text(dislike),'1')
 assert.equal(text('#react [data-do=like]'),'0')
 assert.equal($('#react [data-do=like].voted'),null)
 assert.deepEqual(socialWrites,[{type:'like',liked:true},{type:'dislike',disliked:true}])
 route('shorts/short')
 assert.equal($('.caption [data-views]').textContent,'0 просмотров')
 emit('playing');emit('playing');await tick()
 assert.deepEqual(viewsSent(),['/api/videos/one/view','/api/videos/short/view'])
 assert.equal($('.caption [data-views]').textContent,'1 просмотр')
 assert.equal(text(dislike),'7')
 click(dislike);await tick()
 assert.equal(text(dislike),'8')
 assert.ok($(dislike+'.voted'))
 click(dislike);await tick()
 assert.equal(text(dislike),'7')
 assert.equal($(dislike+'.voted'),null)
 assert.deepEqual(socialWrites.slice(2),[{type:'dislike',disliked:true},{type:'dislike',disliked:false}])
 route('watch/one');await tick()
 assert.equal(text(dislike),'1')
 assert.ok($(dislike+'.voted'))
 route('home')
 assert.equal($('.card [data-views=one]').textContent,'1 просмотр')
 assert.equal($('.shortcard [data-views=short]').textContent,'1 просмотр')
 console.log('PASS guest playback, preloading, one view on playing, Shorts and feed counters')
 click('#main .more');assert.ok($('#pop [data-do=remove]'))
 click('[data-do=profile]');assert.ok($('#pop .owner-label'))
 click('#pop [data-do=settings]');assert.ok($('#dialog .owner-label'))
 assert.equal($('#dialog [data-do=delete-account]'),null)
 click('#dialog [data-do=password-form]')
 const form=$('#password-form')
 form.elements.password.value='current-test'
 form.elements.newPassword.value='next-test'
 form.elements.repeat.value='other-test'
 form.requestSubmit()
 await tick()
 assert.match($('#authError').textContent,/совпадают/)
 form.elements.repeat.value='next-test';form.requestSubmit();await tick()
 assert.ok(requests.includes('/api/auth/password'))
 assert.ok(!$('#dialog').open)
 await testSubscriptions()
 expire=true
 click('#react [data-do=dislike]');await tick()
 assert.ok($('#auth'))
 assert.equal($('#commentForm'),null)
 assert.equal($('#react .voted'),null)
 assert.deepEqual(errors,[])
 console.log('PASS empty home, no stock content, signup, login errors, logout, upload continuation, settings, delete, new video playback')
 win.close()
}
test().catch(error=>{console.error(error);win.close();process.exitCode=1})
