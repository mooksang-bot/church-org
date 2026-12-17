'use strict';
const $ = selector => document.querySelector(selector);
const db = createSharedDb('youth');
const checkRef = db.collection('meta').doc('check');
const collections = ['members','attendance','offering','visits','prayers','events','service','notices'];
const tabs = ['명단','출석','헌금','심방','기도제목','행사','새가족','조·봉사','공지'];
const groups = ['아론','훌'];
const kinds = ['십일조','감사','주정','선교','건축','기타'];
const duties = ['찬양','방송','안내','식당','기도','헌금위원'];
const marks = {P:'출석',L:'지각',A:'결석'};
const params = new URLSearchParams(location.search);
const pad = n => String(n).padStart(2,'0');
const iso = d => [d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-');
const day = date => new Date(date+'T12:00:00');
function shift(date,n) {
  const d = day(date);
  d.setDate(d.getDate()+n);
  return iso(d);
}
const today = iso(new Date());
const sunday = shift(today,-day(today).getDay());
const month = today.slice(0,7);
let tab = tabs.includes(params.get('tab')) ? params.get('tab') : '명단';
let group = groups.includes(params.get('group')) ? params.get('group') : '전체';
let search = '', date = sunday, dutyDate = sunday, offerMonth = month;
let key, check, data, people, birthdays, absent, newcomers;
const editor = $('#editor'), dialog = $('dialog');
const esc = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;');
const message = text => $('#status').textContent = text;
const rows = name => Object.entries(data[name]).map(([id,value])=>({...value,id}));
const byDate = (a,b) => (a.date+(a.time||'')).localeCompare(b.date+(b.time||''));
const nameOf = id => data.members[id]?.name || '삭제된 청년';
const money = amount => amount.toLocaleString('ko-KR')+'원';
const present = mark => mark==='P'||mark==='L';
const names = list => list.map(m=>m.name).join(', ') || '없음';
const empty = '<p class="muted">등록된 내용이 없습니다.</p>';
const note = text => text ? `<p class="note">${esc(text)}</p>` : '';
const face = m => m.photo ? `<img class="face" src="${esc(m.photo)}" alt="">` :
  `<span class="face">${esc(m.name?.[0] || '사진')}</span>`;
const btn = (action,label,id='',style='') =>
  `<button type="button" class="${style}" data-action="${action}" data-id="${esc(id)}">${label}</button>`;
const edit = (name,id,label='수정') => btn(name,label,id);
const title = (label,action,add) => `<div class="row"><h2>${label}</h2>${btn(action,add,'','primary')}</div>`;

async function readCheck() {
  const snap = await checkRef.get();
  if (snap.metadata.fromCache) throw Error();
  return snap.data();
}
async function start() {
  $('#gate').hidden = true;
  try {
    check = await readCheck();
    $('#prompt').textContent = check ? '청년부 비밀번호 입력' : '청년부 비밀번호 만들기';
    $('#again').hidden = !!check;
    $('#repeat').required = !check;
    $('#password').autocomplete = check ? 'current-password' : 'new-password';
    $('#enter').textContent = check ? '입장' : '만들고 입장';
    $('#credentials').hidden = false;
    const saved = youthCrypto.remembered();
    if (saved && check) {
      $('#remember').checked = true;
      await login(saved);
    }
    if (!key) $('#gate').hidden = false;
  } catch {
    $('#gate').hidden = false;
    $('#problem').textContent = '공유 저장소 연결을 확인해 주세요.';
    $('#retry').hidden = false;
  }
}
async function login(password) {
  $('#enter').disabled = true;
  $('#problem').textContent = '확인 중…';
  try {
    if (!check) {
      if (!password.trim() || password !== $('#repeat').value) {
        $('#problem').textContent = '비밀번호를 두 칸에 똑같이 입력해 주세요.';
        return;
      }
      const setup = await youthCrypto.create(password);
      if (!await readCheck()) await checkRef.set(setup.check);
      check = await readCheck();
      $('#prompt').textContent = '청년부 비밀번호 입력';
      $('#again').hidden = true;
      $('#repeat').required = false;
    }
    try { key = await youthCrypto.unlock(password,check); }
    catch {
      $('#problem').textContent = '비밀번호가 맞지 않습니다';
      return;
    }
    $('#problem').textContent = '기록을 불러오는 중…';
    await load();
    if (!youthCrypto.remember($('#remember').checked ? password : null)) message('기기 저장 설정을 변경하지 못했습니다.');
    $('#gate').reset();
    $('#gate').hidden = true;
    $('main').hidden = false;
    render();
    centerTab();
  } catch {
    $('#gate').hidden = false;
    $('#problem').textContent = '기록을 불러오지 못했습니다. 연결과 저장 자료를 확인해 주세요.';
    $('#retry').hidden = false;
  } finally { $('#enter').disabled = false; }
}
$('#gate').onsubmit = e => { e.preventDefault(); login($('#password').value); };
$('#retry').onclick = () => location.reload();
$('#lock').onclick = () => {
  if (youthCrypto.remember(null) || !youthCrypto.remembered()) location.reload();
  else message('저장된 비밀번호를 지울 수 없습니다. 브라우저의 사이트 데이터를 지워 주세요.');
};
document.addEventListener('keydown',e=>{
  if (e.key==='Escape' && !dialog.open && !e.target.matches('input,textarea,select,[contenteditable]')) location.href='index.html';
});

async function load() {
  const entries = await Promise.all(collections.map(async name=>{
    const snap = await db.collection(name).get();
    if (snap.metadata.fromCache) throw Error();
    const records = await Promise.all(snap.docs.map(async doc=>[doc.id,await youthCrypto.decrypt(key,doc.data())]));
    return [name,Object.fromEntries(records)];
  }));
  data = Object.fromEntries(entries);
}
async function save(name,id,value) {
  const ref = db.collection(name).doc(id);
  if (value===null) {
    await ref.delete();
    delete data[name][id];
  } else {
    await ref.set(await youthCrypto.encrypt(key,value));
    data[name][id] = value;
  }
  render();
}
async function busy(work) {
  if ($('main').inert) return;
  $('main').inert = true;
  message('처리 중…');
  try { await work(); message(''); }
  catch { message('처리하지 못했습니다. 연결을 확인하고 새로고침해 주세요.'); }
  finally { $('main').inert = false; }
}
$('#refresh').onclick = ()=>busy(async()=>{ await load(); render(); });

// 기록하지 않은 칸은 출석률과 연속 결석 집계에서 제외한다.
function rate(list,days) {
  let count=0, total=0;
  for (const d of days) for (const m of list) {
    const mark = data.attendance[d]?.[m.id];
    if (mark) total++;
    if (present(mark)) count++;
  }
  return total ? Math.round(100*count/total)+'%' : '미기록';
}
function render() {
  people = rows('members').sort((a,b)=>a.name.localeCompare(b.name,'ko'));
  birthdays = people.filter(m=>m.birth?.slice(5,7)===month.slice(5)).sort((a,b)=>a.birth.slice(8)-b.birth.slice(8));
  newcomers = people.filter(m=>m.isNew);
  const last = Object.keys(data.attendance[sunday] || {}).length ? sunday : shift(sunday,-7);
  absent = people.filter(m=>[0,7,14].every(n=>data.attendance[shift(last,-n)]?.[m.id]==='A'));
  const stats = [
    ['전체 '+people.length+'명',groups.map(g=>g+' '+people.filter(m=>m.group===g).length).join(' · ')],
    ['이번 주 출석률',rate(people,[sunday])], ['새가족',newcomers.length+'명'],
    ['장기 결석 · 3주 이상',names(absent)], ['이번 달 생일자',birthdayText()]
  ];
  $('#summary').innerHTML = stats.map(([label,value])=>`<div><b>${label}</b><strong>${esc(value)}</strong></div>`).join('');
  $('nav').innerHTML = tabs.map(t=>`<button aria-pressed="${t===tab}">${t}</button>`).join('');
  $('#view').innerHTML = [members,attendance,offering,visits,prayers,events,family,service,notices][tabs.indexOf(tab)]();
  if (tab==='명단') $('#search').oninput = e=>{ search=e.target.value; $('#list').innerHTML=cards(); };
}
function birthdayText() {
  return birthdays.map(m=>Number(m.birth.slice(8))+'일 '+m.name).join(', ') || '없음';
}
function centerTab() {
  const active = $('nav [aria-pressed=true]');
  $('nav').scrollLeft += active.getBoundingClientRect().left - (innerWidth-active.offsetWidth)/2;
}
$('nav').onclick = e=>{
  if (!e.target.matches('button')) return;
  tab=e.target.textContent;
  message('');
  render();
  centerTab();
};
function members() {
  return title('명단','members','청년 추가')+
    `<label><input id="search" type="search" aria-label="이름 검색" placeholder="이름 검색" value="${esc(search)}"></label>
    <div class="actions">${['전체',...groups].map(g=>`<button data-action="filter" data-id="${g}" aria-pressed="${group===g}">${g}</button>`).join('')}</div>
    <div id="list" class="cards">${cards()}</div>`;
}
function cards() {
  const card = m=>edit('members',m.id,`${face(m)}<span><strong>${esc(m.name)}</strong><br><b>${esc([m.group,m.role,m.team,m.teamLeader?'조장':''].filter(Boolean).join(' · '))}</b></span>`);
  const found = people.filter(m=>(group==='전체'||m.group===group)&&m.name.includes(search.trim()));
  if (!found.length) return empty;
  if (group!=='전체') return found.map(card).join('');
  // 전체: 왼쪽 아론, 오른쪽 훌
  return groups.map(g=>{const list=found.filter(m=>m.group===g);
    return `<div class="group-col"><h3>${g} 청년부 · ${list.length}명</h3>${list.map(card).join('')||empty}</div>`}).join('');
}
function table(headers,lines) {
  return `<table><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${lines.map(line=>
    '<tr>'+line.map(v=>`<td>${esc(v)}</td>`).join('')+'</tr>').join('')}</tbody></table>`;
}
function picker(label,id,value,type='date') {
  return `<label>${label}<input id="${id}" type="${type}" value="${value}"></label>`;
}
function attendance() {
  const days = [];
  for (let d=date.slice(0,7)+'-01';d.slice(0,7)===date.slice(0,7);d=shift(d,1)) {
    if (!day(d).getDay()) days.push(d);
  }
  const rates = [...groups,'합계'].map(g=>g+' '+rate(people.filter(m=>g==='합계'||m.group===g),days));
  return picker('출석 날짜','date',date)+people.map(m=>
    `<article>${esc(m.name)} · ${esc(m.group)}<div class="actions">${Object.entries(marks).map(([mark,label])=>
      `<button data-action="mark" data-mark="${mark}" data-id="${esc(m.id)}" aria-pressed="${data.attendance[date]?.[m.id]===mark}">${label}</button>`).join('')}</div></article>`
  ).join('')+`<h3>${date.slice(0,7)} 주일 출석률</h3><p>${rates.join(' · ')}</p><p class="muted">지각 포함 · 미기록 제외</p>`+
    table(['이름',...days.map(d=>d.slice(8)+'일')],people.map(m=>[m.name,...days.map(d=>marks[data.attendance[d]?.[m.id]]||'–')]));
}
function offering() {
  const all = rows('offering').sort((a,b)=>byDate(b,a));
  const selected = all.filter(r=>r.date.startsWith(offerMonth));
  const current = all.filter(r=>r.date.startsWith(month));
  const sum = list => money(list.reduce((total,r)=>total+r.amount,0));
  const ids = new Set([...people.map(m=>m.id),...selected.map(r=>r.memberId)]);
  return title('헌금','offering','기록 추가')+'<h3>이번 달 종류별 합계</h3>'+
    table(['종류','금액'],[...kinds.map(k=>[k,sum(current.filter(r=>r.kind===k))]),['합계',sum(current)]])+
    picker('사람별 월 합계','offerMonth',offerMonth,'month')+
    table(['이름','금액'],[...Array.from(ids,id=>[nameOf(id),sum(selected.filter(r=>r.memberId===id))]),['합계',sum(selected)]])+
    '<h3>헌금 기록</h3>'+(selected.map(r=>`<article>${esc(r.date)} · ${esc(nameOf(r.memberId))}
    <div class="row"><b>${esc(r.kind)} ${money(r.amount)}</b>${edit('offering',r.id)}</div>${note(r.memo)}</article>`).join('')||empty);
}
function visits() {
  const list = rows('visits').sort(byDate);
  return title('심방','visits','일정 추가')+'<h3>심방 추천</h3><div class="row">'+
    (absent.map(m=>btn('recommend',esc(m.name)+' 심방',m.id)).join('')||'없음')+'</div>'+
    ['예정','완료'].map(s=>`<h3>${s}</h3>`+(list.filter(r=>r.status===s).map(r=>
      `<article>${esc(r.date)} ${esc(r.time)}<p><b>${esc(nameOf(r.memberId))}</b> · 심방자 ${esc(r.by)}</p>
      ${note(r.note)}<div class="row">${edit('visits',r.id)}${s==='예정'?btn('complete','완료 기록',r.id):''}</div></article>`
    ).join('')||empty)).join('');
}
function prayers() {
  const list = rows('prayers').sort((a,b)=>byDate(b,a));
  return title('기도제목','prayers','기도제목 추가')+
    (Array.from(new Set(list.map(r=>r.memberId)),id=>`<h3>${esc(nameOf(id))}</h3>`+
      list.filter(r=>r.memberId===id).map(r=>`<article>${esc(r.date)}${note(r.text)}
      <div class="row"><b>${r.answered?'✓ 응답':'기도 중'}</b>${edit('prayers',r.id,'응답 · 수정')}</div>
      ${note(r.answerNote)}</article>`).join('')).join('')||empty);
}
const upcoming = r => (r.endDate||r.date)>=today;
const period = r => r.date+(r.endDate && r.endDate!==r.date?' ~ '+r.endDate:'');
function events() {
  const list = rows('events').sort((a,b)=>Number(upcoming(b))-Number(upcoming(a))||byDate(a,b));
  return title('행사 일정표','events','행사 추가')+(list.map(r=>
    `<article class="${upcoming(r)?'':'past'}">${esc(period(r))}
    <div class="row"><b>${esc(r.title)}</b>${edit('events',r.id)}</div>${esc(r.place)}${note(r.note)}</article>`
  ).join('')||empty);
}
function family() {
  return '<h2>새가족</h2>'+(newcomers.map(m=>{
    const weeks = m.firstVisit && m.firstVisit<=today ? Math.floor((Date.parse(today)-Date.parse(m.firstVisit))/604800000)+1+'주째' : '';
    const count = Object.entries(data.attendance).filter(([d,v])=>d<=today && (!m.firstVisit||d>=m.firstVisit)&&present(v[m.id])).length;
    return `<article><b>${esc(m.name)} · ${esc(m.group)}</b><p>첫 방문 ${esc(m.firstVisit||'미기록')} ${weeks}</p>
      <p>담당자 ${esc(m.mentor||'미지정')} · 출석 ${count}회</p>
      <div class="row">${edit('members',m.id)}${btn('settle','정착 완료',m.id)}</div></article>`;
  }).join('')||empty);
}
function service() {
  const teams = new Set(people.map(m=>m.team||''));
  return '<h2>조별 명단</h2>'+Array.from(teams,t=>`<article><b>${esc(t||'미배정')}</b><p>${people
    .filter(m=>(m.team||'')===t).map(m=>esc(m.name)+(m.teamLeader?' (조장)':'')).join(', ')}</p></article>`).join('')+
    picker('주일별 봉사 배치표','dutyDate',dutyDate)+
    table(['봉사','담당자'],duties.map(k=>[k,data.service[dutyDate]?.[k]||'–']))+
    edit('service',dutyDate,'봉사 배치 수정');
}
function notices() {
  return title('공지','notices','공지 추가')+'<p class="note">'+btn('copy','카톡용 복사')+'</p>'+
    (rows('notices').sort((a,b)=>byDate(b,a)).map(r=>`<article>${esc(r.date)}
    <div class="row"><b>${esc(r.title)}</b>${edit('notices',r.id)}</div>${note(r.text)}</article>`).join('')||empty);
}
async function copyNotice() {
  const news = rows('notices').filter(r=>r.date>=sunday && r.date<shift(sunday,7)).sort(byDate);
  const plans = rows('events').filter(upcoming).sort(byDate);
  const text = [
    '아론과 훌 청년부 · '+sunday,
    '📢 이번 주 공지\n'+(news.map(r=>'• '+r.title+'\n'+r.text).join('\n')||'없음'),
    '📅 다가오는 행사\n'+(plans.map(r=>'• '+period(r)+' '+r.title+' '+r.place).join('\n')||'없음'),
    '🎂 이번 달 생일자\n'+birthdayText(),
    '🙏 주일 봉사\n'+duties.map(k=>k+' · '+(data.service[sunday]?.[k]||'미정')).join('\n')
  ].join('\n\n');
  try { await navigator.clipboard.writeText(text); message('복사했습니다. 카톡에 붙여 넣으세요.'); }
  catch {
    editor.innerHTML = '<h2 id="heading">길게 눌러 직접 복사해 주세요</h2><textarea readonly></textarea>'+btn('close','닫기');
    editor.querySelector('textarea').value=text;
    dialog.showModal();
    editor.querySelector('textarea').select();
  }
}

// 항목 이름, 표시 문구, 입력 방식, 필수 여부 순서로 정의한다.
const memberField = ['memberId','이름','person',true];
const dateField = ['date','날짜','date',true];
const memoField = ['memo','메모','textarea'];
const fields = {
  members:[
    ['name','이름','text',true],['group','소속',groups],['role','직분',['','회장','총무','서기','회계']],
    ['phone','전화번호','tel'],['birth','생년월일','date'],['address','주소'],['job','직업'],
    ['joined','등록일','date'],['isNew','새가족','checkbox'],['firstVisit','새가족 첫 방문일','date'],
    ['mentor','새가족 담당자'],['team','조 이름'],['teamLeader','조장','checkbox'],memoField
  ],
  offering:[dateField,memberField,['kind','종류',kinds],['amount','금액(원)','number',true],memoField],
  visits:[dateField,['time','시간','time'],memberField,['by','심방자','text',true],['status','상태',['예정','완료']],['note','심방 내용','textarea']],
  prayers:[memberField,dateField,['text','기도제목','textarea',true],['answered','응답','checkbox'],['answerNote','응답 내용','textarea']],
  events:[dateField,['endDate','종료일','date'],['title','행사명','text',true],['place','장소'],['note','내용','textarea']],
  service:duties.map(k=>[k,k]),
  notices:[dateField,['title','제목','text',true],['text','공지 내용','textarea',true]]
};
function field([name,label,type='text',required],value) {
  const attr = `name="${name}" ${required?'required':''}`;
  if (type==='checkbox') return `<label><input type="checkbox" ${attr} ${value?'checked':''}>${label}</label>`;
  let control;
  if (Array.isArray(type)||type==='person') {
    const choices = type==='person' ? [['','청년 선택'],...people.map(m=>[m.id,m.name+' · '+m.group])] : type.map(v=>[v,v||'없음']);
    if (type==='person' && value && !data.members[value]) choices.push([value,'삭제된 청년']);
    control = `<select ${attr}>${choices.map(([v,l])=>`<option value="${esc(v)}" ${value===v?'selected':''}>${esc(l)}</option>`).join('')}</select>`;
  } else if (type==='textarea') control = `<textarea ${attr}>${esc(value)}</textarea>`;
  else control = `<input type="${type}" ${attr} value="${esc(value)}" ${type==='number'?'min="1" step="1" max="9007199254740991"':''}>`;
  return `<label>${label}${control}</label>`;
}
async function thumbnail(file) {
  const img = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 160;
  const side = Math.min(img.width,img.height);
  const y = Math.max(0,img.height*.25-side/2);
  canvas.getContext('2d').drawImage(img,(img.width-side)/2,y,side,side,0,0,160,160);
  img.close();
  for (let quality=.88;quality>.1;quality-=.1) {
    const photo = canvas.toDataURL('image/jpeg',quality);
    if (photo.length<29000) return photo;
  }
  throw Error();
}
function openEditor(name,id,initial={}) {
  const existing = data[name][id];
  const item = {...(existing || {date:today,joined:today,group:group==='전체'?'아론':group}),...initial};
  const label = {members:'청년 정보',offering:'헌금',visits:'심방',prayers:'기도제목',events:'행사',service:id+' 봉사 배치',notices:'공지'}[name];
  let photo = item.photo||'';
  editor.innerHTML = `<div class="row"><h2 id="heading">${label}</h2>${btn('close','닫기')}</div>
    ${name==='members'?`<div id="preview">${face(item)}</div><label>사진 올리기<input type="file" accept="image/*" id="photo"></label>${btn('remove','사진 지우기')}`:''}
    ${fields[name].map(f=>field(f,item[f[0]])).join('')}
    <p role="alert" id="error"></p><div class="actions">${existing?btn('delete','삭제','','danger'):''}<button class="primary" id="save">저장</button></div>`;
  const error = $('#error');
  if (name==='members') {
    const preview = $('#preview');
    const update = value=>{photo=value; preview.innerHTML=face({...item,photo});};
    editor.querySelector('[data-action=remove]').onclick = ()=>{ $('#photo').value=''; update(''); };
    $('#photo').onchange = async e=>{
      const file=e.target.files[0];
      if (!file) return;
      const saveButton=$('#save');
      saveButton.disabled=e.target.disabled=true;
      error.textContent='';
      try { update(await thumbnail(file)); }
      catch { error.textContent='사진을 읽지 못했습니다. 다른 사진을 선택해 주세요.'; }
      finally { saveButton.disabled=e.target.disabled=false; }
    };
  }
  async function submit(value) {
    editor.inert=true;
    error.textContent='처리 중…';
    try {
      await save(name,id||crypto.randomUUID(),value);
      if (name==='members' && value && tab==='명단' &&
          ((group!=='전체' && value.group!==group) || !value.name.includes(search.trim()))) {
        group=value.group;
        search='';
        render();
      }
      dialog.close();
      message('');
    } catch (e) {
      error.textContent=e.message.startsWith('내용이') ? e.message : '저장하지 못했습니다. 연결을 확인하고 다시 시도해 주세요.';
    } finally { editor.inert=false; }
  }
  if (existing) editor.querySelector('[data-action=delete]').onclick=()=>{
    if (confirm(label+' 기록을 삭제할까요?')) submit(null);
  };
  editor.onsubmit = e=>{
    e.preventDefault();
    const value={};
    for (const [k,l,t,required] of fields[name]) {
      const input=editor.elements.namedItem(k);
      value[k]=t==='checkbox'?input.checked:t==='number'?input.valueAsNumber:input.value.trim();
      if (required&&!value[k]) {error.textContent=l+' 항목을 입력해 주세요.'; input.focus(); return;}
    }
    if (name==='members') value.photo=photo;
    if (value.endDate && value.endDate<value.date) {
      error.textContent='종료일은 시작일 이후로 선택해 주세요.';
      return;
    }
    submit(value);
  };
  dialog.showModal();
  dialog.scrollTop=0;
}
editor.onclick = e=>{ if (e.target.dataset.action==='close') dialog.close(); };
dialog.oncancel = e=>{ if (editor.inert) e.preventDefault(); };
$('#view').onchange = e=>{
  const {id,value}=e.target;
  if (id==='search') return;
  if (!value) {render();return;}
  if (id==='date') date=value;
  if (id==='offerMonth') offerMonth=value;
  if (id==='dutyDate') {
    if (day(value).getDay()) message('봉사 배치는 선택한 주의 주일로 표시합니다.');
    else message('');
    dutyDate=shift(value,-day(value).getDay());
  }
  render();
};
$('#view').onclick = e=>{
  const button=e.target.closest('button');
  if (!button) return;
  const {action,id,mark}=button.dataset;
  if (action==='filter') { group=id; render(); }
  else if (action==='copy') copyNotice();
  else if (action==='recommend') openEditor('visits','',{memberId:id});
  else if (action==='complete') openEditor('visits',id,{status:'완료'});
  else if (action==='settle') {
    if (confirm(nameOf(id)+' 님의 정착을 완료할까요?')) busy(()=>save('members',id,{...data.members[id],isNew:false}));
  } else if (action==='mark') {
    busy(async()=>{
      // 다른 사람이 먼저 기록한 출석이 덮이지 않도록 최신 문서를 합친다.
      const snap=await db.collection('attendance').doc(date).get();
      if (snap.metadata.fromCache) throw Error();
      const record=snap.exists?await youthCrypto.decrypt(key,snap.data()):{};
      if (record[id]===mark && data.attendance[date]?.[id]===mark) delete record[id];
      else record[id]=mark;
      await save('attendance',date,record);
    });
  } else if (fields[action]) openEditor(action,id);
};
start();
