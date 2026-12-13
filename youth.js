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
  } catch {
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
  const last = data.attendance[sunday] ? sunday : shift(sunday,-7);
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
  return people.filter(m=>(group==='전체'||m.group===group)&&m.name.includes(search.trim())).map(m=>
    edit('members',m.id,`${face(m)}<span><strong>${esc(m.name)}</strong><br><b>${esc([m.group,m.role,m.team,m.teamLeader?'조장':''].filter(Boolean).join(' · '))}</b></span>`)
  ).join('') || empty;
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
