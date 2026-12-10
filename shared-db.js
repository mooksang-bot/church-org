(() => {
  'use strict';

  const SHARED_DB_URL = 'https://script.google.com/macros/s/AKfycby0VN5hpp2_P2Jgs_arEs42V8x1_W_V5FHJDnDHUL7aKypFN7UKHQ7OkleZYqN7rblhzQ/exec';
  const MASTER_KEY = 'shared-db:master-key';
  const POLL_INTERVAL = 15000;
  const secret = path => /^(keys|settings)(\/|$)/.test(path);
  const normalize = path => path.replace(/^\/+|\/+$/g, '');
  const idOf = path => path.slice(path.lastIndexOf('/') + 1);
  const parent = path => path.slice(0, path.lastIndexOf('/') + 1);

  function readStorage(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }

  function writeStorage(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      // 저장 공간이 없으면 현재 페이지의 메모리 캐시를 사용한다.
    }
  }

  function snapshot(record, path, fromCache) {
    return {
      id: idOf(path),
      exists: !!record,
      data: () => record ? JSON.parse(JSON.stringify(record.data)) : undefined,
      metadata: { fromCache }
    };
  }

  function compare(left, right) {
    if (left === right) return 0;
    if (left == null) return -1;
    if (right == null) return 1;
    return left < right ? -1 : 1;
  }

  function matches(value, operator, expected) {
    const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    switch (operator) {
      case '==': return equal(value, expected);
      case '!=': return value !== undefined && !equal(value, expected);
      case '<': return value !== undefined && value < expected;
      case '<=': return value !== undefined && value <= expected;
      case '>': return value !== undefined && value > expected;
      case '>=': return value !== undefined && value >= expected;
      case 'in': return expected.some(item => equal(item, value));
      case 'not-in': return value !== undefined && !expected.some(item => equal(item, value));
      case 'array-contains': return Array.isArray(value) && value.some(item => equal(item, expected));
      case 'array-contains-any': return Array.isArray(value) && value.some(item => expected.some(other => equal(item, other)));
      default: throw new Error('지원하지 않는 비교 연산자: ' + operator);
    }
  }

  function fieldValue(record, field) {
    if (field === '__name__') return idOf(record.path);
    return field.split('.').reduce((value, part) => value?.[part], record.data);
  }

  window.createSharedDb = function createSharedDb(appName) {
    const listeners = new Set();
    const cached = new Map();
    const inFlight = new Map();
    let masterKey = readStorage(MASTER_KEY);
    let pollTimer;
    let writeTimer;

    const cacheKey = prefix => 'shared-db:cache:' + appName + ':' + prefix;

    function getCache(prefix) {
      if (!cached.has(prefix)) {
        try {
          const saved = readStorage(cacheKey(prefix));
          cached.set(prefix, saved === null ? null : JSON.parse(saved));
        } catch {
          cached.set(prefix, null);
        }
      }
      return cached.get(prefix);
    }

    async function request(params, body) {
      if (!/^https:\/\/script\.google\.com\//.test(SHARED_DB_URL)) throw new Error('공유 저장소 주소를 설정해 주세요.');
      const url = new URL(SHARED_DB_URL);
      for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
      const response = await fetch(url, body ? {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ app: appName, ...body })
      } : { cache: 'no-store' });
      if (!response.ok) throw new Error('공유 저장소 연결 오류 (' + response.status + ')');
      const result = await response.json();
      if (!result.ok) {
        const error = new Error(result.error || '공유 저장소 오류');
        error.code = result.error;
        throw error;
      }
      return result;
    }

    function read(prefix) {
      if (!inFlight.has(prefix)) {
        const pending = request({ app: appName, prefix }).then(result => {
          if (inFlight.get(prefix) !== pending) return read(prefix);
          const docs = result.docs.filter(record => !secret(record.path));
          cached.set(prefix, docs);
          writeStorage(cacheKey(prefix), JSON.stringify(docs));
          return docs;
        }).finally(() => {
          if (inFlight.get(prefix) === pending) inFlight.delete(prefix);
        });
        inFlight.set(prefix, pending);
      }
      return inFlight.get(prefix);
    }

    function deliver(listener, records, fromCache) {
      const docs = listener.select(records);
      const signature = JSON.stringify(docs.map(record => [record.path, record.data]));
      if (signature === listener.signature) return;
      listener.signature = signature;
      listener.onNext(listener.makeSnapshot(docs, fromCache));
    }

    async function refresh(prefix) {
      let docs;
      try {
        docs = await read(prefix);
      } catch (error) {
        for (const listener of listeners) {
          if (listener.prefix === prefix && !listener.failed) {
            listener.failed = true;
            listener.onError?.(error);
          }
        }
        return;
      }
      for (const listener of listeners) {
        if (listener.prefix === prefix) {
          listener.failed = false;
          deliver(listener, docs, false);
        }
      }
    }

    function refreshAll() {
      for (const prefix of new Set([...listeners].map(listener => listener.prefix))) {
        refresh(prefix);
      }
    }

    function refreshVisible() {
      if (document.visibilityState !== 'hidden') refreshAll();
    }

    function reference(prefix, select, makeSnapshot) {
      return {
        async get() {
          let docs;
          try {
            docs = await read(prefix);
          } catch (error) {
            const previous = getCache(prefix);
            if (previous === null) throw error;
            return makeSnapshot(select(previous), true);
          }
          return makeSnapshot(select(docs), false);
        },
        onSnapshot(onNext, onError) {
          const listener = { prefix, select, makeSnapshot, onNext, onError };
          listeners.add(listener);
          if (listeners.size === 1) {
            pollTimer = setInterval(refreshVisible, POLL_INTERVAL);
            document.addEventListener('visibilitychange', refreshVisible);
          }
          queueMicrotask(() => {
            if (!listeners.has(listener)) return;
            const previous = getCache(prefix);
            if (previous !== null) deliver(listener, previous, true);
            refresh(prefix);
          });
          return () => {
            listeners.delete(listener);
            if (!listeners.size) {
              clearInterval(pollTimer);
              document.removeEventListener('visibilitychange', refreshVisible);
            }
          };
        }
      };
    }

    async function write(action, path, data) {
      const result = await request({}, { action, path, data, key: masterKey || undefined });
      inFlight.clear();
      clearTimeout(writeTimer);
      writeTimer = setTimeout(refreshAll, 0);
      return result;
    }

    function doc(value) {
      const path = normalize(value);
      const prefix = parent(path);
      return {
        id: idOf(path),
        ...reference(prefix, docs => docs.filter(record => record.path === path),
          (docs, fromCache) => snapshot(docs[0], path, fromCache)),
        set: data => write('set', path, data),
        update: data => write('update', path, data),
        delete: () => write('delete', path)
      };
    }

    function collection(value, filters = [], orders = [], maximum = Infinity) {
      const path = normalize(value);
      const prefix = path + '/';
      function select(records) {
        const docs = records.filter(record => parent(record.path) === prefix
          && filters.every(([field, op, expected]) => matches(fieldValue(record, field), op, expected))
          && orders.every(([field]) => fieldValue(record, field) !== undefined));
        docs.sort((left, right) => {
          for (const [field, direction] of orders) {
            const difference = compare(fieldValue(left, field), fieldValue(right, field));
            if (difference) return direction === 'desc' ? -difference : difference;
          }
          return compare(left.path, right.path);
        });
        return docs.slice(0, maximum);
      }
      return {
        ...reference(prefix, select, (records, fromCache) => ({
          docs: records.map(record => snapshot(record, record.path, fromCache)),
          empty: records.length === 0,
          size: records.length,
          metadata: { fromCache }
        })),
        doc: id => doc(prefix + id),
        async add(data) {
          const ref = doc(prefix + crypto.randomUUID());
          await ref.set(data);
          return ref;
        },
        where: (field, op, expected) => collection(path, [...filters, [field, op, expected]], orders, maximum),
        orderBy: (field, direction = 'asc') => collection(path, filters, [...orders, [field, direction]], maximum),
        limit: count => collection(path, filters, orders, count)
      };
    }

    return {
      doc,
      collection,
      async check(path, field, value) {
        return (await request({}, { action: 'check', path, field, value })).match === true;
      },
      async setMasterKey(key) {
        if (!(await request({}, { action: 'verifyMaster', key })).match) return false;
        masterKey = key;
        writeStorage(MASTER_KEY, key);
        return true;
      },
      clearMasterKey() {
        masterKey = null;
        writeStorage(MASTER_KEY, null);
      },
      isMaster: () => !!masterKey
    };
  };
})();
