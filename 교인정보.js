function mountPersonProfiles(dialog) {
  const find = id => document.getElementById(id);
  const form = find('person-form');
  const fields = find('person-fields');
  const status = find('person-status');
  const residentNumber = find('person-id');
  const toggleNumber = find('toggle-person-id');
  const photoButton = find('person-photo');
  const choosePhoto = find('choose-person-photo');
  const photoFile = find('person-photo-file');
  const zoom = find('person-zoom');
  const zoomImage = find('person-zoom-image');
  const save = find('save-person');
  const fieldNames = ['address', 'phone', 'residentNumber', 'position'];
  let database;
  let activePerson;
  let session = 0;
  let photo;
  let imageUrl;
  let pendingPhoto;

  function openDatabase() {
    if (!database) {
      database = new Promise((resolve, reject) => {
        const request = indexedDB.open('church-org-people', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('profiles');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }).catch(error => {
        database = undefined;
        throw error;
      });
    }
    return database;
  }

  async function withProfileStore(mode, action) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('profiles', mode);
      const request = action(transaction.objectStore('profiles'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  function displayPhoto(blob) {
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    photo = blob;
    imageUrl = blob ? URL.createObjectURL(blob) : '';
    photoButton.disabled = !blob;
    choosePhoto.textContent = blob ? '사진 바꾸기' : '사진 올리기';
    if (blob) {
      const image = new Image();
      image.src = imageUrl;
      image.alt = '';
      photoButton.replaceChildren(image);
    } else {
      photoButton.textContent = '사진';
    }
  }

  async function preparePhoto(file) {
    const source = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = source;
      await image.decode();
      // 얼굴 중심 정사각형: 세로 사진은 위에서 25% 지점을 중심으로 자름
      const side = Math.min(image.naturalWidth, image.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = Math.min(side, 640);
      const context = canvas.getContext('2d', { alpha: false });
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) * 0.25, side, side,
        0, 0, canvas.width, canvas.height);
      return await new Promise((resolve, reject) =>
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('이미지 변환 실패')), 'image/jpeg', 0.88)
      );
    } finally {
      URL.revokeObjectURL(source);
    }
  }

  function showNumber(visible) {
    residentNumber.type = visible ? 'text' : 'password';
    toggleNumber.textContent = visible ? '숨기기' : '보기';
    toggleNumber.setAttribute('aria-pressed', String(visible));
  }

  find('close-person').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    session++;
    pendingPhoto = undefined;
    activePerson = undefined;
    form.reset();
    showNumber(false);
    displayPhoto(undefined);
  });
  toggleNumber.addEventListener('click', () => showNumber(residentNumber.type === 'password'));
  choosePhoto.addEventListener('click', () => photoFile.click());
  photoFile.addEventListener('change', async () => {
    const file = photoFile.files[0];
    photoFile.value = '';
    if (!file) return;
    pendingPhoto = file;
    save.disabled = true;
    status.textContent = '사진을 불러오는 중입니다.';
    try {
      const prepared = await preparePhoto(file);
      if (pendingPhoto !== file) return;
      displayPhoto(prepared);
      status.textContent = '저장을 누르면 사진이 등록됩니다.';
    } catch {
      if (pendingPhoto === file) status.textContent = '사진을 열 수 없습니다. JPG나 PNG 파일을 선택해 주세요.';
    } finally {
      if (pendingPhoto === file) {
        pendingPhoto = undefined;
        save.disabled = false;
      }
    }
  });
  // 개인 정보 창에서는 사진 확대 안 함 (사진 클릭 확대 삭제)
  find('close-person-zoom').addEventListener('click', () => zoom.close());
  zoom.addEventListener('close', () => zoomImage.removeAttribute('src'));

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (fields.disabled || pendingPhoto) return;
    const { id } = activePerson;
    const currentSession = session;
    const profile = Object.fromEntries(fieldNames.map(name => [name, form.elements[name].value.trim()]));
    profile.photo = photo;
    fields.disabled = true;
    try {
      await withProfileStore('readwrite', store => store.put(profile, id));
      document.dispatchEvent(new CustomEvent('person-saved', { detail: { id } }));
      if (session === currentSession) status.textContent = '저장 중… (모두에게 공유)';
      // 공유 저장소에도 올림 (주민번호는 올리지 않음)
      let sharedOk = true;
      try {
        await window.peopleSync?.pushProfile(id, profile);
        await withProfileStore('readwrite', store => store.put({ ...profile, syncedAt: Date.now() }, id));
      } catch { sharedOk = false; }
      if (session === currentSession) {
        showNumber(false);
        status.textContent = sharedOk ? '저장했습니다. 모든 휴대폰에서 보입니다. (주민번호는 이 기기에만)' : '이 기기에 저장했습니다. 인터넷 연결 후 다시 저장하면 공유됩니다.';
      }
    } catch {
      if (session === currentSession) status.textContent = '브라우저 저장 공간에 개인 정보를 저장하지 못했습니다.';
    } finally {
      if (session === currentSession) fields.disabled = false;
    }
  });

  return async (person, group, role) => {
    const currentSession = ++session;
    activePerson = person;
    find('person-title').textContent = person.name;
    find('person-group').textContent = group ? group + '구역 · ' + role : role;
    fields.disabled = true;
    save.disabled = false;
    showNumber(false);
    status.textContent = '개인 정보를 불러오는 중입니다.';
    dialog.showModal();
    try {
      let profile = await withProfileStore('readonly', store => store.get(person.id));
      if (!profile && person.legacyId && person.legacyId !== person.id) profile = await withProfileStore('readonly', store => store.get(person.legacyId));
      if (session !== currentSession) return;
      for (const name of fieldNames) form.elements[name].value = profile?.[name] ?? '';
      displayPhoto(profile?.photo);
      // 앱에 넣어 둔 기본 사진(파일)이 있으면 그 사진을 우선 보여 줌 (fetch 없이 img로: file://에서도 보임)
      const fileUrl = person.photoUrl || (!profile?.photo && person.fallbackPhoto);
      if (fileUrl) {
        imageUrl = fileUrl;
        const image = new Image();
        image.src = fileUrl;
        image.alt = '';
        photoButton.replaceChildren(image);
        photoButton.disabled = false;
      }
      fields.disabled = false;
      status.textContent = '';
    } catch {
      if (session === currentSession) status.textContent = '이 브라우저에서 개인 정보 저장 공간을 열 수 없습니다.';
    }
  };
}
