'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[<>"'&]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const code=encodeURIComponent;
const formatTime=n=>[Math.floor(n/3600),Math.floor(n/60)%60,Math.floor(n)%60].slice(n>=3600?0:1).map((part,i)=>String(part).padStart(i?2:1,0)).join(':');
const icon=(name,size=24)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${name==='dots'?'currentColor':'none'}" stroke="${name==='dots'?'none':'currentColor'}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="i i-${name}">${paths[name]||''}</svg>`;
const button=(act,ico,label,id='',cls='round')=>`<button type="button" class="${cls}" data-do="${act}" data-id="${esc(id)}" aria-label="${esc(label)}" title="${esc(label)}">${icon(ico)}</button>`;
const pill=(act,ico,label,id='',cls='')=>`<button type="button" class="pill ${cls}" data-do="${act}" data-id="${esc(id)}">${ico?icon(ico,21):''}${esc(label)}</button>`;
const menuRow=(act,ico,label,id='',extra='')=>`<button type="button" class="menurow" data-do="${act}" data-id="${esc(id)}">${icon(ico,21)}<span>${esc(label)}</span>${extra}</button>`;
const topics=['Все','Музыка','Видеоигры','Технологии','Путешествия','Автомобили','Наука','Спорт','Кулинария','Природа','Подборки','Недавно добавленные','Просмотренные'];
const av=(_,name='')=>`<span class="avatar initial">${esc((name||'Г').slice(0,1).toUpperCase())}</span>`;
let user=null,storageKey='',state,socialInfo={},ready=false;
function changeUser(next){
  const key='ntube.v2.'+(next?.id||'guest');
  user=next;
  if(storageKey===key)return;
  storageKey=key;
  socialInfo={};
  studioData=null;
  let saved={};
  try{saved=JSON.parse(localStorage.getItem(key))||{}}catch{}
  state={history:[],likes:[],dislikes:[],later:[],hidden:[],lists:[],subscriptions:[],theme:'dark',position:{},recent:[],autoplay:false,...saved};
  if(!user){state.likes=[];state.dislikes=[]}
  document.documentElement.classList.toggle('light',state.theme==='light');
}
changeUser(null);
function save(){try{localStorage.setItem(storageKey,JSON.stringify(state))}catch{}}

function toggle(key,id){const has=state[key].includes(id);state[key]=has?state[key].filter(x=>x!==id):[id,...state[key]];save();return !has}
function recent(key,item){state[key]=[item,...state[key].filter(x=>x!==item)].slice(0,200);save()}
let videos=[],shared=false,current=null,page='',value='',compact=false,showAll=false,toastTimer,uploadUrl,recognition;
const video=id=>videos.find(v=>v.id===id);
const channel=id=>videos.find(v=>v.by===id);
const me=()=>user?.name||'Гость';
const myAv=()=>user?av('',me()):icon('circle-user-round',34);
const personal=v=>user&&v?.ownerId===user.id;
const owner=()=>user?.role==='owner';
const canRemove=item=>owner()||personal(item);
const roleLabel=()=>owner()?'<small class="owner-label">Владелец Ntube</small>':'';
const watchUrl=v=>v.short?'#shorts/'+v.id:'#watch/'+v.id;
const viewLabel=v=>typeof v.views==='number'?v.views.toLocaleString('ru-RU')+' '+(v.views%10===1 && v.views%100!==11?'просмотр':[2,3,4].includes(v.views%10)&&![12,13,14].includes(v.views%100)?'просмотра':'просмотров'):v.views+(v.live?' зрителей':' просмотров');
const views=v=>`<span data-views="${v.id}">${viewLabel(v)}</span>`;
function age(created){let seconds=(Date.now()-created)/1000;return seconds<60?'только что':seconds<3600?Math.floor(seconds/60)+' мин. назад':seconds<86400?Math.floor(seconds/3600)+' ч. назад':new Date(created).toLocaleDateString('ru-RU')}
function toast(msg){const t=$('#toast');if($('#dialog').open){let status=$('#modalstatus');if(!status){status=document.createElement('p');status.id='modalstatus';status.role='status';$('#dialog').append(status)}status.textContent=msg;status.scrollIntoView?.({block:'nearest'});return}t.textContent=msg;t.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.hidden=true,3200)}
function hideMenus(){$('#pop').hidden=true;$('#suggest')?.setAttribute('hidden','');document.body.classList.remove('drawer');$('#dimmer').hidden=true}
function pop(content,target,wide=false){
  const p=$('#pop');p.innerHTML=content;p.hidden=false;p.className=wide?'bigmenu':'';
  const r=target.getBoundingClientRect(),width=p.offsetWidth,height=p.offsetHeight;
  p.style.left=Math.max(8,Math.min(innerWidth-width-10,r.right-width))+'px';
  p.style.top=(r.bottom+height+14<innerHeight?r.bottom+6:Math.max(8,r.top-height-5))+'px';
}
function modal(title,content,cls=''){
  const d=$('#dialog');d.className=cls;d.innerHTML=`<div class="modalhead"><h2>${esc(title)}</h2>${button('close','x','Закрыть')}</div>`+content;
  if(!d.open)d.showModal();
}
function close(){$('#dialog').close()}
$('#dialog').addEventListener('close',()=>{if($('#dialog').open)return;if(uploadUrl)URL.revokeObjectURL(uploadUrl);uploadUrl=null;recognition?.abort();recognition=null;$('#dialog').innerHTML=''});
const theme=()=>document.documentElement.classList.toggle('light',state.theme==='light');
theme();
function header(){
 $('#top').innerHTML=`<div class="leftHead">${button('nav','menu','Главное меню')}<a class="brand" href="#home" aria-label="Ntube, главная"><img src="/mark.svg" alt=""><b>Ntube</b><sup>RU</sup></a></div>
 <div id="searchBox">${button('hide-search','chevron-left','Назад')}<form id="search" role="search" autocomplete="off"><div class="field"><input aria-label="Поиск" id="query" type="text" placeholder="Введите запрос" value="${page==='search'?esc(value):''}" maxlength="140">${button('clear','x','Очистить запрос')}</div><button class="lens" title="Поиск" aria-label="Поиск">${icon('search',23)}</button><div id="suggest" hidden></div></form>${button('mic','mic','Голосовой поиск','','round mic')}</div>
 <div class="rightHead">${button('show-search','search','Поиск')}${pill('upload','plus','Создать','','create')}${user?`${button('bell','bell','Уведомления','','round alerts')}<button class="profile" data-do="profile" title="${esc(me())}" aria-label="Профиль">${myAv()}</button>`:pill('login','circle-user-round','Войти','','signin')+pill('register','','Регистрация','','signup')}</div>`;
}
const homeItems=[['home','home','Главная'],['shorts','shorts','Shorts'],['subscriptions','subs','Подписки']];
const libraryItems=[['history','history','История'],['lists','list-video','Плейлисты'],['mine','square-play','Ваши видео'],['later','clock-3','Смотреть позже'],['likes','thumbs-up','Понравившиеся']];
const exploreItems=[['popular','flame','В тренде'],['topic/Музыка','music-2','Музыка'],['topic/Видеоигры','gamepad-2','Видеоигры'],['topic/Спорт','trophy','Спорт']];
function navItem([path,ico,label]){let selected=page===path||page+'/'+value===path;return `<a href="#${path}" class="navrow ${selected?'active':''}" ${selected?'aria-current="page"':''}>${icon(ico)}<span>${label}</span></a>`}
function sidebar(){
 document.body.classList.toggle('in-studio',page==='studio');
 document.body.classList.toggle('compact',compact);document.body.classList.toggle('watching',page==='watch');
 if(page==='studio'&&user){studioNavigation();return}
 const links=followedChannels();
 $('#rail').innerHTML=`<nav class="full"><div class="group mainNav">${homeItems.map(navItem).join('')}</div>
 <div class="group"><a class="navhead" href="#library">Вы ${icon('chevron-right',17)}</a>${user?navItem(['studio','clapperboard','Творческая студия']):''}${libraryItems.map(navItem).join('')}</div>
 ${links.length?`<div class="group"><a class="navhead" href="#subscriptions">Подписки ${icon('chevron-right',17)}</a>
 ${links.slice(0,showAll?undefined:6).map((v,i)=>`<a class="navrow channelrow ${page==='channel'&&value===v.by?'active':''}" href="#channel/${v.by}">${av(v.avatar,v.channel)}<span>${esc(v.channel)}</span></a>`).join('')}
 ${links.length>6?`<button class="navrow" data-do="more-subs">${icon(showAll?'chevron-up':'chevron-down')}<span>${showAll?'Свернуть':'Показать ещё'}</span></button>`:''}</div>`:''}
 <div class="group"><div class="navhead">Навигатор</div>${exploreItems.map(navItem).join('')}</div>
 <div class="group">${menuRow('settings','settings','Настройки')}${menuRow('help','circle-help','Справка')}</div></nav>
 <nav class="mini">${[...homeItems,['library','circle-user-round','Вы']].map(navItem).join('')}</nav>`;
 $('#bottom').innerHTML=[...homeItems.slice(0,2),['upload','circle-plus','Создать'],homeItems[2],['library','circle-user-round','Вы']].map(x=>x[0]==='upload'?button('upload','circle-plus','Создать'):navItem(x)).join('');
}
function chips(){
 let selected=page==='topic'?value:'Все';
 return `<div id="chips"><button data-do="backchips" aria-label="Прокрутить влево" hidden>${icon('chevron-left',21)}</button><div id="track">${topics.map(t=>`<a class="chip${selected===t?' selected':''}" href="${t==='Все'?'#home':'#topic/'+code(t)}">${t}</a>`).join('')}</div><button data-do="nextchips" aria-label="Прокрутить вправо">${icon('chevron-right',21)}</button></div>`;
}
function chipEdges(){
 let t=$('#track');if(!t)return;
 t.previousElementSibling.hidden=t.scrollLeft<2;
 t.nextElementSibling.hidden=t.scrollWidth-t.scrollLeft-t.clientWidth<2;
}
function thumb(v){
 const progress=state.position[v.id];
 return `<div class="thumb"><img src="${v.cover}" alt="" loading="lazy">${v.live?`<span class="livebadge">${icon('radio',16)}В ЭФИРЕ</span>`:`<span class="duration">${formatTime(v.duration)}</span>`}
 ${progress&&v.duration?`<i class="watched" style="width:${Math.min(100,100*progress/v.duration)}%"></i>`:''}</div>`;
}
function card(v,mode=''){
 return `<article class="card ${mode}"><a class="picture" aria-label="${esc(v.title)}" href="${watchUrl(v)}">${thumb(v)}</a>
 <div class="desc"><a class="author" href="#channel/${v.by}" aria-label="${esc(v.channel)}">${av(v.avatar,v.channel)}</a>
 <div class="text"><a class="title" href="${watchUrl(v)}" title="${esc(v.title)}">${esc(v.title)}</a>
 <a class="byline" href="#channel/${v.by}">${esc(v.channel)}${v.verified?icon('verified',14):''}</a>
 <div class="meta">${views(v)}${v.live?'':' • '+(v.ago||age(v.created))}</div></div>
 ${button('actions','dots','Действия',v.id,'more round')}</div></article>`;
}
function shortCard(v){return `<article class="card shortcard"><a href="#shorts/${v.id}" class="picture"><img src="${v.cover}" loading="lazy" alt="${esc(v.title)}"></a><div class="desc"><div class="text"><a class="title" href="#shorts/${v.id}">${esc(v.title)}</a><div class="meta">${views(v)}</div></div>${button('actions','dots','Действия',v.id,'more round')}</div></article>`}
function grid(list,cls=''){return list.length?`<div class="grid ${cls}">${list.map(v=>card(v)).join('')}</div>`:''}
function shortsBlock(list){
 if(!list.length)return '';
 return `<section class="shortsrow"><div class="rowheading"><h2>${icon('shorts',28)}Shorts</h2>${button('shelfmenu','dots','Настроить Shorts')}</div><div class="shelf">${list.map(shortCard).join('')}</div><button class="roll round" aria-label="Следующие Shorts" data-do="nextshorts">${icon('chevron-right')}</button></section>`
}
function byIds(ids){return ids.map(video).filter(Boolean)}
function empty(iconName,title,desc='',cta=''){return `<div class="empty">${icon(iconName,54)}<h2>${esc(title)}</h2><p>${esc(desc)}</p>${cta}</div>`}
const subscriberNoun=new Intl.PluralRules('ru');
function subscriberText(n=0){
 const noun={one:'подписчик',few:'подписчика',many:'подписчиков'}[subscriberNoun.select(n)]||'подписчиков';
 return n.toLocaleString('ru-RU')+' '+noun;
}
const subCount=v=>`<span data-subs="${v.by}">${subscriberText(v.subscribers)}</span>`;
const follows=v=>Boolean(user&&!personal(v)&&v.subscribed);
const followedChannels=()=>Array.from(new Set(videos.filter(follows).map(v=>v.by)),channel);
const subButton=v=>personal(v)?pill('studio','clapperboard','Студия'):follows(v)?pill('sub','bell','Вы подписаны',v.by):pill('sub','','Подписаться',v.by,'primary');
function pendingSubscriptions(){
 return user?Array.from(new Set(state.subscriptions)).map(channel).filter(v=>v&&!personal(v)&&!v.subscribed):[];
}
async function setSubscription(v,subscribed){
 if(!user){login();return}
 if(!v||personal(v))return;
 const viewer=user;
 const result=await request('channels/'+v.ownerId+'/subscription',{subscribed});
 if(user!==viewer)return;
 for(const item of videos)if(item.by===v.by){
   item.subscribers=result.subscribers;item.subscribed=result.subscribed;
 }
 if(state.subscriptions.includes(v.by)){state.subscriptions=state.subscriptions.filter(id=>id!==v.by);save()}
 for(const el of $$('[data-subs]'))if(el.dataset.subs===v.by)el.textContent=subscriberText(result.subscribers);
 sidebar();
 if(current)updateButtons(current);
 else if(page==='channel'||page==='subscriptions')render(false);
 return result.subscribed;
}
const toHome='<a class="pill primary" href="#home">На главную</a>';
const findMatches=query=>{
 let norm=t=>t.toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[^a-zа-я0-9]+/g,' ').trim();
 return videos.filter(v=>{let terms=norm([v.title,v.channel,v.category,v.short?'short shorts':'',v.id, v.description].join(' '));return norm(query).split(' ').every(s=>terms.includes(s))});
};
function firstVideo(short=false){
 return `<div class="firstvideo"><img src="/empty.svg" alt="" width="300" height="180">
 <h1>${short?'Пока нет Shorts':'Пока нет видео'}</h1>
 <p>${short?'Загрузите вертикальное видео длиной до трёх минут.':'Загрузите первое видео, чтобы оно появилось в ленте Ntube.'}</p>
 ${pill('upload','upload',short?'Загрузить Shorts':'Загрузить видео','','publish')}</div>`
}
function feed(){
 let visible=videos.filter(v=>!state.hidden.includes(v.id)),list=visible,heading='',tools='',lead='',noResult='Здесь пока нет видео',cta=toHome;
 switch(page){
   case 'home':{
     let all=visible.filter(v=>!v.short), shorts=visible.filter(v=>v.short);
     if(!ready)return '<div class="feedloading" role="status">Загрузка…</div>';
     if(!shared)return empty('info','Не удалось загрузить ленту','',pill('reload','','Повторить'));
     if(!visible.length&&!videos.length)return firstVideo();
     if(!visible.length||(all.length===0&&state.noShorts))return empty('eye-off','Все видео скрыты','',pill('unhide','eye','Показать видео'));
     return chips()+grid(all.slice(0,6))+(state.noShorts?'':shortsBlock(shorts))+grid(all.slice(6),'rest');
   }
   case 'topic':{
     if(value==='Просмотренные')list=byIds(state.history);
     else if(value==='Недавно добавленные'){let rank=v=>v.created?-v.created:v.live?0:v.ago==='вчера'?1:parseInt(v.ago)*(v.ago.includes('недел')?7:v.ago.includes('месяц')?30:1);list=[...visible].sort((a,b)=>rank(a)-rank(b))}
     else list=visible.filter(v=>v.category.includes(value));
     return chips()+(list.length?grid(list.filter(v=>!v.short))+shortsBlock(list.filter(v=>v.short)):empty('history',noResult,'Посмотрите другие категории',toHome));
   }
   case 'search':heading='Результаты поиска по запросу «'+value+'»';list=findMatches(value);noResult='Ничего не найдено';break;
   case 'channel':{
     const v=channel(value);if(!v)return empty('user-round','Канал не найден','',toHome);
     list=videos.filter(m=>m.by===value);
     lead=`<section class="channelhead">${av(v.avatar,v.channel)}<div><h1>${esc(v.channel)} ${v.verified?icon('verified',20):''}</h1><p>${subCount(v)} • ${list.length} видео</p>${subButton(v)}</div></section>`;heading='Видео';break;
   }
   case 'popular':heading='В тренде';list=[...visible].sort((a,b)=>count(b)-count(a));break;
   case 'subscriptions':{
     if(!user)return empty('subs','Подписки','Войдите в Ntube, чтобы подписываться на каналы.',pill('login','','Войти','','primary'));
     heading='Подписки';list=visible.filter(follows);noResult='Подпишитесь на интересные каналы';
     lead=`<div class="channelstrip">${followedChannels().map(v=>`<a href="#channel/${v.by}">${av(v.avatar,v.channel)}${esc(v.channel)}</a>`).join('')}</div>`;
     const pending=pendingSubscriptions();
     if(pending.length)lead+=`<div class="legacy-subs"><p>В этом браузере остались прежние подписки на каналы ${pending.map(v=>esc(v.channel)).join(', ')}.</p>${pill('import-subs','','Перенести в аккаунт')}</div>`;
     break;
   }
   case 'library':return `<section class="channelhead">${myAv()}<div><h1>${esc(me())}</h1>${user?pill('studio','clapperboard','Творческая студия'):''} ${pill('settings','settings','Настройки')}</div></section>`+libraryItems.map(([id,ico,label])=>`<a class="librarylink" href="#${id}">${icon(ico)}${label} ${icon('chevron-right',20)}</a>${grid(id==='mine'?videos.filter(personal).slice(0,3):byIds((state[id]||[]).slice(0,3)))}`).join('');
   case 'studio':return studioStart();
   case 'mine':heading='Ваши видео';list=videos.filter(personal);cta=pill('upload','upload','Загрузить видео');if(list.length)tools=cta;break;
   case 'lists':{
     const create=pill('newlist','plus','Новый плейлист');let items=state.lists.map(l=>`<a class="listTile" href="#list/${l.id}">${video(l.ids[0])?thumb(video(l.ids[0])):icon('list-video',44)}<b>${esc(l.title)}</b><span>${l.ids.length} видео</span></a>`).join('');
     return `<div class="rowheading"><h1>Плейлисты</h1>${create}</div>`+(items?`<div class="grid">${items}</div>`:empty('list-video','Создайте свой первый плейлист','Вы сможете добавлять в него любые видео.'));
   }
   case 'list':{const l=state.lists.find(l=>l.id===value);if(!l)return empty('list-video','Плейлист не найден','',toHome);heading=l.title;list=byIds(l.ids);tools=pill('deletelist','trash-2','Удалить плейлист',l.id);break}
   case 'history':case 'likes':case 'later':
    heading=libraryItems.find(x=>x[0]===page)[2];list=byIds(state[page]);
    if(page==='history'&&list.length)tools=pill('clearhistory','trash-2','Очистить историю');
    break;
   default:return empty('search','Страница не найдена','',toHome);
 }
 return lead+`<div class="rowheading"><h1>${esc(heading)}</h1>${tools}</div>`+(list.length?grid(list):empty('video',noResult,page==='search'?'Попробуйте другие ключевые слова.':'',cta));
}
function count(v){return parseFloat(String(v.views).replace(',','.'))*(String(v.views).includes('млн')?1e6:String(v.views).includes('тыс')?1000:1)}

function player(v){
 return `<video id="movie" controls autoplay playsinline ${v.short?'loop':''} poster="${v.cover}" src="${v.src}"></video>`;
}
function reacts(v){
 const s=socialInfo[v.id];
 function reaction(act,label,ico,n,pressed){
   const count=(n??Number(pressed)).toLocaleString('ru-RU');
   return `<button class="pill ${pressed?'voted':''}" data-do="${act}" data-id="${v.id}" aria-label="${label}, ${count}" title="${label}" aria-pressed="${pressed}">${icon(ico,21)}<span>${count}</span></button>`;
 }
 return `<div class="reactions">${reaction('like','Нравится','thumbs-up',s?.likes,state.likes.includes(v.id))}${reaction('dislike','Не нравится','thumbs-down',s?.dislikes,state.dislikes.includes(v.id))}</div>`;
}
function watch(v){
 const recs=videos.filter(x=>!x.short&&x.id!==v.id&&!state.hidden.includes(x.id)).sort((a,b)=>Number(b.by===v.by)-Number(a.by===v.by));
 return `<div class="watchpage"><div class="primarycol"><div class="player">${player(v)}</div>
 <h1>${esc(v.title)}</h1>
 <div class="watchbar"><div class="channelinfo"><a href="#channel/${v.by}">${av(v.avatar,v.channel)}<div><b>${esc(v.channel)} ${v.verified?icon('verified',14):''}</b><small>${subCount(v)}</small></div></a><span id="subscription">${subButton(v)}</span></div>
 <div class="actions"><span id="react">${reacts(v)}</span>${pill('share','share-2','Поделиться',v.id)}${button('actions','dots','Другие действия',v.id,'pill')}</div></div>
 <div class="details"><b>${views(v)} ${v.live?' • В эфире':' • '+(v.ago||age(v.created))}</b><p>${esc(v.description)}</p>
</div>
 <section id="comments">${comments(v)}</section></div>
 <div class="recommended"><div class="rowheading"><h2>Следующее видео</h2>${switcher('autoplay','Автовоспроизведение',state.autoplay)}</div>${recs.map(x=>card(x,'small')).join('')}</div></div>`;
}
function switcher(key,label,checked){return `<button class="toggle" role="switch" aria-checked="${checked}" aria-label="${label}" title="${label}" data-do="${key}"><i></i></button>`}
const shortList=()=>videos.filter(v=>v.short&&!state.hidden.includes(v.id));
function reel(v){
 return `<section class="reel"><div class="reelvideo">${player(v)}<div class="caption"><div><a href="#channel/${v.by}">${av(v.avatar,v.channel)}<span class="reel-author">${esc(v.channel)}${subCount(v)}</span></a><span id="subscription">${subButton(v)}</span></div><h2>${esc(v.title)}</h2>${views(v)}</div></div><div class="shorttools"><div id="react">${reacts(v)}</div>${button('comments','message-circle','Комментарии',v.id)}${button('share','share-2','Поделиться',v.id)}${button('actions','dots','Действия',v.id)}<a href="#channel/${v.by}">${av(v.avatar,v.channel)}</a></div>
 <div class="shortnav">${button('prev','chevron-up','Предыдущее видео')}${button('next','chevron-down','Следующее видео')}</div></section>`
}
function slide(step){
 const list=shortList(),pos=list.indexOf(current);
 if(list.length)location.replace('#shorts/'+list[(pos+step+list.length)%list.length].id);
}
function comments(v){
 const list=socialInfo[v.id]?.comments||[];
 const composer=user
   ? `<form id="commentForm">${myAv()}<input name="body" placeholder="Введите комментарий" aria-label="Комментарий" maxlength="2000" required autocomplete="off"><button type="submit" class="round" title="Отправить" aria-label="Отправить">${icon('send',20)}</button></form>`
   : pill('login','','Войти и написать комментарий','','signin');
 return `<h2>${list.length?'Комментарии ('+list.length+')':'Комментарии'}</h2>${composer}
 ${list.map(c=>`<div class="comment">${av('',c.author)}<div><b>${esc(c.author)}</b> <span>${age(c.created)}</span><p>${esc(c.body)}</p></div>${(canRemove(c)||personal(v))?button('delcomment','trash-2','Удалить комментарий',c.id):''}</div>`).join('')}`;
}
async function request(path,data,method){
 const r=await fetch('/api/'+path,data instanceof FormData?{method:'POST',body:data}:data?{method:method||'POST',body:JSON.stringify(data),headers:{'Content-Type':'application/json'}}:{method:method||'GET'});
 const p=await r.json().catch(()=>({error:'Не удалось получить ответ от сервера.'}));if(r.status===401&&!path.startsWith('auth/')){changeUser(null);header();login(path==='videos')}
 if(!r.ok||p.error)throw Error(p.error||'Ошибка сервера');return p;
}
const feedVideo=v=>({...v,by:'u-'+v.ownerId,short:v.category.startsWith('Shorts ')&&v.duration<=180,verified:false});
async function loadFeed(){
 try{const p=await request('feed');if(!Array.isArray(p.videos))return;
 changeUser(p.user);shared=true;
 videos=p.videos.map(feedVideo);
 }catch{shared=false}finally{ready=true}
}
function updateButtons(v){
 if(current!==v)return;
 if($('#react'))$('#react').innerHTML=reacts(v);
 if($('#subscription'))$('#subscription').innerHTML=subButton(v);
}
async function social(v,data){
 if(!shared)return;
 if(data&&!user){login();return}
 const viewer=user;
 try{
 const s=await request('social/'+v.id,data);
 if(viewer!==user)return;
 socialInfo[v.id]=s;
 if(user){
   if(state.likes.includes(v.id)!==Boolean(s.liked))toggle('likes',v.id);
   if(state.dislikes.includes(v.id)!==Boolean(s.disliked))toggle('dislikes',v.id);
 }
 updateButtons(v);
 if(current===v&&$('#comments')&&(data?.type==='comment'||!$('#commentForm input')?.value))$('#comments').innerHTML=comments(v);
 }catch(e){
   if(viewer&&!user&&current){
     updateButtons(current);
     if($('#comments'))$('#comments').innerHTML=comments(current);
   }
   if(data)toast(e.message);
 }
}
async function registerPlayback(v, player){
 if(current!==v || !player.isConnected)return;
 try{
   const response=await fetch('/api/videos/'+v.id+'/view',{method:'POST',keepalive:true});
   if(!response.ok)return;
   const result=await response.json();
   if(!Number.isSafeInteger(result.views)||result.views<0)return;
   const item=video(v.id);
   if(!item)return;
   item.views=result.views;
   for(const node of $$('[data-views]'))if(node.dataset.views===v.id)node.textContent=viewLabel(item);
 }catch{ /* Playback stays available if the connection drops. */ }
}
function playback(v){
 recent('history',v.id);social(v);
 const m=$('#movie');if(!m)return;
 m.addEventListener('playing',()=>registerPlayback(v,m),{once:true});
 m.onloadedmetadata=()=>{let time=state.position[v.id];if(time&&!v.short&&time<m.duration-2)m.currentTime=time};
 m.ontimeupdate=()=>{if(!v.short&&m.currentTime>1){let t=Math.floor(m.currentTime);if(t!==state.position[v.id]){state.position[v.id]=t;save()}}};
 m.onended=()=>{state.position[v.id]=v.duration;save();let next=$('.recommended .picture');if(state.autoplay&&next)next.click()};
 m.onerror=()=>toast('Не удалось воспроизвести это видео');
 m.play().catch(()=>{m.muted=true;m.play().catch(()=>{})});
 if(v.short){let y=0;m.addEventListener('touchstart',e=>y=e.touches[0].clientY);m.addEventListener('touchend',e=>{let dy=y-e.changedTouches[0].clientY;if(Math.abs(dy)>58)slide(Math.sign(dy))})}
}
function render(reset=true){
 if($('#dialog').open)close();hideMenus();
 for(const media of $$('#main video,#main audio'))media.pause();
 const route=location.hash.slice(1).split('/');
 page=route.shift()||'home';try{value=decodeURIComponent(route.join('/'))}catch{value=''}
 current=page==='watch'?video(value):page==='shorts'?(value?shortList().find(v=>v.id===value):shortList()[0]):null;
 header();sidebar();
 document.body.classList.toggle('shortview',page==='shorts');
 document.title=(page==='studio'?'Творческая студия — ':current?current.title+' — ':page==='search'?value+' — ':'')+'Ntube';
 $('#main').innerHTML=page==='watch'?current?watch(current):empty('video','Видео не найдено','',toHome):page==='shorts'?current?reel(current):value?empty('shorts','Видео не найдено','',toHome):firstVideo(true):feed();
 const track=$('#track');
 if(track){track.onscroll=chipEdges;track.addEventListener('wheel',e=>{if(Math.abs(e.deltaY)>Math.abs(e.deltaX)){track.scrollLeft+=e.deltaY;e.preventDefault()}},{passive:false});
 const selected=$('#track .selected');if(selected&&selected.offsetLeft+selected.offsetWidth>track.clientWidth)track.scrollLeft=selected.offsetLeft-track.clientWidth/2;chipEdges()}
 if(reset)window.scrollTo(0,0);
 if(current)playback(current);
 if(page==='studio'&&user)loadStudio()
}
function navigate(path){if(location.hash===path)render();else location.hash=path}
function search(term){$('#suggest').hidden=true;let q=term.trim();if(!q){$('#query').focus();return}recent('recent',q);navigate('#search/'+code(q))}
function suggest(){
 let q=$('#query').value.trim(),p=$('#suggest');
 let rows=q?[...new Set([...topics.filter(t=>t.toLowerCase().includes(q.toLowerCase())),...findMatches(q).map(v=>v.title)])].slice(0,7):state.recent.slice(0,6);
 p.hidden=!rows.length;p.innerHTML=rows.map(t=>menuRow('suggest',q?'search':'history',t,t)).join('');
}
function context(v,target){
 let content=menuRow('later','clock-3',state.later.includes(v.id)?'Убрать из «Смотреть позже»':'Смотреть позже',v.id)+menuRow('save','list-plus','Сохранить в плейлист',v.id)+menuRow('share','share-2','Поделиться',v.id)+'<hr>';
 if(page==='list')content+=menuRow('unlist','trash-2','Убрать из плейлиста',v.id);
 if(canRemove(v))content+=menuRow('remove','trash-2','Удалить видео',v.id);
 else if(page==='history')content+=menuRow('forget','trash-2','Убрать из истории',v.id);
 else if(page==='likes')content+=menuRow('like','thumbs-down','Убрать из понравившихся',v.id);
 else if(!current)content+=menuRow('hide','eye-off','Не интересует',v.id);
 if(current)content+=menuRow('channel','circle-user-round','Перейти на канал',v.by);
 pop(content,target)
}
function showLists(id){
 modal('Сохранить в плейлист',`<div class="savelist">${[{id:'later',title:'Смотреть позже',ids:state.later},...state.lists].map(l=>`<label><input type="checkbox" data-list="${l.id}" value="${id}" ${l.ids.includes(id)?'checked':''}>${esc(l.title)}</label>`).join('')}</div>`+pill('newlist','plus','Создать плейлист',id));
}
function newList(id){
 modal('Новый плейлист',`<form id="newlist" data-id="${id}"><label>Название<input type="text" name="title" placeholder="Мой плейлист" required maxlength="80" autofocus></label><div class="end"><button class="pill primary">Создать</button></div></form>`)
}
function login(afterUpload=false, mode='login', username=''){
 const registration=mode==='register';
 modal(registration?'Регистрация в Ntube':'Вход в Ntube',`
   <form id="auth" method="post" data-mode="${mode}" data-upload="${afterUpload?'yes':'no'}">
     ${afterUpload?'<p>Войдите или создайте аккаунт, чтобы загрузить видео.</p>':''}
     <label>Имя пользователя
       <input type="text" name="username" autocomplete="username" value="${esc(username)}" required minlength="3" maxlength="30" autocorrect="off" autocapitalize="none" spellcheck="false" autofocus>
     </label>
     ${registration?'<small>От 3 до 30 символов. Можно использовать кириллицу, латиницу, цифры и знак _.</small>':''}
     <label>Пароль
       <span class="passwordField"><input name="password" type="password" required autocomplete="${registration?'new-password':'current-password'}" minlength="8" maxlength="128">${button('reveal','eye','Показать пароль')}</span>
     </label>
     ${registration?'<small>Не менее 8 символов. Сохраните пароль в надёжном месте. Восстановление по почте пока недоступно.</small>':''}
     <div id="authError" role="alert"></div>
     <button class="pill primary" type="submit">${registration?'Зарегистрироваться':'Войти'}</button>
     <div class="authswap">${registration?'Уже есть аккаунт?':'Нет аккаунта?'} <button type="button" data-do="swap">${registration?'Войти':'Зарегистрироваться'}</button></div>
   </form>`,'authbox');
 $('#auth [name=username]').focus();
}
function deleteAccount(){
 modal('Удалить аккаунт?',`<form id="delete-account" method="post">
 <p>Ваши подписки, комментарии, лайки и дизлайки будут удалены навсегда. Если вы загружали видео, сначала удалите их в разделе «Ваши видео».</p>
 <label>Пароль<input type="password" name="password" required autocomplete="current-password"></label>
 <div id="authError" role="alert"></div>
 <div class="end">${pill('close','','Отмена')}<button class="pill danger">Удалить аккаунт</button></div></form>`)
}
async function authSubmit(f,data){
 const deleting=f.id==='delete-account', action=deleting?'delete':f.dataset.mode,afterUpload=f.dataset.upload==='yes';
 const submit=f.querySelector('button:not([type=button])'), message=f.querySelector('#authError')
 if(submit.disabled)return;
 message.textContent='';submit.disabled=true;
 try{
   const body={password:data.get('password')};
   if(!deleting)body.username=data.get('username').trim();
   const result=await request('auth/'+action,body);
   if(deleting){try{localStorage.removeItem(storageKey)}catch{}}
   changeUser(result.user);
   await loadFeed();
   if(!deleting&&!user)throw Error('Не удалось сохранить вход. Проверьте разрешение на использование cookie и войдите снова.');
   close();render(false);
   if(deleting)toast('Аккаунт удалён');
   else if(afterUpload)upload();
   else toast(action==='register'?'Аккаунт создан':'Вы вошли в Ntube');
 }catch(e){message.textContent=e.message;f.elements.password.value='';f.elements.password.focus()}
 finally{submit.disabled=false}
}
async function logout(){
 await request('auth/logout',{});
 changeUser(null);render(false);toast('Вы вышли из аккаунта')
}

function upload(){
 if(!user){login(true);return}
 if(!shared){modal('Загрузка видео','<p>Сервис загрузки сейчас недоступен. Попробуйте обновить страницу.</p>'+pill('retry','upload','Повторить'));return}
 modal('Загрузка видео',`<form id="uploadForm"><label class="drop">${icon('cloud-upload',40)}<b>Выбрать видео</b><span>MP4 или WebM, до 50 МБ</span><input type="file" id="file" name="file" accept="video/mp4,video/webm" required></label><div id="preview"></div><label>Название<input name="title" maxlength="120" required></label><label>Канал<input name="channel" value="${esc(me())}" readonly></label><label>Описание<textarea name="description" rows="2" maxlength="5000"></textarea></label><label>Категория<select name="category">${[...topics.slice(1,10),'Другое'].map(x=>'<option>'+x+'</option>').join('')}</select></label><label id="asShort" hidden><input type="checkbox" name="asShort"> Опубликовать как Shorts</label><p>Видео и название канала будут видны всем. Загружайте только материалы, на которые у вас есть права.</p><button class="pill primary" disabled>Опубликовать</button></form>`,'uploadbox')
}
let coverBlob=null,duration=0;
function chooseFile(input){
 const f=input.files[0],form=input.form,submit=$('#uploadForm button');submit.disabled=true;
 if(!f)return;
 if(f.size>=50*1024*1024||!['video/mp4','video/webm'].includes(f.type)){input.value='';toast('Нужен файл MP4 или WebM меньше 50 МБ');return}
 if(uploadUrl)URL.revokeObjectURL(uploadUrl);uploadUrl=URL.createObjectURL(f);
 if(!form.elements.title.value)form.elements.title.value=f.name.replace(/\.[^.]+$/,'').slice(0,120);
 const m=document.createElement('video');m.muted=true;m.controls=true;m.playsInline=true;m.src=uploadUrl;$('#preview').replaceChildren(m);
 m.onerror=()=>toast('Браузер не смог открыть видео');
 m.onloadedmetadata=()=>{duration=m.duration;
 if(!Number.isFinite(duration)||duration<=0){toast('У этого видео не удалось определить длительность. Выберите другой файл.');return}
 const eligible=m.videoHeight>m.videoWidth&&duration<=180;
 $('#asShort').hidden=!eligible;form.elements.asShort.checked=eligible;
 m.currentTime=Math.min(duration*.12,5)};
 m.onseeked=()=>{const c=document.createElement('canvas');c.width=800;c.height=450;const ctx=c.getContext('2d');const factor=Math.max(800/m.videoWidth,450/m.videoHeight);ctx.drawImage(m,(800-m.videoWidth*factor)/2,(450-m.videoHeight*factor)/2,m.videoWidth*factor,m.videoHeight*factor);c.toBlob(blob=>{coverBlob=blob;submit.disabled=!blob},'image/jpeg',.9)};
}
function passwordForm(){
 modal('Сменить пароль',`<form id="password-form" method="post">
   <input type="text" name="username" autocomplete="username" value="${esc(me())}" readonly hidden>
   <label>Текущий пароль<input name="password" type="password" required autocomplete="current-password" maxlength="128" autofocus></label>
   <label>Новый пароль<input name="newPassword" type="password" required minlength="8" maxlength="128" autocomplete="new-password"></label>
   <label>Повторите новый пароль<input name="repeat" type="password" required minlength="8" maxlength="128" autocomplete="new-password"></label>
   <p>Используйте от 8 до 128 символов. После смены пароля на других устройствах потребуется войти заново.</p>
   <div id="authError" role="alert"></div>
   <div class="end">${pill('close','','Отмена')}<button type="submit" class="pill primary">Сохранить</button></div>
 </form>`);
}
async function changePassword(f, data){
 const message=f.querySelector('#authError'),submit=f.querySelector('[type=submit]');
 if(submit.disabled)return;
 const newPassword=data.get('newPassword');
 if(newPassword!==data.get('repeat')){message.textContent='Пароли не совпадают.';return}
 submit.disabled=true;
 try{
   const result=await request('auth/password',{password:data.get('password'),newPassword});
   changeUser(result.user);close();toast('Пароль изменён');
 }catch(e){message.textContent=e.message}
 finally{submit.disabled=false}
}
function settings(){modal('Настройки',`<form id="prefs">${user?`<div class="userline">${myAv()}<div><b>${esc(me())}</b>${roleLabel()}</div></div>`:''}
 ${user?menuRow('password-form','user-round-pen','Сменить пароль'):''}
 ${owner()?'<p class="roleinfo">Вы можете удалять любые видео и комментарии. Для удаления видео откройте меню с тремя точками под роликом.</p>':''}
 <div class="setting">Светлая тема ${switcher('theme','Светлая тема',state.theme==='light')}</div>
 <div class="setting">Автовоспроизведение ${switcher('autoplay','Автовоспроизведение',state.autoplay)}</div>
 <div class="setting">Shorts на главной ${switcher('showshelf','Shorts на главной',!state.noShorts)}</div>
 ${state.hidden.length?pill('unhide','eye','Показать скрытые видео'):''}
 <p>Подписки сохраняются в аккаунте Ntube. Плейлисты, история и настройки хранятся в этом браузере.</p><div class="end">${user&&!owner()?pill("delete-account","","Удалить аккаунт","","delete-account"):""}<button class="pill primary">Готово</button></div></form>`)}
function voice(){
 let Record=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(!Record){toast('Голосовой поиск не поддерживается браузером');$('#query').focus();return}
 modal('Голосовой поиск','<div class="listen">'+icon('mic',38)+'<p>Слушаю…</p></div>');
 recognition=new Record();recognition.lang='ru-RU';
 recognition.onresult=e=>{const t=e.results[0][0].transcript;close();search(t)};
 recognition.onerror=()=>{if($('.listen p'))$('.listen p').textContent='Не удалось распознать речь. Проверьте доступ к микрофону.'};
 try{recognition.start()}catch{$('.listen p').textContent='Голосовой поиск недоступен.'}
}

async function execute(btn){
 const act=btn.dataset.do,id=btn.dataset.id||'',v=video(id);
 if(act.startsWith('studio-'))return studioAction(act,id,btn);
 switch(act){
 case 'close':close();break;
 case 'nav':
   if(innerWidth<1200||page==='watch'){document.body.classList.toggle('drawer');$('#dimmer').hidden=!document.body.classList.contains('drawer')}
   else{compact=!compact;sidebar();chipEdges()}break;
 case 'more-subs':showAll=!showAll;sidebar();break;
 case 'clear':$('#query').value='';$('#query').focus();suggest();break;
 case 'mic':voice();break;
 case 'show-search':$('#top').classList.add('searching');$('#query').focus();break;
 case 'hide-search':$('#top').classList.remove('searching');break;
 case 'suggest':search(id);break;
 case 'backchips':case 'nextchips':$('#track').scrollBy({left:(act==='backchips'?-1:1)*310,behavior:'smooth'});break;
 case 'nextshorts':{let s=$('.shelf');const last=s.scrollLeft+s.clientWidth>=s.scrollWidth-3;s.scrollTo({left:last?0:s.scrollLeft+.87*s.clientWidth,behavior:'smooth'});break}
 case 'shelfmenu':pop(menuRow('hide-shelf','eye-off','Скрыть раздел Shorts'),btn);break;
 case 'hide-shelf':state.noShorts=true;save();render(false);toast('Вернуть Shorts можно в настройках');break;
 case 'bell':state.seen=true;save();btn.classList.remove('unread');
   pop('<h2>Уведомления</h2>'+ (followedChannels().slice(0,5).map(x=>`<a href="${watchUrl(x)}" class="notification">${av(x.avatar,x.channel)}<div><b>${esc(x.channel)}</b><span>${esc(x.title)}</span></div><img src="${x.cover}" alt=""></a>`).join('')||'<p>Новых уведомлений нет</p>'),btn,true);break;
 case 'profile':pop(`<div class="userline">${myAv()}<div><b>${esc(me())}</b>${roleLabel()}</div></div><hr>`+menuRow('studio','clapperboard','Творческая студия')+menuRow('library','circle-user-round','Моя библиотека')+menuRow('mine','square-play','Ваши видео')+menuRow('settings','settings','Настройки')+menuRow('theme',state.theme==='dark'?'sun':'moon',state.theme==='dark'?'Светлая тема':'Тёмная тема')+menuRow('help','circle-help','Справка')+'<hr>'+menuRow('logout','log-out','Выйти'),btn);break;
 case 'studio':case 'library':case 'mine':navigate('#'+act);break;
 case 'channel':navigate('#channel/'+id);break;
 case 'theme':state.theme=state.theme==='dark'?'light':'dark';save();theme();btn.setAttribute('aria-checked',state.theme==='light');break;
 case 'showshelf':state.noShorts=!state.noShorts;save();btn.setAttribute('aria-checked',!state.noShorts);break;
 case 'autoplay':state.autoplay=!state.autoplay;save();btn.setAttribute('aria-checked',state.autoplay);break;
 case 'help':modal('Справка Ntube','<p>Ищите по названию, теме или каналу. Нажмите /, чтобы перейти к поиску. В Shorts листайте вверх и вниз или используйте клавиши ↑ и ↓.</p><p>Смотреть видео и читать комментарии могут все. Каждый ролик получает один просмотр от аккаунта. Для гостей Ntube учитывает один просмотр на браузер с помощью cookie.</p><p>Войдите в Ntube, чтобы подписываться на каналы, ставить лайки и дизлайки, писать комментарии и загружать видео.</p><p>С помощью меню под роликом можно поделиться ссылкой или сохранить видео в плейлист.</p>');break;
 case 'settings':settings();break;
 case 'password-form':passwordForm();break;
 case 'login':login();break;
 case 'register':login(false,'register');break;
 case 'swap':{const f=$('#auth');login(f.dataset.upload==='yes',f.dataset.mode==='login'?'register':'login',f.elements.username.value);break}
 case 'reveal':{const inp=$('#auth [name=password]');const show=inp.type==='password';inp.type=show?'text':'password';btn.innerHTML=icon(show?'eye-off':'eye',20);btn.title=show?'Скрыть пароль':'Показать пароль';btn.setAttribute('aria-label',btn.title);break}
 case 'logout':await logout();break;
 case 'delete-account':deleteAccount();break;
 case 'reload':await loadFeed();render();break;
 case 'retry':await loadFeed();upload();break;
 case 'upload':upload();break;
 case 'actions':context(v,btn);break;
 case 'share':{
 const url=location.origin+location.pathname+watchUrl(v);
 modal('Поделиться видео',`<p>${esc(v.title)}</p><div class="copybox"><input aria-label="Ссылка на видео" readonly value="${esc(url)}">${pill('copy','copy','Копировать')}</div>`);break}
 case 'copy':{const input=$('.copybox input');input.select();try{await navigator.clipboard.writeText(input.value);toast('Ссылка скопирована');close()}catch{if(document.execCommand('copy')){close();toast('Ссылка скопирована')}else toast('Скопируйте выделенную ссылку')}break}
 case 'sub':{
   const target=channel(id);
   if(!user){login();break}
   if(!target||personal(target))break;
   btn.disabled=true;
   try{
     const active=await setSubscription(target,!follows(target));
     if(active!==undefined)toast(active?'Подписка оформлена':'Подписка отменена');
   }finally{btn.disabled=false}
   break}
 case 'import-subs':{
   btn.disabled=true;
   try{
     for(const target of pendingSubscriptions())await setSubscription(target,true);
     toast('Подписки перенесены в аккаунт')
   }finally{btn.disabled=false}
   break}
 case 'later':toast(toggle('later',id)?'Добавлено в «Смотреть позже»':'Убрано из «Смотреть позже»');if(page==='later')render(false);break;
 case 'save':showLists(id);break;
 case 'newlist':newList(id);break;
 case 'unlist':{const l=state.lists.find(l=>l.id===value);l.ids=l.ids.filter(x=>x!==id);save();render(false);break}
 case 'deletelist':modal('Удалить плейлист?', '<p>Сами видео останутся доступными.</p><div class="end">'+pill('close','','Отмена')+pill('confirm-list','trash-2','Удалить',id,'danger')+'</div>');break;
 case 'confirm-list':state.lists=state.lists.filter(l=>l.id!==id);save();close();navigate('#lists');break;
 case 'forget':state.history=state.history.filter(x=>x!==id);delete state.position[id];save();render(false);break;
 case 'clearhistory':modal('Очистить историю просмотра?', '<p>История и позиции просмотра будут удалены из этого браузера.</p><div class="end">'+pill('close','','Отмена')+pill('confirm-history','','Очистить','','danger')+'</div>');break;
 case 'confirm-history':state.history=[];state.position={};save();close();render();break;
 case 'remove':modal('Удалить видео?', '<p>Видео и комментарии будут удалены навсегда.</p><div class="end">'+pill('close','','Отмена')+pill('confirm-remove','trash-2','Удалить',id,'danger')+'</div>');break;
 case 'confirm-remove':await request('videos/'+id,null,'DELETE');await loadFeed();close();if(current)navigate('#mine');else render();break;
 case 'hide':toggle('hidden',id);render(false);toast('Видео скрыто. Вернуть его можно в настройках');break;
 case 'unhide':state.noShorts=false;state.hidden=[];save();close();render(false);break;
 case 'like':case 'dislike':{
 if(!user){login();break}
 await social(v,act==='like'
   ? {type:'like',liked:!state.likes.includes(id)}
   : {type:'dislike',disliked:!state.dislikes.includes(id)});
 if(page==='likes'&&user)render(false);break}
 case 'comments':modal('Обсуждение','<section id="comments">'+comments(v)+'</section>');break;
 case 'delcomment':{
   if((owner()||personal(current))&&!personal(socialInfo[current.id]?.comments.find(c=>c.id===id))){
     if(!window.confirm('Удалить комментарий другого пользователя?'))break;
   }
   await social(current,{type:'delete',id});break;
 }
 case 'prev':case 'next':slide(act==='next'?1:-1);break;
 }
}
document.addEventListener('click',e=>{
 const hit=e.target.closest('button[data-do]'),p=$('#pop'),a=e.target.closest('a');
 if(hit) e.preventDefault();
 if(!e.target.closest('#search'))$('#suggest').hidden=true;
 const popupTrigger=hit&&['profile','bell','actions','shelfmenu'].includes(hit.dataset.do);
 if(!p.hidden){p.hidden=true;if(popupTrigger&&p.dataset.trigger===hit.dataset.do+hit.dataset.id)return}
 if(popupTrigger)p.dataset.trigger=hit.dataset.do+hit.dataset.id;
 if(e.target===$('#dimmer')||a)hideMenus();
 if(a?.hash&&a.hash===location.hash){window.scrollTo(0,0);if(page==='search')$('#query').blur()}
 if(e.target===$('#dialog')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()}
 if(hit)execute(hit).catch(err=>toast(err.message||'Не удалось выполнить действие'));
});
document.addEventListener('submit',async e=>{
 e.preventDefault();const f=e.target,data=new FormData(f);
 try{
 switch(f.id){
  case 'search':search($('#query').value);break;
  case 'commentForm':if(!user){login();break}if(data.get('body').trim())await social(current,{type:'comment',body:data.get('body')});break;
  case 'newlist':{
    const id=f.dataset.id,title=data.get('title').trim();if(!title)return;
    const l={id:crypto.randomUUID(),title,ids:id?[id]:[]};state.lists.push(l);save();close();if(page==='lists')render();toast('Плейлист создан');break}
  case 'auth':case 'delete-account':await authSubmit(f,data);break;
  case 'password-form':await changePassword(f,data);break;
  case 'studioEdit':await saveStudioEdit(f,data);break;
  case 'prefs':save();close();header();if(!current)render(false);break;
  case 'uploadForm':{
   const b=$('#uploadForm button');b.disabled=true;b.textContent='Загрузка…';
   try{if(data.get('asShort'))data.set('category','Shorts '+data.get('category'));data.set('duration',duration);data.set('cover',coverBlob,'cover.jpg');const result=await request('videos',data);await loadFeed();close();navigate(page==='studio'?'#studio/content':video(result.id)?watchUrl(video(result.id)):'#mine');toast('Видео опубликовано')}
   finally{b.disabled=false;b.textContent='Опубликовать'}break}
 }
 }catch(err){toast(err.message)}
});
document.addEventListener('change',e=>{
 const input=e.target;if(input.id==='file')chooseFile(input);
 if(input.id==='studioCommentFilter'||input.id==='studioSort')updateStudioList();
 if(!input.dataset.list)return;let list=input.dataset.list==='later'?state.later:state.lists.find(l=>l.id===input.dataset.list).ids;
 const idx=list.indexOf(input.value);if(idx===-1)list.unshift(input.value);else list.splice(idx,1);save();
});
document.addEventListener('input',e=>{if(e.target.id==='query')suggest();if(e.target.id==='studioQuery')updateStudioList()});
document.addEventListener('focusin',e=>{if(e.target.id==='query')suggest()});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){hideMenus();$('#top').classList.remove('searching');return}
 if($('#dialog').open)return;
 if(e.target.closest?.('input,textarea,select')){if(e.target.id==='query'&&e.key==='ArrowDown'&&!$('#suggest').hidden){e.preventDefault();$('#suggest button')?.focus()}return}
 if(e.key==='/'&&!e.ctrlKey&&!e.metaKey){e.preventDefault();$('#top').classList.add('searching');$('#query').focus()}
 if(page==='shorts'&&['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();slide(e.key==='ArrowDown'?1:-1)}
 if((e.key===' '||e.key==='k')&&$('#movie')&&!e.target.closest('button,a,video')){e.preventDefault();let m=$('#movie');if(m.paused)m.play();else m.pause()}
});
let lastSlide=0;
window.addEventListener('wheel',e=>{if(page==='shorts'&&!e.target.closest('#rail,dialog,#pop')&&!$('#dialog').open&&Math.abs(e.deltaY)>20&&Date.now()-lastSlide>500){lastSlide=Date.now();slide(Math.sign(e.deltaY))}},{passive:true});
window.addEventListener('resize',chipEdges);window.addEventListener('scroll',()=>$('#pop').hidden=true);
window.addEventListener('hashchange',()=>render());
render();
loadFeed().then(()=>{
 if(page==='create'){history.replaceState(null,'','#home');render();upload();return}
 if(!$('#dialog').open&&document.activeElement?.id!=='query')render(false);
 else if(page==='home'&&$('.feedloading'))$('#main').innerHTML=feed();
});

