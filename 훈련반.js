(() => {
  const find = id => document.getElementById(id);
  const cards = find('training-classes');
  const dialog = find('training-dialog');
  const manager = find('training-manager');
  const memberInput = find('training-member');
  const memberLabel = find('training-member-label');
  const memberSave = find('save-training-member');
  const memberCancel = find('cancel-training-member');
  const names = find('training-names');
  const tableWrap = find('training-table-wrap');
  const feedback = find('training-status');
  const levels = { '': '미기록', P: '출석', T: '지각', U: '무단 결석' };
  const nextLevel = { '': 'P', P: 'T', T: 'U', U: '' };
  const key = section => 'church-org:training:' + section;
  const classKey = number => key('class:' + number);
  const attendancePrefix = number => key('attendance:' + number + ':');
  let activeClass;
  let month;
  let editingMember;

  function element(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function read(storageKey, fallback) {
    try {
      return JSON.parse(localStorage.getItem(storageKey)) ?? fallback;
    } catch {
      return fallback;
    }
  }

  // 1기 인원 보고서 기준 기본 담당자
  const defaultManagers = { 1: '류준모 목사', 2: '김병구 목사', 3: '박인찬 목사', 4: '장원영 목사', 5: '박인찬 목사' };

  function roster(number = activeClass) {
    const saved = read(classKey(number), {});
    return {
      manager: typeof saved.manager === 'string' && saved.manager ? saved.manager : (defaultManagers[number] || ''),
      members: Array.isArray(saved.members)
        ? saved.members.filter(member => typeof member?.id === 'string' && typeof member.name === 'string')
        : [],
    };
  }

  function write(storageKey, value) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(value));
      return true;
    } catch {
      feedback.textContent = '브라우저 저장 공간을 사용할 수 없어 저장하지 못했습니다.';
      return false;
    }
  }

  function resetMemberForm() {
    editingMember = undefined;
    memberInput.value = '';
    memberLabel.textContent = '제자 이름 추가';
    memberSave.textContent = '추가';
    memberCancel.hidden = true;
  }

  function renderNames(members) {
    const rows = members.map(member => {
      const row = element('li');
      const edit = element('button', '수정');
      edit.type = 'button';
      edit.setAttribute('aria-label', member.name + ' 이름 수정');
      edit.addEventListener('click', () => {
        editingMember = member.id;
        memberInput.value = member.name;
        memberLabel.textContent = '제자 이름 수정';
        memberSave.textContent = '수정 저장';
        memberCancel.hidden = false;
        memberInput.focus();
      });
      row.append(element('span', member.name), edit);
      return row;
    });
    names.replaceChildren(...rows);
  }

  function renderCard(number) {
    const name = roster(number).manager;
    const managerButton = cards.querySelector('[data-training-class="' + number + '"] > a');
    managerButton.textContent = name ? '담당 ' + name : '담당자 이름 추가';
    const photo = cards.querySelector('[data-training-class="' + number + '"] .portrait');
    photo.dataset.name = name;
    photo.dataset.role = number + '반 담당';
  }

  function monthSundays(year, monthIndex) {
    const sunday = new Date(year, monthIndex, 1);
    sunday.setDate(1 + (7 - sunday.getDay()) % 7);
    const dates = [];
    while (sunday.getMonth() === monthIndex) {
      dates.push(sunday.getDate());
      sunday.setDate(sunday.getDate() + 7);
    }
    return dates;
  }

  function firstAttendanceMonth(number) {
    const prefix = attendancePrefix(number);
    let latest;
    try {
      for (let index = 0; index < localStorage.length; index++) {
        const storageKey = localStorage.key(index);
        if (!storageKey?.startsWith(prefix)) continue;
        const parts = /^(\d{4})-(1[0-2]|[1-9])$/.exec(storageKey.slice(prefix.length));
        if (!parts) continue;
        const saved = read(storageKey, {});
        const hasAttendance = Object.values(saved).some(days =>
          days && Object.values(days).some(value => value === 'P' || value === 'T' || value === 'U')
        );
        if (!hasAttendance) continue;
        const date = new Date(Number(parts[1]), Number(parts[2]) - 1, 1);
        if (!latest || date > latest) latest = date;
      }
    } catch {
      // The current month is available even when browser storage cannot be read.
    }
    const now = new Date();
    return latest ?? new Date(now.getFullYear(), now.getMonth(), 1);
  }

  function renderAttendance(members, focusedCell) {
    const year = month.getFullYear();
    const monthIndex = month.getMonth();
    const monthNumber = monthIndex + 1;
    find('training-month').textContent = year + '년 ' + monthNumber + '월';
    find('training-legend').hidden = !members.length;
    if (!members.length) {
      const hint = element('p', '반 명단에 제자를 추가하면 주일별 출석표가 표시됩니다.');
      hint.className = 'training-empty';
      tableWrap.replaceChildren(hint);
      return;
    }

    const dates = monthSundays(year, monthIndex);
    const attendanceKey = attendancePrefix(activeClass) + year + '-' + monthNumber;
    const records = read(attendanceKey, {});
    const state = (id, day) => {
      const value = records[id]?.[day];
      return Object.hasOwn(levels, value) ? value : '';
    };
    const table = element('table');
    table.className = 'training-table';
    table.setAttribute('aria-label', '주일별 출석 체크');
    const headings = table.createTHead().insertRow();
    for (const label of ['이름', ...dates.map(day => monthNumber + '/' + day), '월 출결']) {
      const heading = element('th', label);
      heading.scope = 'col';
      headings.append(heading);
    }
    const body = table.createTBody();
    let restoreFocus;
    for (const person of members) {
      const row = body.insertRow();
      const name = element('th', person.name);
      name.scope = 'row';
      row.append(name);
      const counts = { P: 0, T: 0, U: 0 };
      for (const day of dates) {
        const value = state(person.id, day);
        if (value) counts[value]++;
        const button = element('button', value || '—');
        button.type = 'button';
        button.dataset.state = value;
        button.setAttribute('aria-label', person.name + ' ' + monthNumber + '월 ' + day + '일 ' + levels[value] + ' · 눌러 변경');
        button.addEventListener('click', () => {
          const latest = read(attendanceKey, {});
          const byDay = latest[person.id] ?? {};
          const next = nextLevel[byDay[day]] ?? 'P';
          if (next) byDay[day] = next;
          else delete byDay[day];
          if (Object.keys(byDay).length) latest[person.id] = byDay;
          else delete latest[person.id];
          if (!write(attendanceKey, latest)) return;
          feedback.textContent = monthNumber + '월 ' + day + '일 출석 기록을 저장했습니다.';
          renderAttendance(roster().members, { id: person.id, day });
        });
        if (focusedCell?.id === person.id && focusedCell.day === day) restoreFocus = button;
        row.insertCell().append(button);
      }
      row.insertCell().textContent = 'P ' + counts.P + ' · T ' + counts.T + ' · U ' + counts.U;
    }
    const summary = table.createTFoot().insertRow();
    const summaryTitle = element('th', '출석 인원');
    summaryTitle.scope = 'row';
    summary.append(summaryTitle);
    for (const day of dates) summary.insertCell().textContent = members.filter(person => state(person.id, day) === 'P').length;
    summary.insertCell();
    const scroll = tableWrap.scrollLeft;
    tableWrap.replaceChildren(table);
    tableWrap.scrollLeft = scroll;
    restoreFocus?.focus({ preventScroll: true });
  }

  function openClass(number) {
    activeClass = number;
    month = firstAttendanceMonth(number);
    find('training-title').textContent = '제자 훈련 · ' + number + '반';
    const current = roster();
    manager.value = current.manager;
    resetMemberForm();
    renderNames(current.members);
    renderAttendance(current.members);
    feedback.textContent = '';
    dialog.showModal();
    dialog.scrollTop = 0;
  }

  for (let number = 1; number <= 5; number++) {
    const card = element('div');
    card.className = 'training-card';
    card.dataset.trainingClass = number;
    const classLink = element('span', number + '반');
    classLink.className = 'training-name';
    const tools = element('div');
    tools.className = 'portrait-tools training-photo';
    // 사진: 마우스 올리면 사진+정보 카드, 누르면 개인 정보 창 / 이름: 출석부로 이동
    const photo = element('button', '사진');
    photo.type = 'button';
    photo.className = 'portrait';
    photo.dataset.photo = 'training-' + number;
    photo.setAttribute('aria-label', number + '반 담당 사역자 사진·정보');
    photo.addEventListener('click', () => {
      const name = roster(number).manager;
      if (name) window.openTrainingPerson?.(name, number + '반 담당', photo.querySelector('img')?.src);
    });
    const photoEdit = element('button', '편집');
    photoEdit.type = 'button';
    photoEdit.className = 'portrait-edit';
    photoEdit.setAttribute('aria-label', number + '반 담당 사역자 사진 편집');
    tools.append(photo, photoEdit);
    const managerButton = element('a');
    managerButton.className = 'training-manager-link';
    managerButton.href = 'training.html?class=' + number + '&sheet=1';
    card.append(tools, classLink, managerButton);
    cards.append(card);
    renderCard(number);
  }

  find('training-manager-form').addEventListener('submit', event => {
    event.preventDefault();
    const current = roster();
    current.manager = manager.value.trim();
    if (!write(classKey(activeClass), current)) return;
    renderCard(activeClass);
    feedback.textContent = '담당자 이름을 저장했습니다.';
  });
  find('training-member-form').addEventListener('submit', event => {
    event.preventDefault();
    const name = memberInput.value.trim();
    if (!name) {
      feedback.textContent = '제자 이름을 입력해 주세요.';
      memberInput.focus();
      return;
    }
    const current = roster();
    if (editingMember) {
      current.members = current.members.map(person => person.id === editingMember ? { ...person, name } : person);
    } else {
      current.members.push({ id: crypto.randomUUID(), name });
    }
    if (!write(classKey(activeClass), current)) return;
    feedback.textContent = editingMember ? '제자 이름을 수정했습니다.' : '반 명단에 제자를 추가했습니다.';
    resetMemberForm();
    renderNames(current.members);
    renderAttendance(current.members);
    memberInput.focus();
  });
  memberCancel.addEventListener('click', resetMemberForm);
  find('close-training').addEventListener('click', () => dialog.close());
  for (const [id, amount] of [['training-prev', -1], ['training-next', 1]]) {
    find(id).addEventListener('click', () => {
      month.setMonth(month.getMonth() + amount);
      renderAttendance(roster().members);
    });
  }

  const requestedClass = new URLSearchParams(location.search).get('class');
  if (/^[1-5]$/.test(requestedClass ?? '')) openClass(Number(requestedClass));
})();
