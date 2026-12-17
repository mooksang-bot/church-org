const initialGroups = [
  ['손순례', '김동매', '박신자 유정희 신연희'],
  ['조순미', '최삼례', '구광희 박남옥 유은미 김순예'],
  ['주정옥', '황의선', '박무영'],
  ['조정순', '이종희', '홍계순 탁옥녀 임영숙 최면화'],
  ['송경숙', '김명진', '김영임 이은영 최소영 박현숙'],
  ['정연실', '최승현', '최은실 서인하 용미란 최재분 임윤선 이경자'],
  ['송현주', '김은경', '최선미 박유경 윤명주'],
  ['오경화', '구미경', '박혜원 김점순 윤영미 고은실'],
  ['이중희', '김미연', '정현옥 강영미 김주희 김정미'],
  ['엄정남', '남경미', '강윤희 이지혜 이승원 김연희 오정화 나유정'],
  ['박영희', '노수남', '이행자 최광자'],
  ['배현주', '이지수', '김나경 조은실 이하영 박혜진 신상미'],
  ['이현미', '김민희', '이현정 윤민정 유예림 성채은 박윤희'],
  ['장인숙', '오미숙', '최덕순 최면화 이경희'],
  ['서선희', '이예진', '유미숙 백혜란'],
  ['이화신', '김점희', '이정숙 노성호 신은영'],
  ['하현진', '신하나', '김세진 최은덕'],
  ['신경순', '송길자', ''],
  ['천애근', '김은진', '변준영'],
  ['윤영분', '한경아', '오경숙 김승미'],
].map(([leader, deputy, members]) => ({
  leader,
  deputy,
  members: members ? members.split(' ') : [],
}));

const ROSTER_SHEET_ID = '1hB-IURBbDjj-5fA-NhzTuhbpd80aJt5ZdZ4tGg-8E-U';
const ROSTER_SHEET_EDIT = 'https://docs.google.com/spreadsheets/d/' + ROSTER_SHEET_ID + '/edit';
let sheetGroups = null;
const rosterMaster = (() => {
  try {
    const params = new URLSearchParams(location.search);
    if (params.has('master')) localStorage.setItem('church-org:master', '1');
    if (params.has('guest')) localStorage.removeItem('church-org:master');
    return localStorage.getItem('church-org:master') === '1';
  } catch { return false; }
})();
function parseRosterCSV(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
async function loadRosterSheet() {
  const url = 'https://docs.google.com/spreadsheets/d/' + ROSTER_SHEET_ID + '/gviz/tq?tqx=out:csv&t=' + Date.now();
  const response = await fetch(url, { cache: 'no-store' });
  const text = await response.text();
  if (!response.ok || text.trimStart().startsWith('<')) throw new Error();
  const groups = [];
  for (const [label = '', leader = '', deputy = '', members = ''] of parseRosterCSV(text).slice(1)) {
    const number = parseInt(label, 10);
    if (!number) continue;
    groups[number - 1] = { leader: leader.trim(), deputy: deputy.trim(), members: members.trim() ? members.trim().split(/\s+/) : [] };
  }
  return groups;
}

function mountDistrictRoster(dialog, totals, openPerson) {
  const find = id => dialog.querySelector('#' + id);
  const title = find('roster-title');
  const range = find('roster-range');
  const list = find('roster-list');
  const actions = find('roster-actions');
  const form = find('roster-form');
  const formTitle = find('roster-form-title');
  const groupSelect = find('roster-group');
  const leadership = find('roster-leadership');
  const leaderInput = find('roster-leader');
  const deputyInput = find('roster-deputy');
  const membersInput = find('roster-members');
  const status = find('roster-status');
  const addButton = find('roster-add');
  const editButton = find('roster-edit');
  const rosterKeyPrefix = 'church-org:roster:2027:';
  const groupKey = number => rosterKeyPrefix + number;
  const districtGroups = district => Array.from({ length: 10 }, (_, index) => (district - 1) * 10 + index + 1);
  let groupNumbers = [];
  let adding = false;

  function loadGroup(number) {
    if (sheetGroups) return sheetGroups[number - 1] ?? { leader: '', deputy: '', members: [] };
    try {
      const saved = JSON.parse(localStorage.getItem(groupKey(number)));
      if (typeof saved?.leader === 'string' && typeof saved.deputy === 'string' &&
          Array.isArray(saved.members) && saved.members.every(name => typeof name === 'string')) {
        return saved;
      }
    } catch {
      // The printed roster remains available when browser storage cannot be read.
    }
    return initialGroups[number - 1];
  }

  function renderTotals() {
    for (const total of totals) {
      const groups = districtGroups(Number(total.dataset.districtTotal));
      const count = groups.reduce((sum, number) => {
        const { leader, deputy, members } = loadGroup(number);
        return sum + [leader, deputy, ...members].filter(name => name.trim()).length;
      }, 0);
      total.textContent = '[ 총 ' + count + '명 ]';
    }
  }

  function element(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function groupPeople(number, group) {
    const entries = (role, names) => names.map((name, index) => ({
      name,
      id: group.personIds?.[role]?.[index] ?? number + ':' + role + ':' + index,
    }));
    return {
      leader: entries('leader', [group.leader]),
      deputy: entries('deputy', [group.deputy]),
      members: entries('members', group.members),
    };
  }

  function setPersonIds(number, current, updated) {
    const available = Object.values(groupPeople(number, current)).flat().filter(person => person.name);
    function keepIds(names) {
      return names.map(name => {
        if (!name) return '';
        const index = available.findIndex(person => person.name === name);
        return index < 0 ? crypto.randomUUID() : available.splice(index, 1)[0].id;
      });
    }
    updated.personIds = {
      leader: keepIds([updated.leader]),
      deputy: keepIds([updated.deputy]),
      members: keepIds(updated.members),
    };
  }

  // 구역 박스: 구역장·부구역장 사진+이름+직분, "N구역"을 누르면 전체 명단이 순서대로 펼쳐짐
  function makeRow(number) {
    const { leader, deputy, members } = groupPeople(number, loadGroup(number));
    const row = element('li');
    row.className = 'roster-row zone-card';
    const head = element('button');
    head.type = 'button';
    head.className = 'zone-head';
    head.setAttribute('aria-expanded', 'false');
    const heading = element('h3', number + '구역');
    const count = [leader, deputy, members].flat().filter(person => person.name).length;
    head.append(heading, element('span', count + '명 ▾'));
    head.lastChild.dataset.count = count + '명';
    const leaders = element('div');
    leaders.className = 'zone-leaders';
    for (const [label, person] of [['구역장', leader[0]], ['부구역장', deputy[0]]]) {
      if (!person?.name) continue;
      const box = element('button');
      box.type = 'button';
      box.className = 'zone-person';
      box.dataset.name = person.name;
      box.dataset.role = label;
      box.setAttribute('aria-label', label + ' ' + person.name + ' 사진·정보');
      box.addEventListener('click', () => openPerson(person, number, label));
      const photo = element('span', person.name[0]);
      photo.className = 'zone-photo';
      box.append(photo, element('strong', person.name), element('small', label));
      leaders.append(box);
    }
    const list = element('ol');
    list.className = 'zone-members roster-names';
    list.hidden = true;
    for (const [label, people] of [['구역장', leader], ['부구역장', deputy], ['구역원', members]]) {
      for (const person of people) {
        if (!person.name) continue;
        const item = element('li');
        const button = element('button', person.name);
        button.type = 'button';
        button.dataset.role = label;
        button.setAttribute('aria-haspopup', 'dialog');
        button.addEventListener('click', () => openPerson(person, number, label));
        item.append(button);
        if (label !== '구역원') item.append(element('em', label));
        list.append(item);
      }
    }
    if (!list.childElementCount) list.append(element('li', '등록된 이름 없음'));
    head.addEventListener('click', () => {
      list.hidden = !list.hidden;
      head.setAttribute('aria-expanded', String(!list.hidden));
      head.lastChild.textContent = count + '명 ' + (list.hidden ? '▾' : '▴');
    });
    row.append(head, leaders, list);
    return row;
  }

  // 첫 화면 교구 카드 아래 구역 박스
  function renderZones() {
    for (const grid of document.querySelectorAll('[data-zones]')) grid.replaceChildren(...districtGroups(Number(grid.dataset.zones)).map(makeRow));
  }

  function showList() {
    renderZones();
    list.replaceChildren(...groupNumbers.map(makeRow));
    list.hidden = actions.hidden = false;
    form.hidden = true;
  }

  function fillGroup() {
    const { leader, deputy, members } = loadGroup(Number(groupSelect.value));
    leaderInput.value = leader;
    deputyInput.value = deputy;
    if (!adding) membersInput.value = members.join('\n');
  }

  function editRoster(addMembers) {
    adding = addMembers;
    formTitle.textContent = adding ? '구역원 추가' : '구역 명단 수정';
    leadership.hidden = adding;
    membersInput.required = adding;
    membersInput.value = '';
    membersInput.setCustomValidity('');
    status.textContent = '';
    fillGroup();
    list.hidden = actions.hidden = true;
    form.hidden = false;
    form.scrollTop = 0;
    groupSelect.focus();
  }

  addButton.addEventListener('click', () => editRoster(true));
  editButton.addEventListener('click', () => editRoster(false));
  groupSelect.addEventListener('change', fillGroup);
  membersInput.addEventListener('input', () => membersInput.setCustomValidity(''));
  find('close-roster').addEventListener('click', () => dialog.close());
  find('roster-cancel').addEventListener('click', () => {
    showList();
    status.textContent = '';
    (adding ? addButton : editButton).focus();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const number = Number(groupSelect.value);
    const members = membersInput.value.split(/\r?\n/).map(name => name.trim()).filter(Boolean);
    if (adding && members.length === 0) {
      membersInput.setCustomValidity('추가할 구역원 이름을 입력해 주세요.');
      membersInput.reportValidity();
      return;
    }
    const current = loadGroup(number);
    const updated = adding
      ? { ...current, members: [...current.members, ...members] }
      : { leader: leaderInput.value.trim(), deputy: deputyInput.value.trim(), members };
    setPersonIds(number, current, updated);
    try {
      localStorage.setItem(groupKey(number), JSON.stringify(updated));
    } catch {
      status.textContent = '브라우저 저장 공간을 사용할 수 없어 명단을 저장하지 못했습니다.';
      return;
    }
    showList();
    renderTotals();
    status.textContent = number + '구역 명단을 이 브라우저에 저장했습니다.';
    (adding ? addButton : editButton).focus();
  });

  renderTotals();
  renderZones();
  // 구글 시트 명단: 모두가 같은 명단을 본다. 고치기는 마스터만 시트에서.
  addButton.hidden = true;
  editButton.hidden = !rosterMaster;
  editButton.textContent = '✎ 구글 시트에서 고치기';
  editButton.addEventListener('click', event => {
    event.stopImmediatePropagation();
    window.open(ROSTER_SHEET_EDIT, '_blank', 'noopener');
  }, true);
  const refreshSheet = async () => {
    try {
      const next = await loadRosterSheet();
      if (JSON.stringify(next) === JSON.stringify(sheetGroups)) return; // 그대로면 다시 그리지 않음 (펼친 명단 유지)
      sheetGroups = next;
      renderTotals();
      renderZones();
      if (dialog.open && form.hidden) showList();
    } catch {}
  };
  refreshSheet();
  setInterval(refreshSheet, 60_000);
  window.addEventListener('focus', refreshSheet);
  window.addEventListener('storage', event, event => {
    if (event.key === null || event.key.startsWith(rosterKeyPrefix)) renderTotals();
  });

  return district => {
    groupNumbers = districtGroups(district);
    groupSelect.replaceChildren(...groupNumbers.map(number => new Option(number + '구역', number)));
    membersInput.setCustomValidity('');
    title.textContent = district + '교구 구역 명단';
    range.textContent = '2027년 · ' + groupNumbers[0] + '~' + groupNumbers.at(-1) + '구역';
    status.textContent = '';
    showList();
    dialog.showModal();
    list.scrollTop = 0;
  };
}
