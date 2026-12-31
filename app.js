'use strict';
const PRICE=1000, COACH_PRICE=500, ORGANIZER_PRICE=PRICE-COACH_PRICE, LESSON_SECONDS=3600, TIMER_KEY='skto-lessons-timer-v1', KEY='skto-lessons-v1', MIN_CODE=100, MAX_CODE=9999;
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const escapeHtml=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>new Intl.NumberFormat('ru-RU').format(n)+' ₽';
const pad=n=>String(n).padStart(2,'0');
const keyDate=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const asDate=s=>{const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d,12)};
const plus=(s,n)=>{const d=asDate(s);d.setDate(d.getDate()+n);return keyDate(d)};
const today=()=>keyDate(new Date());
const weekStart=s=>plus(s,-((asDate(s).getDay()+6)%7));
const monthStart=s=>s.slice(0,7)+'-01';
const monthShift=(s,n)=>{const d=asDate(monthStart(s));d.setMonth(d.getMonth()+n);return keyDate(d)};
const validDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&keyDate(asDate(s))===s&&s>='1900-01-01'&&s<='9999-12-31';
const validTime=s=>typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const fullDate=s=>asDate(s).toLocaleDateString('ru-RU',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
const shortDate=s=>asDate(s).toLocaleDateString('ru-RU',{day:'numeric',month:'short'});
const cleanName=s=>String(s??'').trim().replace(/\s+/g,' ').slice(0,100);
const uid=()=>globalThis.crypto?.randomUUID?.()??'id-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
// Расписание катка хранится отдельно от фактических занятий, но входит в резервную копию.
const ICE=[{start:'13:30',end:'14:00'},{start:'16:00',end:'16:30'},{start:'18:30',end:'19:00'}];
const clone=x=>JSON.parse(JSON.stringify(x));
const regularSchedule=()=>({weekday:{open:'18:30',close:'22:00',breaks:[],closed:false},saturday:{open:'12:00',close:'22:00',breaks:clone(ICE),closed:false},sunday:{open:'11:00',close:'22:00',breaks:clone(ICE),closed:false}});
const blank=()=>({version:1,clients:[],lessons:[],usedCodes:[],rink:{weekly:regularSchedule(),dates:{}}});
const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
const hhmm=m=>pad(Math.floor(m/60))+':'+pad(m%60);
function parseTime(t){let v=String(t??'').trim();if(/^\d{3,4}$/.test(v)){v=v.padStart(4,'0');v=v.slice(0,2)+':'+v.slice(2)}else if(/^\d:[0-5]\d$/.test(v))v='0'+v;return validTime(v)?v:''}
function validateDay(x){
 if(!x||!validTime(x.open)||!validTime(x.close)||x.open>=x.close||typeof x.closed!=='boolean'||!Array.isArray(x.breaks)||x.breaks.length>48)throw Error('Укажите корректные часы работы катка.');
 const breaks=x.breaks.map(b=>{if(!b||!validTime(b.start)||!validTime(b.end)||b.start>=b.end||b.start<x.open||b.end>x.close)throw Error('Перерыв должен быть внутри часов работы, начало раньше окончания.');return {start:b.start,end:b.end}}).sort((a,b)=>a.start.localeCompare(b.start));
 for(let i=1;i<breaks.length;i++)if(breaks[i].start<breaks[i-1].end)throw Error('Перерывы не должны пересекаться.');
 return {open:x.open,close:x.close,closed:x.closed,breaks};
}
function validateRink(r){
 if(r===undefined)return blank().rink;
 if(!r||!r.weekly||!r.dates||Array.isArray(r.dates)||typeof r.dates!=='object')throw Error('Некорректный график катка.');
 const weekly={};for(const k of ['weekday','saturday','sunday'])weekly[k]=validateDay(r.weekly[k]);
 const dates={};for(const [d,x] of Object.entries(r.dates)){if(!validDate(d))throw Error('Некорректная дата графика.');dates[d]=validateDay(x)}
 return {weekly,dates};
}
const weekKind=d=>['sunday','weekday','weekday','weekday','weekday','weekday','saturday'][asDate(d).getDay()];
function holidaySchedule(d){
 let open,close='22:00';
 if(d==='2026-12-31'){open='12:00';close='20:00'}
 else if(d==='2027-01-01')open='14:00';
 else if(d>='2027-01-02'&&d<='2027-01-10')open='12:00';
 else return null;
 return {open,close,closed:false,breaks:ICE.filter(b=>b.start>=open&&b.end<=close).map(b=>({...b}))};
}
function rinkDay(d,r=state.rink){return r.dates[d]??holidaySchedule(d)??r.weekly[weekKind(d)]}
function conflicts(d,t,r=state.rink){
 if(!validDate(d)||!validTime(t))return '';
 const x=rinkDay(d,r),start=minutes(t),end=start+60;
 if(x.closed)return 'Каток закрыт';
 if(start<minutes(x.open)||end>minutes(x.close))return 'Вне часов работы '+x.open+' – '+x.close;
 const b=x.breaks.find(b=>start<minutes(b.end)&&end>minutes(b.start));
 return b?'Подготовка льда '+b.start+' – '+b.end:'';
}
function slots(d,r=state.rink){
 const x=rinkDay(d,r);if(x.closed)return [];
 const out=new Set();
 // 30-минутная сетка, плюс начало каждого доступного участка после нестандартного перерыва.
 for(const begin of [minutes(x.open),...x.breaks.map(b=>minutes(b.end))]){
  for(let m=begin;m+60<=minutes(x.close);m+=30){const t=hhmm(m);if(!conflicts(d,t,r))out.add(t)}
 }
 return [...out].sort();
}

function validate(v){
 if(!v||v.version!==1||!Array.isArray(v.clients)||!Array.isArray(v.lessons)||!Array.isArray(v.usedCodes))throw Error('Неверный формат резервной копии.');
 const clients=[],ids=new Set(),names=new Set();
 for(const c of v.clients){const name=cleanName(c?.name);if(!c||typeof c.id!=='string'||!/^([a-zA-Z0-9_-]{1,100})$/.test(c.id)||ids.has(c.id)||!name||names.has(name.toLocaleLowerCase('ru')))throw Error('Некорректный список учеников.');ids.add(c.id);names.add(name.toLocaleLowerCase('ru'));clients.push({id:c.id,name});}
 const lessons=[],lessonIds=new Set(),codes=new Set(),slots=new Set();
 for(const l of v.lessons){const code=Number(l?.code);if(!l||typeof l.id!=='string'||!/^([a-zA-Z0-9_-]{1,100})$/.test(l.id)||lessonIds.has(l.id)||!ids.has(l.clientId)||!validDate(l.date)||!validTime(l.time)||!Number.isInteger(code)||code<MIN_CODE||code>MAX_CODE||codes.has(code)||!['planned','paid','cancelled'].includes(l.status))throw Error('Некорректные данные занятия или повторяющийся код.');
 const slot=[l.clientId,l.date,l.time].join('|');if(l.status!=='cancelled'&&slots.has(slot))throw Error('В копии два одинаковых занятия.');if(l.status!=='cancelled')slots.add(slot);
 lessonIds.add(l.id);codes.add(code);lessons.push({id:l.id,clientId:l.clientId,date:l.date,time:l.time,code,status:l.status,note:String(l.note??'').slice(0,500)});}
 const used=new Set([...codes]);for(const x of v.usedCodes){const n=Number(x);if(!Number.isInteger(n)||n<MIN_CODE||n>MAX_CODE)throw Error('Некорректный архив кодов.');used.add(n)}
 return {version:1,clients,lessons,usedCodes:[...used],rink:validateRink(v.rink)};
}
let startupError='',state=blank();
try{const raw=localStorage.getItem(KEY);if(raw)state=validate(JSON.parse(raw));}catch(e){startupError='Не удалось прочитать сохранённые данные. Чтобы не потерять их, изменения заблокированы; сделайте резервную копию через «Ещё».'}
function commit(next){if(startupError)throw Error(startupError);const checked=validate(next);try{localStorage.setItem(KEY,JSON.stringify(checked))}catch(e){throw Error('Не удалось сохранить данные. Проверьте свободную память и доступ к хранилищу.');}state=checked;}
const draft=()=>JSON.parse(JSON.stringify(state));
function newCode(next){const used=new Set(next.usedCodes);const available=[];for(let i=MIN_CODE;i<=MAX_CODE;i++)if(!used.has(i))available.push(i);if(!available.length)throw Error('Все 9 900 кодов уже использованы. Сохраните архив и обратитесь к администратору.');let n;if(globalThis.crypto?.getRandomValues){const a=new Uint32Array(1);const max=2**32-(2**32%available.length);do{crypto.getRandomValues(a)}while(a[0]>=max);n=a[0]%available.length}else n=Math.floor(Math.random()*available.length);const code=available[n];next.usedCodes.push(code);return code}
function assignCode(next,entered=''){const v=String(entered).trim();if(!v)return newCode(next);if(!/^[1-9]\d{2,3}$/.test(v))throw Error('Код должен содержать 3–4 цифры, от 100 до 9999.');const n=Number(v);if(next.usedCodes.includes(n))throw Error('Код '+n+' уже использовался. Оставьте поле пустым для нового кода, а старый укажите в заметке.');next.usedCodes.push(n);return n}
function timeEnd(t){const [h,m]=t.split(':').map(Number);return pad((h+1)%24)+':'+pad(m)}
function timeRange(t){return t+' — '+timeEnd(t)}
function findClient(id){return state.clients.find(c=>c.id===id)}
function nameOf(id){return findClient(id)?.name??'Ученик'}
function clientIn(next,name){name=cleanName(name);if(!name)throw Error('Укажите имя ученика.');let c=next.clients.find(x=>x.name.toLocaleLowerCase('ru')===name.toLocaleLowerCase('ru'));if(!c){c={id:uid(),name};next.clients.push(c)}return c}
function stats(ls){const active=ls.filter(l=>l.status!=='cancelled'),paidCount=active.filter(l=>l.status==='paid').length,count=active.length;return {total:count*PRICE,paid:paidCount*PRICE,count,coach:count*COACH_PRICE,coachPaid:paidCount*COACH_PRICE,organizer:count*ORGANIZER_PRICE,organizerPaid:paidCount*ORGANIZER_PRICE}}
function range(from,to){return state.lessons.filter(l=>l.date>=from&&l.date<=to)}
const sorted=ls=>[...ls].sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time)||nameOf(a.clientId).localeCompare(nameOf(b.clientId),'ru'));
let selected=today(),tab='schedule',calMode='week',clientQuery='',ticketQuery='',ticketFilter='all',reportMode='month';
const statuses={planned:'Запланировано',paid:'Оплачено',cancelled:'Отменено'};
let toastTimer;
function toast(msg){const e=$('#toast');e.textContent=msg;e.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>e.classList.remove('show'),2800)}
function metric(label,s,period){return '<button class="metric" data-report="'+period+'"><small>'+label+'</small><b>'+money(s.coach)+'</b><em>Всего '+money(s.total)+'</em><em>'+s.count+' '+(s.count===1?'занятие':s.count>=2&&s.count<=4?'занятия':'зан.')+'</em></button>'}
function metrics(){const ws=weekStart(selected),ms=monthStart(selected),me=plus(monthShift(selected,1),-1);return '<div class="metrics">'+metric('День',stats(range(selected,selected)),'day')+metric('Неделя',stats(range(ws,plus(ws,6))),'week')+metric('Месяц',stats(range(ms,me)),'month')+'</div><p class="sub">Ваш доход по расписанию · 500 ₽ тренеру из 1 000 ₽ за ученика · без отменённых</p>'}
function calendar(){const ws=weekStart(selected),ms=monthStart(selected);let first=ws,days=7,label=shortDate(ws)+' — '+shortDate(plus(ws,6))+' '+asDate(plus(ws,6)).getFullYear();if(calMode==='month'){first=weekStart(ms);const end=plus(monthShift(ms,1),-1);days=Math.ceil((Math.round((asDate(end)-asDate(first))/86400000)+1)/7)*7;label=asDate(ms).toLocaleDateString('ru-RU',{month:'long',year:'numeric'})}
 let html='<div class="card calendar"><div class="calhead"><button class="arrow" data-shift="-1" aria-label="Предыдущий период">‹</button><h2>'+label+'</h2><button class="arrow" data-shift="1" aria-label="Следующий период">›</button></div><div class="seg"><button data-cal="week" class="'+(calMode==='week'?'active':'')+'">Неделя</button><button data-cal="month" class="'+(calMode==='month'?'active':'')+'">Месяц</button></div><div class="grid">'+['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(x=>'<div class="weekday">'+x+'</div>').join('');
 for(let i=0;i<days;i++){const d=plus(first,i),s=stats(range(d,d));html+='<button data-date="'+d+'" aria-label="'+fullDate(d)+', занятий '+s.count+'" class="day '+(selected===d?'selected ':'')+(d===today()?'today ':'')+(calMode==='month'&&d.slice(0,7)!==ms.slice(0,7)?'outside ':'')+(s.count?'':'empty')+'"><span>'+asDate(d).getDate()+'</span><span class="dots">'+(s.count?s.count+' зан.':'·')+'</span></button>'}
 return html+'</div></div>'}
function person(l,withDate=false){return '<article class="person '+(l.status==='cancelled'?'cancelled':'')+'"><div><div class="name">'+escapeHtml(nameOf(l.clientId))+'</div>'+(withDate?'<div class="ticketDate">'+shortDate(l.date)+' · '+timeRange(l.time)+'</div>':'')+(l.note?'<div class="note">'+escapeHtml(l.note)+'</div>':'')+'<span class="status '+l.status+'">'+statuses[l.status]+'</span></div><button class="code" data-copy="'+l.code+'" aria-label="Скопировать код '+l.code+'"><small>Код талона</small>'+l.code+'</button><div class="actions">'+(l.status==='planned'?'<button class="pay" data-paid="'+l.id+'">✓ Оплачено</button>':l.status==='paid'?'<button data-unpay="'+l.id+'">Вернуть в план</button>':'<button data-restore="'+l.id+'">Восстановить</button>')+'<button data-edit="'+l.id+'">Изменить</button></div></article>'}
function rinkCard(d){
 const x=rinkDay(d),source=state.rink.dates[d]?'Изменено вручную':holidaySchedule(d)?'Праздничный график':'Обычный график';
 return '<div class="card rinkCard"><div class="row"><div><strong>❄ Каток «Заречье»</strong><p class="sub">'+source+' · '+(x.closed?'закрыто':x.open+' — '+x.close)+'</p></div><button data-rinkday>График</button></div>'+(x.closed?'':x.breaks.length?'<p class="iceSummary">Подготовка: '+x.breaks.map(b=>b.start+'–'+b.end).join(' · ')+'</p>':'<p class="sub">Подготовка льда не запланирована</p>')+'</div>';
}
function lessonGroups(groups){
 const x=rinkDay(selected),rows=[];
 for(const [time,ls] of groups){
 const warning=stats(ls).count?conflicts(selected,time):'';
 rows.push({time,html:'<section class="card lessonGroup"><div class="timehead"><div><b>'+timeRange(time)+'</b><div class="sub">1 час'+(time.startsWith('23:')?' · до следующего дня':'')+'</div></div><small>'+stats(ls).count+' чел. · '+money(stats(ls).total)+' всего<br><span class="moneyReceived">'+money(stats(ls).coach)+' тренеру</span></small></div>'+(warning?'<p class="slotWarning">⚠ '+warning+'</p>':'')+(selected===today()&&stats(ls).count?'<button class="groupTimer" data-timerstart="'+time+'">◷ Начать занятие · 60 мин</button>':'')+ls.map(l=>person(l)).join('')+'<button class="groupAdd" data-addat="'+time+'">＋ Ученик на это время</button></section>'});
 }
 if(!x.closed)for(const b of x.breaks)rows.push({time:b.start,html:'<div class="iceBlock"><div><small>❄ ПОДГОТОВКА ЛЬДА</small><b>'+b.start+' — '+b.end+'</b></div><span>'+ (minutes(b.end)-minutes(b.start))+' мин</span></div>'});
 return rows.sort((a,b)=>a.time.localeCompare(b.time)).map(r=>r.html).join('')+(!groups.size?'<div class="card emptyState"><b>Нет занятий</b>Выберите удобное время и добавьте ученика.</div>':'');
}
function schedule(){const lessons=sorted(range(selected,selected)),s=stats(lessons);const groups=new Map();for(const l of lessons){if(!groups.has(l.time))groups.set(l.time,[]);groups.get(l.time).push(l)}let next=sorted(state.lessons.filter(l=>l.status==='planned'&&(l.date>today()||(l.date===today()&&l.time>=pad(new Date().getHours())+':'+pad(new Date().getMinutes())))))[0];
 return (startupError?'<p class="notice">'+escapeHtml(startupError)+'</p>':'')+metrics()+'<section class="section">'+calendar()+'</section>'+(next&&next.date!==selected?'<button class="wide row" data-date="'+next.date+'"><span class="hint">Ближайшее занятие</span><b>'+shortDate(next.date)+' · '+next.time+'</b></button>':'')+'<div class="sectionTitle"><div><h2 class="dateTitle">'+fullDate(selected)+'</h2><p class="sub">'+s.count+' зан. · всего '+money(s.total)+'<br><span class="moneyReceived">Тренеру '+money(s.coach)+'</span>'+(s.paid?' · оплачено клиентами '+money(s.paid):'')+'</p></div><button class="primary" data-add>＋ Занятие</button></div><button class="wide historyAdd" data-addpast>↶ Добавить прошлое занятие</button>'+rinkCard(selected)+lessonGroups(groups)}
function clients(){const q=clientQuery.trim().toLocaleLowerCase('ru'),all=[...state.clients].sort((a,b)=>a.name.localeCompare(b.name,'ru')).filter(c=>c.name.toLocaleLowerCase('ru').includes(q));
 return '<div class="sectionTitle"><h2>Ученики <span class="tag">'+state.clients.length+'</span></h2><button class="primary" data-addclient>＋ Ученик</button></div><input class="search" id="clientSearch" type="search" placeholder="Поиск по имени" value="'+escapeHtml(clientQuery)+'" aria-label="Поиск ученика"><div id="clientResults">'+clientRows(all)+'</div>'}
function clientRows(all){return all.length?'<div class="card" style="padding:0">'+all.map(c=>{const ls=sorted(state.lessons.filter(l=>l.clientId===c.id&&l.status!=='cancelled'&&l.date>=today()));return '<div class="client"><div><div class="name">'+escapeHtml(c.name)+'</div><p class="sub">'+(ls.length?'Следующее: '+shortDate(ls[0].date)+' · '+ls[0].time:'Нет будущих занятий')+'</p></div><button data-client="'+c.id+'">Изменить</button></div>'}).join('')+'</div>':'<div class="card emptyState">Ученики не найдены. Можно добавить ученика прямо при записи на занятие.</div>'}
function tickets(){return '<div class="sectionTitle"><h2>Талоны</h2><span class="tag">'+state.usedCodes.length+' кодов выдано</span></div><p class="sub">Введите код с бумажного талона или имя ученика, чтобы сверить запись.</p><input class="search" type="search" id="ticketSearch" placeholder="Код талона / имя" aria-label="Поиск талона" value="'+escapeHtml(ticketQuery)+'"><div class="seg"><button data-ticketfilter="all" class="'+(ticketFilter==='all'?'active':'')+'">Все</button><button data-ticketfilter="planned" class="'+(ticketFilter==='planned'?'active':'')+'">Будущие</button><button data-ticketfilter="paid" class="'+(ticketFilter==='paid'?'active':'')+'">Оплачено</button></div><div id="ticketResults">'+ticketRows()+'</div><p class="sub">Код уникален в этом приложении на данном устройстве. После переноса или удаления он не выдаётся повторно. Разные тренеры могут случайно получить одинаковый код.</p>'}
function ticketRows(){const q=ticketQuery.trim().toLocaleLowerCase('ru');const ls=sorted(state.lessons.filter(l=>(ticketFilter==='all'||(ticketFilter==='planned'?l.status==='planned'&&l.date>=today():l.status==='paid'))&&(!q||String(l.code).includes(q)||nameOf(l.clientId).toLocaleLowerCase('ru').includes(q))));return ls.length?'<div class="card" style="padding:0">'+ls.map(l=>person(l,true)).join('')+'</div>':(/^\d{3,4}$/.test(q)&&state.usedCodes.includes(Number(q))?'<div class="card emptyState">Этот код уже выдавался, но запись удалена или не входит в выбранный фильтр.</div>':'<div class="card emptyState">Талоны не найдены.</div>')}
function reportBounds(){if(reportMode==='day')return [selected,selected];if(reportMode==='week'){const w=weekStart(selected);return [w,plus(w,6)]}return [monthStart(selected),plus(monthShift(selected,1),-1)]}
function more(){const [a,b]=reportBounds(),ls=range(a,b),s=stats(ls);const by=new Map();for(const l of sorted(ls)){if(l.status==='cancelled')continue;if(!by.has(l.date))by.set(l.date,[]);by.get(l.date).push(l)}
 return '<div class="sectionTitle"><h2>Доход тренера</h2><span class="tag">500 ₽ / чел. / час</span></div><div class="card"><div class="calhead"><button class="arrow" data-reportshift="-1" aria-label="Предыдущий период">‹</button><h2>'+shortDate(a)+(a!==b?' — '+shortDate(b):'')+' '+asDate(b).getFullYear()+'</h2><button class="arrow" data-reportshift="1" aria-label="Следующий период">›</button></div><div class="seg">'+[['day','День'],['week','Неделя'],['month','Месяц']].map(([m,t])=>'<button data-reportmode="'+m+'" class="'+(m===reportMode?'active':'')+'">'+t+'</button>').join('')+'</div><div class="metrics"><div class="metric"><small>По плану</small><b>'+money(s.coach)+'</b><em>'+s.count+' зан.</em></div><div class="metric"><small>Оплачено</small><b class="moneyReceived">'+money(s.coachPaid)+'</b><em>Из оплат клиентов</em></div><div class="metric"><small>Осталось</small><b>'+money(s.coach-s.coachPaid)+'</b><em>По расписанию</em></div></div><div class="splitSummary"><div><small>Вся выручка</small><strong>'+money(s.total)+'</strong><span>Оплачено '+money(s.paid)+'</span></div><div><small>Доля организатора</small><strong>'+money(s.organizer)+'</strong><span>Из оплат '+money(s.organizerPaid)+'</span></div></div><p class="sub">Доли считаются по дате занятия: 500 ₽ тренеру и 500 ₽ организатору из 1 000 ₽. Отменённые записи не учитываются. «Из оплат» означает долю в оплаченных занятиях, а не факт передачи денег.</p>'+(by.size?'<table class="report"><thead><tr><th>Дата</th><th>Тренеру план</th><th>Из оплат</th></tr></thead><tbody>'+[...by].map(([d,l])=>{const t=stats(l);return '<tr><td>'+shortDate(d)+'</td><td>'+money(t.coach)+'</td><td>'+money(t.coachPaid)+'</td></tr>'}).join('')+'</tbody></table>':'<p class="emptyState">Нет занятий в этом периоде.</p>')+'</div><div class="sectionTitle"><h2>Настройки и данные</h2></div><div class="card settings"><h3>График катка</h3><p>Задайте обычные часы и подготовку льда. Праздничные даты можно менять отдельно в расписании.</p><button data-rinkweek="weekday">Пн–Пт · '+state.rink.weekly.weekday.open+'–'+state.rink.weekly.weekday.close+'</button><button data-rinkweek="saturday">Суббота · '+state.rink.weekly.saturday.open+'–'+state.rink.weekly.saturday.close+'</button><button data-rinkweek="sunday">Воскресенье · '+state.rink.weekly.sunday.open+'–'+state.rink.weekly.sunday.close+'</button><hr class="divider"><h3>Резервная копия</h3><p>Все данные хранятся на вашем устройстве. Сохраняйте копию перед удалением приложения или переносом на другой телефон. Копия содержит имена учеников и историю талонов, храните её приватно.</p><button data-backup>↓ Сохранить резервную копию</button><button data-import>↑ Восстановить из копии</button><hr class="divider"><h3>Напоминания</h3><p>Ближайшие занятия видны в расписании. Чтобы получить системное уведомление, откройте занятие и скачайте событие для календаря с напоминанием за 30 минут. Поддержка импорта зависит от приложения календаря.</p><hr class="divider"><h3>Таймер занятия</h3><p>Запускается вручную из расписания на сегодня, один таймер на группу. Отсчёт 60 минут продолжается по реальному времени даже при сворачивании; после возвращения покажет правильное время. Сигнал звучит в открытом приложении, фоновый звук на заблокированном экране не гарантируется. Таймер показывает справочный заработок тренера (500 ₽ в час на ученика), не изменяет оплату.</p><hr class="divider"><h3>Установка</h3><p>iPhone: Safari → Поделиться → На экран «Домой». Android: Chrome → меню → Установить приложение. После первой загрузки работает без интернета. Данные не отправляются на сервер.</p><p>СКТО | Занятия · версия 1.3.0</p></div>'}
function render(){const y=window.scrollY;$('#main').innerHTML=({schedule,clients,tickets,more}[tab])();$$('[data-tab]').forEach(b=>{b.classList.toggle('active',b.dataset.tab===tab);b.setAttribute('aria-current',b.dataset.tab===tab?'page':'false')});window.scrollTo(0,y);renderTimer()}
function go(t){tab=t;window.scrollTo(0,0);render()}
let mode='',editing='';
const dialog=$('#dialog'), form=$('#form'),fields=$('#fields');
function show(title,html,btn='Сохранить'){ $('#modalTitle').textContent=title;fields.innerHTML=html;$('#submitBtn').textContent=btn;$('#err').textContent='';dialog.showModal();}
function datalist(){return '<datalist id="names">'+[...state.clients].sort((a,b)=>a.name.localeCompare(b.name,'ru')).map(c=>'<option value="'+escapeHtml(c.name)+'"></option>').join('')+'</datalist>'}
function childRow(value=''){return '<div class="childrow"><div class="childInputs"><input class="childname" maxlength="100" list="names" placeholder="Имя и фамилия" value="'+escapeHtml(value)+'" required aria-label="Имя ученика">'+(mode==='past'?'<input class="oldcode" inputmode="numeric" pattern="[1-9][0-9]{2,3}" maxlength="4" placeholder="Код старого талона (если есть)" aria-label="Код старого талона">':'')+'</div><button type="button" data-removechild aria-label="Убрать ученика">×</button></div>'}
function timeChoices(d,t){
 if(!validDate(d))return '';
 const x=rinkDay(d),available=slots(d);
 return '<p class="hint">Каток: '+(x.closed?'закрыт':x.open+' — '+x.close)+'</p><div class="slotGrid">'+available.map(v=>'<button type="button" class="slotBtn '+(v===t?'chosen':'')+'" data-quicktime="'+v+'" aria-pressed="'+(v===t)+'">'+v+'</button>').join('')+'</div>'+(!available.length?'<p class="hint">Нет подходящих часовых интервалов.</p>':'')+(x.closed||!x.breaks.length?'':'<p class="iceSummary">❄ '+x.breaks.map(b=>b.start+'–'+b.end).join(' · ')+'</p>');
}
function refreshTimes(){
 const date=$('#fdate')?.value,t=parseTime($('#ftime')?.value);
 if(!date||!$('#quickTimes'))return;
 $('#quickTimes').innerHTML=timeChoices(date,t);
 const w=t?conflicts(date,t):'';
 $('#timeInfo').textContent=t?'Занятие: '+timeRange(t)+(w?' · ⚠ '+w:''):'Введите время, например 1830.';
 $('#timeInfo').classList.toggle('slotWarning',!!w);
}
function timeField(d,t){
 return '<label class="field"><span>Дата</span><input id="fdate" type="date" min="1900-01-01" max="'+(mode==='past'?today():'9999-12-31')+'" required value="'+d+'"></label><label class="field"><span>Начало занятия · выберите время</span></label><div id="quickTimes">'+timeChoices(d,t)+'</div><label class="field manualTime"><span>Или введите своё время (например 1830)</span><input type="text" inputmode="numeric" id="ftime" maxlength="5" autocomplete="off" placeholder="18:30" required value="'+t+'"></label><p class="hint" id="timeInfo">Занятие: '+timeRange(t)+'</p>';
}
function defaultTime(){let now=new Date();now.setMinutes(0,0,0);now.setHours(now.getHours()+1);return selected===today()&&now.getDate()===new Date().getDate()?pad(now.getHours())+':00':'18:00'}
function booking(id,past=false,preset=''){
 mode=id?'edit':past?'past':'add';editing=id??'';const l=id?state.lessons.find(x=>x.id===id):null;if(id&&!l)return;
 const d=l?.date??(past?(selected<today()?selected:plus(today(),-1)):selected);const options=slots(d),preferred=defaultTime(),t=l?.time??(validTime(preset)?preset:options.find(x=>x>=preferred)??options[0]??preferred);
 const statusControl='<label class="field"><span>Статус</span><select id="fstatus">'+Object.entries(statuses).map(([v,t])=>'<option value="'+v+'" '+((l?.status??'paid')===v?'selected':'')+'>'+t+'</option>').join('')+'</select></label>';
 show(l?'Изменить занятие':past?'Прошлое занятие':'Новое занятие',
 (past?'<p class="notice">Внесите занятие, которое уже было. Оно попадёт в доход указанного дня, недели и месяца, даже до установки приложения.</p>':'')+
 timeField(d,t)+'<p class="hint">1 час · цена 1 000 ₽ за ученика · тренеру 500 ₽</p><label class="field"><span>'+(l?'Ученик':'Ученики на это время')+'</span></label><div id="childRows">'+childRow(l?nameOf(l.clientId):'')+'</div>'+datalist()+(l?'':'<button class="wide" type="button" data-addchild>＋ Ещё ученик</button>')+
 '<label class="field"><span>Заметка (необязательно)</span><textarea id="fnote" rows="2" maxlength="500" placeholder="Например, первое занятие">'+escapeHtml(l?.note??'')+'</textarea></label>'+
 (l?statusControl+'<div class="notice">Код талона: <b>'+l.code+'</b>. При переносе код сохраняется.</div><div class="actions" style="margin-top:12px"><button type="button" data-calendar="'+l.id+'">＋ В календарь</button><button type="button" data-delete="'+l.id+'" class="danger">Удалить запись</button></div>':past?statusControl+'<p class="hint">Укажите старый код с бумажного талона, если он ещё не использовался в приложении. Если оставить поле пустым, будет выдан новый.</p>':'<p class="hint">Каждому ученику будет выдан отдельный случайный код.</p><label class="field"><span>Повторить каждую неделю</span><select id="repeat"><option value="1">Только это занятие</option><option value="2">2 недели</option><option value="4">4 недели</option><option value="8">8 недель</option></select></label>'),'Сохранить');refreshTimes()
}
let rinkEditKind='';
function iceRow(b={start:'18:30',end:'19:00'}){return '<div class="iceRow"><input type="text" inputmode="numeric" maxlength="5" class="iceStart" aria-label="Начало подготовки льда" value="'+b.start+'" required><span>—</span><input type="text" inputmode="numeric" maxlength="5" class="iceEnd" aria-label="Конец подготовки льда" value="'+b.end+'" required><button type="button" data-removeice aria-label="Удалить перерыв">×</button></div>'}
function rinkModal(kind=''){
 mode='rink';rinkEditKind=kind;
 const x=kind?state.rink.weekly[kind]:rinkDay(selected);
 const label=kind?({weekday:'Понедельник — пятница',saturday:'Суббота',sunday:'Воскресенье'}[kind]):fullDate(selected);
 show('График катка','<p class="notice">'+label+'</p><label class="checkRow"><input type="checkbox" id="rinkClosed" '+(x.closed?'checked':'')+'> Каток закрыт весь день</label><div class="two"><label class="field"><span>Открытие</span><input id="rinkOpen" type="text" inputmode="numeric" maxlength="5" value="'+x.open+'" required></label><label class="field"><span>Закрытие</span><input id="rinkClose" type="text" inputmode="numeric" maxlength="5" value="'+x.close+'" required></label></div><p class="hint">Вводите время цифрами, например 1830 = 18:30.</p><h3>❄ Подготовка льда</h3><div id="iceRows">'+x.breaks.map(iceRow).join('')+'</div><button type="button" class="wide" data-addice>＋ Добавить перерыв</button><button type="button" class="wide historyAdd" data-icepreset>Стандартные перерывы (в пределах работы)</button>'+(!kind?'<button type="button" class="wide historyAdd" data-rinkreset>Вернуть обычный / праздничный график</button>':'')+'<p class="hint">Перерывы видны между занятиями. Они не создают талонов и не влияют на доход. Уже записанные занятия не удаляются.</p>');
}
function clientModal(id=''){mode='client';editing=id;const c=findClient(id);show(c?'Изменить ученика':'Новый ученик','<label class="field"><span>Имя и фамилия</span><input id="clientName" required maxlength="100" value="'+escapeHtml(c?.name??'')+'" placeholder="Имя ученика"></label>'+(c?'<p class="hint">Имя изменится во всех записях этого ученика.</p>'+(!state.lessons.some(l=>l.clientId===id)?'<button type="button" class="danger wide" data-deleteclient="'+id+'">Удалить ученика</button>':''):''))}
function checkSlot(next,c,d,t,id){if(next.lessons.some(l=>l.id!==id&&l.clientId===c&&l.date===d&&l.time===t&&l.status!=='cancelled'))throw Error('У ученика уже есть занятие в это время: '+fullDate(d)+', '+t+'.')}
form.addEventListener('submit',e=>{e.preventDefault();try{const next=draft();if(mode==='rink'){
 const closed=$('#rinkClosed').checked;const open=parseTime($('#rinkOpen').value),close=parseTime($('#rinkClose').value);
 const breaks=$$('.iceRow').map(row=>({start:parseTime(row.querySelector('.iceStart').value),end:parseTime(row.querySelector('.iceEnd').value)}));
 const x=validateDay({open,close,closed,breaks});
 if(rinkEditKind)next.rink.weekly[rinkEditKind]=x;else next.rink.dates[selected]=x;
 commit(next);dialog.close();render();toast('График сохранён');return;
 }if(mode==='client'){const name=cleanName($('#clientName').value);if(!name)throw Error('Укажите имя.');if(next.clients.some(c=>c.id!==editing&&c.name.toLocaleLowerCase('ru')===name.toLocaleLowerCase('ru')))throw Error('Такой ученик уже есть.');if(editing)next.clients.find(c=>c.id===editing).name=name;else next.clients.push({id:uid(),name});commit(next);dialog.close();render();toast('Ученик сохранён');return;}
 const date=$('#fdate').value,time=parseTime($('#ftime').value),note=$('#fnote').value.trim(),names=$$('.childname').map(i=>cleanName(i.value));
 if(!validDate(date)||!validTime(time))throw Error('Укажите корректные дату и время.');if(mode==='past'&&date>today())throw Error('Прошлое занятие не может быть позже сегодняшнего дня.');if(!names.length||names.some(n=>!n))throw Error('Укажите имена всех учеников.');if(new Set(names.map(n=>n.toLocaleLowerCase('ru'))).size!==names.length)throw Error('Один ученик добавлен дважды.');
 if(mode!=='past'&&(mode!=='edit'||$('#fstatus').value!=='cancelled')){
 const repeat=mode==='edit'?1:Number($('#repeat').value),warnings=[];
 for(let n=0;n<repeat;n++){const d=plus(date,n*7),w=conflicts(d,time);if(w&&d>=today())warnings.push(shortDate(d)+': '+w)}
 if(warnings.length&&!confirm('Занятие пересекается с графиком катка:\n'+warnings.join('\n')+'\n\nСохранить несмотря на это?'))return;
 }
 if(mode==='edit'){const l=next.lessons.find(x=>x.id===editing),c=clientIn(next,names[0]),status=$('#fstatus').value;if(status!=='cancelled')checkSlot(next,c.id,date,time,l.id);Object.assign(l,{clientId:c.id,date,time,note,status})}else{const historical=mode==='past',repeat=historical?1:Number($('#repeat').value),status=historical?$('#fstatus').value:'planned',oldcodes=historical?$$('.oldcode').map(i=>i.value):[],reserved=oldcodes.map(v=>String(v).trim()?assignCode(next,v):null);for(let n=0;n<repeat;n++){const d=plus(date,n*7);for(let i=0;i<names.length;i++){const c=clientIn(next,names[i]);if(status!=='cancelled')checkSlot(next,c.id,d,time);next.lessons.push({id:uid(),clientId:c.id,date:d,time,note,code:reserved[i]??newCode(next),status})}}}
 commit(next);selected=date;dialog.close();go('schedule');toast(mode==='edit'?'Занятие сохранено':'Занятия добавлены, коды выданы');
 }catch(e){$('#err').textContent=e.message}});
$('#close').addEventListener('click',()=>dialog.close());
function statusChange(id,status){try{const next=draft(),l=next.lessons.find(x=>x.id===id);if(!l)return;if(status!=='cancelled')checkSlot(next,l.clientId,l.date,l.time,l.id);l.status=status;commit(next);render();toast(status==='paid'?'Оплата отмечена':'Статус изменён')}catch(e){toast(e.message)}}
function download(name,content,type){const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)}
function ics(l){let dt=new Date(l.date+'T'+l.time+':00'),end=new Date(+dt+3600000);const fmt=x=>x.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z/,'Z');const esc=x=>String(x).replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;');download('SKTO-'+l.date+'-'+l.code+'.ics',['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//SKTO//Lessons//RU','CALSCALE:GREGORIAN','BEGIN:VEVENT','UID:'+l.id+'@skto-lessons.local','DTSTAMP:'+fmt(new Date()),'DTSTART:'+fmt(dt),'DTEND:'+fmt(end),'SUMMARY:'+esc('СКТО: '+nameOf(l.clientId)),'DESCRIPTION:'+esc('Код талона: '+l.code+'; 1000 ₽'+(l.note?' / '+l.note:'')),'BEGIN:VALARM','TRIGGER:-PT30M','ACTION:DISPLAY','DESCRIPTION:Занятие СКТО','END:VALARM','END:VEVENT','END:VCALENDAR',''].join('\r\n'),'text/calendar;charset=utf-8');toast('Событие календаря сохранено')}
document.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset;
 try{
 if(d.tab!==undefined)go(d.tab);
 else if(b.id==='today'){selected=today();go('schedule')}
 else if(d.date){selected=d.date;go('schedule')}
 else if(d.shift){selected=calMode==='week'?plus(selected,7*Number(d.shift)):monthShift(selected,Number(d.shift));render()}
 else if(d.cal){calMode=d.cal;render()}
 else if(d.report){reportMode=d.report;go('more')}
 else if(d.reportmode){reportMode=d.reportmode;render()}
 else if(d.reportshift){const n=Number(d.reportshift);selected=reportMode==='month'?monthShift(selected,n):plus(selected,n*(reportMode==='week'?7:1));render()}
 else if(d.rinkday!==undefined)rinkModal();
 else if(d.rinkweek)rinkModal(d.rinkweek);
 else if(d.quicktime!==undefined){$('#ftime').value=d.quicktime;refreshTimes();}
 else if(d.addice!==undefined)$('#iceRows').insertAdjacentHTML('beforeend',iceRow());
 else if(d.removeice!==undefined)b.closest('.iceRow').remove();
 else if(d.icepreset!==undefined){const open=parseTime($('#rinkOpen').value),close=parseTime($('#rinkClose').value);if(!open||!close||open>=close)throw Error('Сначала укажите часы работы.');$('#iceRows').innerHTML=ICE.filter(x=>x.start>=open&&x.end<=close).map(iceRow).join('');}
 else if(d.rinkreset!==undefined){const next=draft();delete next.rink.dates[selected];commit(next);dialog.close();render();toast('Исходный график восстановлен');}
 else if(d.addat!==undefined)booking(undefined,false,d.addat);
 else if(d.add!==undefined)booking();
 else if(d.addpast!==undefined)booking(undefined,true);
 else if(d.timerstart!==undefined)startTimer(selected,d.timerstart);
 else if(d.timerstop!==undefined)stopTimer();
 else if(d.timerdismiss!==undefined)clearTimer();
 else if(d.timermute!==undefined)toggleTimerSound();
 else if(d.addclient!==undefined)clientModal();
 else if(d.client)clientModal(d.client);
 else if(d.edit)booking(d.edit);
 else if(d.addchild!==undefined){$('#childRows').insertAdjacentHTML('beforeend',childRow());$$('.childname').at(-1).focus()}
 else if(d.removechild!==undefined){if($$('.childname').length>1)b.closest('.childrow').remove();else b.closest('.childrow').querySelectorAll('input').forEach(i=>i.value='')}
 else if(d.paid)statusChange(d.paid,'paid');
 else if(d.unpay||d.restore)statusChange(d.unpay??d.restore,'planned');
 else if(d.copy){if(navigator.clipboard?.writeText){try{await navigator.clipboard.writeText(d.copy);toast('Код '+d.copy+' скопирован')}catch{toast('Код талона: '+d.copy)}}else toast('Код талона: '+d.copy)}
 else if(d.ticketfilter){ticketFilter=d.ticketfilter;render()}
 else if(d.delete){const l=state.lessons.find(x=>x.id===d.delete);if(confirm('Удалить занятие? Код '+l.code+' останется в архиве и не будет выдан снова.')){const next=draft();next.lessons=next.lessons.filter(x=>x.id!==l.id);commit(next);dialog.close();render();toast('Запись удалена')}}
 else if(d.deleteclient){if(confirm('Удалить ученика?')){const next=draft();if(next.lessons.some(l=>l.clientId===d.deleteclient))throw Error('У ученика есть занятия.');next.clients=next.clients.filter(c=>c.id!==d.deleteclient);commit(next);dialog.close();render();toast('Ученик удалён')}}
 else if(d.calendar){const l=state.lessons.find(x=>x.id===d.calendar);if(l)ics(l)}
 else if(d.backup!==undefined){download('SKTO-Lessons-backup-'+today()+'.json',startupError?(localStorage.getItem(KEY)??JSON.stringify(state)):JSON.stringify(state,null,2),'application/json');toast('Резервная копия сохранена')}
 else if(d.import!==undefined)$('#importFile').click();
 }catch(e){toast(e.message)}
});
document.addEventListener('focusin',e=>{if(e.target.id==='ftime'||e.target.id==='rinkOpen'||e.target.id==='rinkClose'||e.target.classList?.contains('iceStart')||e.target.classList?.contains('iceEnd'))e.target.select?.()});
document.addEventListener('focusout',e=>{if(e.target.id==='ftime'||e.target.id==='rinkOpen'||e.target.id==='rinkClose'||e.target.classList?.contains('iceStart')||e.target.classList?.contains('iceEnd')){const t=parseTime(e.target.value);if(t)e.target.value=t;}});
document.addEventListener('change',e=>{if(e.target.id==='fdate'&&$('#quickTimes'))refreshTimes()});
document.addEventListener('input',e=>{if(e.target.id==='ftime'){refreshTimes()}if(e.target.id==='clientSearch'){clientQuery=e.target.value;const q=clientQuery.trim().toLocaleLowerCase('ru');$('#clientResults').innerHTML=clientRows([...state.clients].sort((a,b)=>a.name.localeCompare(b.name,'ru')).filter(c=>c.name.toLocaleLowerCase('ru').includes(q)))}if(e.target.id==='ticketSearch'){ticketQuery=e.target.value;$('#ticketResults').innerHTML=ticketRows()}});
$('#importFile').addEventListener('change',async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;try{const next=validate(JSON.parse(await file.text()));if(!confirm('Восстановить '+next.clients.length+' учеников и '+next.lessons.length+' занятий? Текущие записи будут заменены. Сначала сохраните резервную копию, если нужно.'))return;next.usedCodes=[...new Set([...state.usedCodes,...next.usedCodes])];const previous=startupError;startupError='';try{commit(next)}catch(e){startupError=previous;throw e}clearTimer();render();toast('Резервная копия восстановлена')}catch(e){toast('Ошибка: '+e.message)}});
window.addEventListener('storage',e=>{if(e.key===TIMER_KEY){timer=readTimer();renderTimer();return}if(e.key===KEY){try{state=e.newValue?validate(JSON.parse(e.newValue)):blank();render()}catch{toast('Не удалось прочитать обновление данных')}}});
// Таймер независим от учёта: только фактическое время и визуальная сумма.
function readTimer(){try{const t=JSON.parse(localStorage.getItem(TIMER_KEY)||'null');if(t&&Number.isFinite(t.started)&&Number.isInteger(t.count)&&t.count>0&&validDate(t.date)&&validTime(t.time)&&['running','stopped','finished'].includes(t.status)&&typeof t.muted==='boolean'&&(t.status==='running'||Number.isInteger(t.elapsed)&&t.elapsed>=0&&t.elapsed<=LESSON_SECONDS))return t}catch{}return null}
let timer=readTimer(),timerAudio=null;
const timerMoney=n=>new Intl.NumberFormat('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2}).format(n)+' ₽';
function elapsedSeconds(t,now=Date.now()){return Math.max(0,Math.min(LESSON_SECONDS,t.status==='running'?Math.floor((now-t.started)/1000):t.elapsed))}
function timerView(t,now=Date.now()){const elapsed=elapsedSeconds(t,now),remaining=LESSON_SECONDS-elapsed;return {elapsed,remaining,per:elapsed*PRICE/LESSON_SECONDS,total:elapsed*PRICE*t.count/LESSON_SECONDS,coachPer:elapsed*COACH_PRICE/LESSON_SECONDS,coachTotal:elapsed*COACH_PRICE*t.count/LESSON_SECONDS,organizerTotal:elapsed*ORGANIZER_PRICE*t.count/LESSON_SECONDS,percent:elapsed/LESSON_SECONDS*100}}
function clockText(sec){return pad(Math.floor(sec/60))+':'+pad(sec%60)}
function saveTimer(next){try{if(next)localStorage.setItem(TIMER_KEY,JSON.stringify(next));else localStorage.removeItem(TIMER_KEY)}catch{toast('Таймер работает, но не удалось сохранить его для следующего запуска.')}timer=next}
function unlockTimerSound(){try{const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return;if(!timerAudio)timerAudio=new Audio();if(timerAudio.state==='suspended')timerAudio.resume().catch(()=>{})}catch{}}
function timerBeep(){if(!timerAudio||timerAudio.state!=='running')return;try{for(let i=0;i<3;i++){const o=timerAudio.createOscillator(),g=timerAudio.createGain(),t=timerAudio.currentTime+i*.24;o.type='sine';o.frequency.value=880;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.11,t+.018);g.gain.exponentialRampToValueAtTime(.001,t+.16);o.connect(g);g.connect(timerAudio.destination);o.start(t);o.stop(t+.18)}}catch{}}
function startTimer(date,time){if(date!==today()){toast('Таймер можно запустить для занятия на сегодня.');return}if(timer?.status==='running'&&elapsedSeconds(timer)<LESSON_SECONDS){toast('Уже идёт занятие. Сначала остановите его таймер.');return}const count=stats(state.lessons.filter(l=>l.date===date&&l.time===time)).count;if(!count){toast('Нет учеников на это время.');return}unlockTimerSound();saveTimer({started:Date.now(),date,time,count,status:'running',muted:false});renderTimer();window.scrollTo(0,0);toast('Таймер запущен на 60 минут')}
function stopTimer(){if(!timer||timer.status!=='running')return;const elapsed=elapsedSeconds(timer);saveTimer({...timer,status:elapsed===LESSON_SECONDS?'finished':'stopped',elapsed});renderTimer();toast('Таймер остановлен. Учёт оплаты не изменён.')}
function clearTimer(){if(!timer)return;saveTimer(null);renderTimer()}
function toggleTimerSound(){if(!timer||timer.status!=='running')return;unlockTimerSound();saveTimer({...timer,muted:!timer.muted});renderTimer()}
function renderTimer(){const host=$('#timerHost');if(!host)return;host.hidden=!timer;if(!timer){host.innerHTML='';return}const t=timer;if(t.status==='running'&&elapsedSeconds(t)===LESSON_SECONDS){saveTimer({...t,status:'finished',elapsed:LESSON_SECONDS});if(!t.muted)timerBeep()}
 const finished=timer.status==='finished',stopped=timer.status==='stopped',running=timer.status==='running';
 host.innerHTML='<div class="timerCard '+(finished?'timerDone':'')+'"><div class="row"><span class="timerLabel"><span class="liveDot"></span> '+(finished?'Время вышло':stopped?'Таймер остановлен':'Занятие идёт')+'</span><span class="tag">'+timer.count+' чел. · '+shortDate(timer.date)+' · '+timer.time+'</span></div><div class="timerMain"><div><small>Осталось</small><strong id="timerClock">60:00</strong></div><div class="timerEarn"><small>Ваш заработок</small><strong id="timerTotal">0,00 ₽</strong><small>С ученика: <span id="timerPer">0,00 ₽</span></small><small>Всего: <span id="timerGross">0,00 ₽</span></small></div></div><div class="timerTrack"><div id="timerProgress"></div></div><div class="row timerCaption"><span id="timerPassed">Прошло 00:00</span><span>Из '+money(timer.count*COACH_PRICE)+'</span></div><div class="timerButtons">'+(running?'<button data-timermute aria-label="'+(timer.muted?'Включить сигнал':'Выключить сигнал')+'">'+(timer.muted?'🔕 Без звука':'🔔 Сигнал')+'</button><button class="danger" data-timerstop>■ Остановить</button>':'<button class="primary wide" data-timerdismiss>Закрыть таймер</button>')+'</div><p class="hint">Тренеру 500 ₽, организатору 500 ₽ за ученика в час. Таймер не меняет стоимость и отметки оплаты.</p></div>';tickTimer();
}
function tickTimer(){if(!timer)return;if(timer.status==='running'&&elapsedSeconds(timer)===LESSON_SECONDS){const old=timer;saveTimer({...old,status:'finished',elapsed:LESSON_SECONDS});if(!old.muted)timerBeep();renderTimer();return}const v=timerView(timer),clock=$('#timerClock');if(!clock)return;clock.textContent=clockText(v.remaining);$('#timerTotal').textContent=timerMoney(v.coachTotal);$('#timerPer').textContent=timerMoney(v.coachPer);$('#timerGross').textContent=timerMoney(v.total);$('#timerPassed').textContent='Прошло '+clockText(v.elapsed);$('#timerProgress').style.width=v.percent+'%';}
if(typeof setInterval==='function')setInterval(tickTimer,250);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(timer?.status==='running')unlockTimerSound();tickTimer()}});
render();
if('serviceWorker' in navigator&&location.protocol!=='file:')window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
