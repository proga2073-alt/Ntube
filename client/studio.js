'use strict';

// Studio uses fresh, account-scoped data, including uploads outside the public feed.
let studioData=null, studioRequest=0;
const studioTabs=[
 ['','layout','Обзор'],['content','square-play','Контент'],
 ['analytics','chart','Аналитика'],['comments','message-circle','Комментарии']
];
const studioMetrics=[
 ['views','eye','Просмотры'],['likes','thumbs-up','Лайки'],
 ['dislikes','thumbs-down','Дизлайки'],['comments','message-circle','Комментарии']
];
Object.assign(paths,{
 layout:'<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/>',
 chart:'<path d="M3 3v16a2 2 0 0 0 2 2h16M8 16v-5m5 5V4m5 12V8"/>',
 people:'<circle cx="9" cy="8" r="4"/><path d="M2 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M16 4a4 4 0 0 1 0 8m2 3a5 5 0 0 1 4 5v1"/>',
 refresh:'<path d="M20 6v5h-5M4 18v-5h5M4 9a8 8 0 0 1 15-1l1 3M4 13l1 3a8 8 0 0 0 15-1"/>'
});
const studioNumber=n=>Number(n||0).toLocaleString('ru-RU');
const studioDate=ts=>new Date(ts).toLocaleDateString('ru-RU',{day:'numeric',month:'short',year:'numeric'});
const studioSum=field=>studioData.videos.reduce((sum,v)=>sum+v[field],0);
const studioPart=()=>studioTabs.some(t=>t[0]===value)?value:'';
function studioTabsHTML(){
 return studioTabs.map(([slug,ico,label])=>`<a href="#studio${slug?'/'+slug:''}" class="navrow ${studioPart()===slug?'active':''}" ${studioPart()===slug?'aria-current="page"':''}>${icon(ico,21)}<span>${label}</span></a>`).join('');
}
function studioNavigation(){
 const tabs=studioTabsHTML();
 const exit=`<a href="#home" class="navrow">${icon('home',21)}<span>На главную</span></a>`;
 $('#rail').innerHTML=`<nav class="full" aria-label="Творческая студия">
 <div class="studio-owner">${myAv()}<b>${esc(me())}</b><small>Ваш канал</small></div>
 <div class="group">${tabs}</div><div class="group">${exit}${menuRow('settings','settings','Настройки')}</div></nav>
 <nav class="mini">${tabs}${exit}</nav>`;
 $('#bottom').innerHTML=tabs;
}
function studioStart(){
 if(!ready)return '<div class="feedloading" role="status">Загрузка…</div>';
 if(!user)return empty('clapperboard','Творческая студия','Войдите в Ntube, чтобы управлять каналом и смотреть статистику.',pill('login','','Войти','','primary'));
 const title=({content:'Контент канала',analytics:'Аналитика канала',comments:'Комментарии'})[studioPart()]||'Панель управления';
 return `<section class="studio">
   <div class="studio-top"><div><p>Творческая студия</p><h1>${title}</h1></div>
   <div>${button('studio-refresh','refresh','Обновить данные')}${pill('upload','upload','Загрузить видео','','primary')}</div></div>
   <div id="studioBody" aria-live="polite"><div class="studio-status" role="status">Загрузка данных канала…</div></div>
 </section>`;
}
async function loadStudio(){
 const dest=$('#studioBody'),viewer=user,seq=++studioRequest;
 if(!dest||!viewer)return;
 dest.setAttribute('aria-busy','true');
 try{
   const data=await request('studio');
   if(seq!==studioRequest||!dest.isConnected||viewer!==user)return;
   studioData={...data,videos:data.videos.map(feedVideo)};
   // Keep the public entries current when the creator opens a video from Studio.
   for(const v of studioData.videos){
     const item=video(v.id);
     if(item)Object.assign(item,v);
     else videos.push(v);
   }
   const part=studioPart();
   if(part==='analytics')dest.innerHTML=studioAnalytics();
   else if(part==='content')dest.innerHTML=studioContent();
   else if(part==='comments')dest.innerHTML=studioComments();
   else dest.innerHTML=studioDashboard();
   for(const option of dest.querySelectorAll('.studio-picks button'))option.setAttribute('aria-pressed',String(option.dataset.id==='views'));
   updateStudioList();
 }catch(e){
   if(!dest.isConnected||seq!==studioRequest)return;
   studioData=null;
   if(!user){sidebar();$('#main').innerHTML=studioStart();return}
   dest.innerHTML=empty('info','Не удалось загрузить данные',e.message,pill('studio-refresh','','Повторить'));
 }finally{dest.removeAttribute('aria-busy')}
}
function studioSummary(){
 const stats=[['people','Подписчики',studioData.subscribers],...studioMetrics.map(([key,ico,label])=>[ico,label,studioSum(key)])];
 return `<section class="studio-metrics" aria-label="Показатели канала за всё время">
 ${stats.map(([ico,label,n])=>`<div><span>${icon(ico,18)}${label}</span><strong>${studioNumber(n)}</strong></div>`).join('')}</section>`;
}
function studioCover(v){
 return `<a class="studio-cover" href="${watchUrl(v)}" aria-label="Смотреть видео «${esc(v.title)}»"><img src="${v.cover}" alt=""><span>${formatTime(v.duration)}</span></a>`;
}
function studioName(v){
 return `<div class="studio-name"><a href="${watchUrl(v)}">${esc(v.title)}</a><small>${v.short?'Shorts':'Видео'} · ${studioDate(v.created)}</small></div>`;
}
function studioBlank(title='На канале пока нет видео'){
 return `<div class="studio-blank"><img src="/empty.svg" alt="" width="226" height="136"><h2>${title}</h2><p>Загрузите первый ролик, чтобы следить за просмотрами и реакциями зрителей.</p>${pill('upload','upload','Загрузить видео','','primary')}</div>`;
}
function studioDashboard(){
 const latest=studioData.videos[0];
 const best=[...studioData.videos].sort((a,b)=>b.views-a.views).slice(0,4);
 const comments=studioData.comments.slice(0,3);
 const likes=studioSum('likes'),dislikes=studioSum('dislikes');
 const percent=likes+dislikes?Math.round(100*likes/(likes+dislikes)):null;
 const reactions=`<section class="studio-ratio"><div class="studio-heading"><h2>Оценки зрителей</h2>
 ${percent===null?'':`<strong>${percent}% лайков</strong>`}</div>
 ${percent===null?'<p>У ваших видео пока нет оценок.</p>':`<div class="studio-split"><i style="width:${percent}%"></i></div>
 <div class="studio-votes"><span>${icon('thumbs-up',17)} ${studioNumber(likes)}</span><span>${icon('thumbs-down',17)} ${studioNumber(dislikes)}</span></div>`}
 </section>`;
 const overview=latest?`<div class="studio-columns">
   <section class="studio-card recent-video"><h2>Последняя публикация</h2>
    ${studioCover(latest)}${studioName(latest)}
    <div class="studio-actions">${pill('studio-edit','pencil','Изменить',latest.id)}
    <a class="pill" href="#studio/content">Весь контент</a></div>
   </section>
   <section class="studio-card"><div class="studio-heading"><h2>Популярные видео</h2><a href="#studio/analytics">Аналитика</a></div>
   ${best.map(v=>`<div class="studio-rank">${studioCover(v)}${studioName(v)}<span title="Просмотры">${icon('eye',17)}${studioNumber(v.views)}</span></div>`).join('')}
   ${reactions}</section></div>`:studioBlank();
 return `${studioSummary()}${overview}
 <section class="studio-card"><div class="studio-heading"><h2>Новые комментарии</h2><a href="#studio/comments">Все комментарии</a></div>
 ${comments.length?comments.map(studioCommentRow).join(''):'<p class="studio-status">Здесь появятся комментарии зрителей.</p>'}
 </section>`;
}
function studioContent(){
 if(!studioData.videos.length)return studioBlank();
 return `<div class="studio-toolbar">
   <label class="studio-search">${icon('search',19)}<input type="search" id="studioQuery" autocomplete="off" placeholder="Поиск по видео" aria-label="Поиск по видео"></label>
   <select id="studioSort" aria-label="Сортировка видео"><option value="recent">Сначала новые</option><option value="views">По просмотрам</option><option value="likes">По лайкам</option><option value="dislikes">По дизлайкам</option><option value="comments">По комментариям</option></select>
 </div><section class="studio-card studio-catalog"><div id="studioList"></div></section>`;
}
function studioVideoRow(v){
 return `<div class="studio-video-row"><div class="studio-info">${studioCover(v)}${studioName(v)}</div>
 ${studioMetrics.map(([key,ico,label])=>`<span title="${label}">${icon(ico,17)}${studioNumber(v[key])}</span>`).join('')}
 <div class="studio-actions">${button('studio-edit','pencil','Изменить видео',v.id)}${button('remove','trash-2','Удалить видео',v.id)}</div></div>`;
}
function studioComments(){
 if(!studioData.comments.length)return '<section class="studio-card"><p class="studio-status">Под вашими видео пока нет комментариев.</p></section>';
 return `<div class="studio-toolbar"><span>Последние комментарии</span><select id="studioCommentFilter" aria-label="Фильтр по видео"><option value="">Все видео</option>
 ${studioData.videos.map(v=>`<option value="${v.id}">${esc(v.title)}</option>`).join('')}</select></div>
 <section class="studio-card" id="studioList"></section>`;
}
function studioCommentRow(c){
 const v=studioData.videos.find(item=>item.id===c.videoId);
 if(!v)return '';
 return `<div class="studio-comment">${av(null,c.author)}<div>
 <b>${esc(c.author)}</b> <small>${age(c.created)}</small><p>${esc(c.body)}</p>
 <a href="${watchUrl(v)}">${esc(v.title)}</a></div>
 ${button('studio-remove-comment','trash-2','Удалить комментарий',c.id)}</div>`;
}
function updateStudioList(){
 const dest=$('#studioList');
 if(!dest||!studioData)return;
 if($('#studioCommentFilter')){
   const id=$('#studioCommentFilter').value;
   dest.innerHTML=studioData.comments.filter(c=>!id||id===c.videoId).map(studioCommentRow).join('')||'<p class="studio-status">Под этим видео пока нет комментариев.</p>';
 }else if($('#studioQuery')){
   const q=$('#studioQuery').value.toLocaleLowerCase('ru').trim(),sort=$('#studioSort').value;
   const items=studioData.videos.filter(v=>v.title.toLocaleLowerCase('ru').includes(q));
   if(sort!=='recent')items.sort((a,b)=>b[sort]-a[sort]);
   dest.innerHTML=items.length?`<div class="studio-video-row studio-labels"><span>Видео</span>${studioMetrics.map(([,ico,label])=>`<span title="${label}" aria-label="${label}">${icon(ico,19)}</span>`).join('')}<span>Действия</span></div>`+items.map(studioVideoRow).join(''):'<p class="studio-status">Видео не найдены.</p>';
 }
}
function studioAnalytics(){
 return `${studioSummary()}<section class="studio-card">
 <div class="studio-heading"><h2>Сравнение видео</h2><small>За всё время</small></div>
 ${studioData.videos.length?`<div class="studio-picks">${studioMetrics.map(([key,,label])=>pill('studio-metric','',label,key)).join('')}</div>
 <div id="studioChart">${studioChart('views')}</div>`:'<p class="studio-status">Здесь можно будет сравнить статистику опубликованных видео.</p>'}
 </section>`;
}
function studioChart(metric){
 const list=[...studioData.videos].sort((a,b)=>b[metric]-a[metric]);
 const max=Math.max(1,...list.map(v=>v[metric]));
 return list.map(v=>`<a class="studio-bar" href="${watchUrl(v)}"><span>${esc(v.title)}</span>
 <div><i style="width:${100*v[metric]/max}%"></i></div><b>${studioNumber(v[metric])}</b></a>`).join('');
}
function studioEdit(v){
 const currentCategory=v.category.replace(/^Shorts /,'');
 const choices=Array.from(new Set([...topics.slice(1,10),'Другое',currentCategory]));
 modal('Сведения о видео',`<form id="studioEdit" data-id="${v.id}">
 <label>Название<input name="title" value="${esc(v.title)}" maxlength="120" required></label>
 <label>Описание<textarea name="description" rows="5" maxlength="5000">${esc(v.description)}</textarea></label>
 <label>Категория<select name="category">${choices.map(c=>`<option ${c===currentCategory?'selected':''}>${esc(c)}</option>`).join('')}</select></label>
 <div class="end">${pill('close','','Отмена')}<button class="pill primary" type="submit">Сохранить</button></div></form>`,'uploadbox');
}
async function saveStudioEdit(f,data){
 const submit=f.querySelector('[type=submit]');
 if(submit.disabled)return;
 submit.disabled=true;
 try{
   await request('videos/'+f.dataset.id+'/edit',Object.fromEntries(data));
   if(f.isConnected)close();
   await loadFeed();
   if(page==='studio')await loadStudio();
   toast('Изменения сохранены');
 }finally{submit.disabled=false}
}
async function studioAction(act,id,btn){
 if(!user){login();return}
 if(act==='studio-refresh'){btn.disabled=true;try{await loadStudio()}finally{btn.disabled=false}return}
 if(!studioData)return;
 if(act==='studio-edit'){
   const v=studioData.videos.find(v=>v.id===id);
   if(v)studioEdit(v);
 }else if(act==='studio-metric'){
   for(const option of $$('.studio-picks button'))option.setAttribute('aria-pressed',String(option===btn));
   $('#studioChart').innerHTML=studioChart(id);
 }else if(act==='studio-remove-comment'){
   modal('Удалить комментарий?',`<p>Комментарий исчезнет из обсуждения под видео. Восстановить его не получится.</p><div class="end">${pill('close','','Отмена')}${pill('studio-confirm-comment','','Удалить',id,'danger')}</div>`);
 }else if(act==='studio-confirm-comment'){
   const c=studioData.comments.find(item=>item.id===id);
   if(!c)return;
   btn.disabled=true;
   try{
     await request('social/'+c.videoId,{type:'delete',id});
     delete socialInfo[c.videoId];
     if(btn.isConnected)close();
     if(page==='studio')await loadStudio();
     toast('Комментарий удалён');
   }finally{btn.disabled=false}
 }
}
