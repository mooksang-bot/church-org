// 조직도 공유 저장: 기기마다 저장되던 정보를 구글 공유 저장소(church-people)에 올리고,
// 앱을 열 때·1분마다·창으로 돌아올 때 다른 사람 입력을 내려받아 이 기기에 적용한다.
// - 개인 정보(사진·연락처·주소·직분): people/<이름키>
// - 그 밖의 church-org:* 기록(교구장 이름, 제자 훈련 반·출석, 사진, 설명): kv/<키>
// 주민번호와 교사·부장 수첩(상담 기록)은 올리지 않는다 (이 기기에만).
(() => {
  'use strict';
  const db = createSharedDb('church-people');
  const enc = s => encodeURIComponent(s);
  const dec = s => decodeURIComponent(s);
  const LOCAL_ONLY = /^church-org:(master|notebook:|roster:)/;
  const shared = key => key.startsWith('church-org:') && !LOCAL_ONLY.test(key);
  let applying = false;

  // localStorage에 쓰면 공유 저장소에도 올림
  const rawSet = Storage.prototype.setItem;
  const rawRemove = Storage.prototype.removeItem;
  Storage.prototype.setItem = function (key, value) {
    rawSet.call(this, key, value);
    if (this === localStorage && !applying && shared(key)) {
      db.collection('kv').doc(enc(key)).set({ value: String(value), at: Date.now() }).catch(() => {});
    }
  };
  Storage.prototype.removeItem = function (key) {
    rawRemove.call(this, key);
    if (this === localStorage && !applying && shared(key)) db.collection('kv').doc(enc(key)).delete().catch(() => {});
  };

  function idb(mode, action) {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('church-org-people', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('profiles');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const tx = request.result.transaction('profiles', mode);
        const r = action(tx.objectStore('profiles'));
        tx.oncomplete = () => resolve(r?.result);
        tx.onabort = () => reject(tx.error);
      };
    });
  }

  // 사진은 240px JPEG로 줄여 올림 (저장소 한 칸 용량 제한)
  async function small(blob) {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 240;
    canvas.getContext('2d').drawImage(bitmap, 0, 0, 240, 240);
    return canvas.toDataURL('image/jpeg', 0.72);
  }
  const blobOf = dataUrl => fetch(dataUrl).then(r => r.blob()).catch(() => {
    const [head, body] = dataUrl.split(',');
    const bytes = Uint8Array.from(atob(body), c => c.charCodeAt(0));
    return new Blob([bytes], { type: head.match(/:(.*?);/)[1] });
  });

  // 개인 정보 저장 직후 호출 (교인정보.js)
  async function pushProfile(id, profile) {
    const data = { address: profile.address || '', phone: profile.phone || '', position: profile.position || '', at: Date.now() };
    if (profile.photo) data.photo = await small(profile.photo);
    await db.collection('people').doc(enc(id)).set(data);
  }

  async function pull() {
    try {
      const [people, kv] = await Promise.all([db.collection('people').get(), db.collection('kv').get()]);
      if (people.metadata.fromCache) return;
      let changed = false;
      for (const doc of people.docs) {
        const id = dec(doc.id), d = doc.data();
        const old = await idb('readonly', s => s.get(id)).catch(() => null);
        if (old?.syncedAt >= d.at) continue;
        if (old && old.phone === d.phone && old.address === d.address && old.position === d.position && !!old.photo === !!d.photo && old.syncedAt) { await idb('readwrite', s => s.put({ ...old, syncedAt: d.at }, id)); continue; }
        const photo = d.photo ? await blobOf(d.photo) : old?.photo;
        await idb('readwrite', s => s.put({ ...old, address: d.address, phone: d.phone, position: d.position, photo, syncedAt: d.at }, id));
        changed = true;
      }
      applying = true;
      try {
        for (const doc of kv.docs) {
          const key = dec(doc.id), value = doc.data().value;
          if (shared(key) && localStorage.getItem(key) !== value) { localStorage.setItem(key, value); changed = true; }
        }
      } finally { applying = false; }
      if (changed) document.dispatchEvent(new CustomEvent('people-synced'));
    } catch {}
  }

  // 처음 한 번: 이 기기에만 있던 기록을 공유 저장소로 올림
  async function uploadLocalOnce() {
    try {
      if (localStorage.getItem('church-org-sync:uploaded')) return;
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (shared(key)) await db.collection('kv').doc(enc(key)).set({ value: localStorage.getItem(key), at: Date.now() });
      }
      const all = await idb('readonly', s => s.getAllKeys());
      for (const id of all || []) {
        const p = await idb('readonly', s => s.get(id));
        if (p && (p.photo || p.phone || p.address || p.position)) await pushProfile(id, p);
      }
      rawSet.call(localStorage, 'church-org-sync:uploaded', '1');
    } catch {}
  }

  window.peopleSync = { pushProfile, pull };
  const ready = uploadLocalOnce().then(pull);
  window.peopleSyncReady = ready;
  setInterval(() => { if (document.visibilityState !== 'hidden') pull(); }, 60_000);
  addEventListener('focus', pull);
})();
