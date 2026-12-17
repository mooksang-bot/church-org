// 청년부 현황표와 조직도가 함께 사용하는 암호화 도구
globalThis.youthCrypto = (() => {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const random = size => crypto.getRandomValues(new Uint8Array(size));
  const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
  const decode = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
  const storageKey = 'youth:password';

  async function derive(password, salt) {
    const base = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({
      name: 'PBKDF2', salt: decode(salt), hash: 'SHA-256', iterations: 200000
    }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  async function seal(key, plain) {
    const iv = random(12);
    const ct = await crypto.subtle.encrypt({name:'AES-GCM', iv}, key, encoder.encode(plain));
    return {iv:encode(iv), ct:encode(ct)};
  }

  async function open(key, {iv, ct}) {
    const bytes = await crypto.subtle.decrypt({name:'AES-GCM', iv:decode(iv)}, key, decode(ct));
    return decoder.decode(bytes);
  }

  return {
    async create(password) {
      const salt = encode(random(16));
      const key = await derive(password, salt);
      return {key, check:{salt, ...await seal(key, 'youth-ok')}};
    },
    async unlock(password, check) {
      const key = await derive(password, check.salt);
      if (await open(key, check) !== 'youth-ok') throw Error('비밀번호가 맞지 않습니다');
      return key;
    },
    async encrypt(key, data) {
      const plain = JSON.stringify(data);
      if (encoder.encode(plain).length > 33700) throw Error('내용이 너무 깁니다. 사진이나 글을 줄여 주세요.');
      const record = {v:1, ...await seal(key, plain)};
      if (JSON.stringify(record).length > 45000) throw Error('저장 용량을 초과했습니다.');
      return record;
    },
    async decrypt(key, record) {
      if (record.v !== 1) throw Error('지원하지 않는 암호화 형식입니다.');
      return JSON.parse(await open(key, record));
    },
    // 비밀번호 창 없이 바로 입장 (마스터님 요청): 앱에 넣은 기본 비밀번호를 씀
    remembered() {
      return 'youth-open-2027';
    },
    remember(password) {
      try {
        if (password) localStorage.setItem(storageKey, password);
        else localStorage.removeItem(storageKey);
        return true;
      } catch { return false; }
    }
  };
})();
