// 입장 비밀번호 (교회 공통): 한 번 맞히면 이 기기는 계속 열림
(() => {
  const OK = '34af4a8b78a7620c7dc5000e548d42e39fe35aaa6a53366aa4400a32ec3b08df';
  const KEY = 'church-gate-ok';
  try { if (localStorage.getItem(KEY) === OK) return; } catch {}
  const style = document.createElement('style');
  style.textContent = 'html.gated body>*:not(#church-gate){display:none!important}#church-gate{position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;padding:20px;background:radial-gradient(circle at 50% 20%,#3a1420,#0b0d12 70%);font-family:system-ui,sans-serif}#church-gate form{width:min(340px,100%);display:grid;gap:14px;padding:26px 22px;border:1px solid #f2b632;border-radius:18px;background:#17121acc;text-align:center;color:#f4ece0;box-shadow:0 0 40px #f2b63233}#church-gate h1{margin:0;font-size:1.4rem;color:#ffd772}#church-gate input{font:inherit;font-size:1.6rem;letter-spacing:.4em;text-align:center;padding:12px;border-radius:12px;border:1px solid #f2b632;background:#0b0d12;color:#fff}#church-gate button{font:inherit;font-size:1.1rem;font-weight:800;padding:12px;border:0;border-radius:999px;background:linear-gradient(#ffd772,#f2b632);color:#1a1206}#church-gate p{margin:0;min-height:1.2em;color:#ff9b9b}';
  document.documentElement.classList.add('gated');
  document.head.append(style);
  const mount = () => {
    const box = document.createElement('div');
    box.id = 'church-gate';
    box.innerHTML = '<form><h1>세계로 중앙교회 조직도</h1><input type="password" inputmode="numeric" autocomplete="current-password" placeholder="비밀번호" aria-label="입장 비밀번호" required><button>입장</button><p role="alert"></p></form>';
    document.body.append(box);
    const form = box.querySelector('form'), input = box.querySelector('input');
    input.focus();
    form.onsubmit = async e => {
      e.preventDefault();
      const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('세계로:' + input.value.trim()));
      const hex = [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
      if (hex !== OK) { box.querySelector('p').textContent = '비밀번호가 맞지 않습니다'; input.select(); return; }
      try { localStorage.setItem(KEY, OK); } catch {}
      box.remove();
      document.documentElement.classList.remove('gated');
    };
  };
  document.body ? mount() : addEventListener('DOMContentLoaded', mount);
})();
