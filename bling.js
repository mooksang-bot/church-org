// 화면 장식만 추가하고 클릭과 화면 읽기에는 관여하지 않는다.
(() => {
  const sky = document.createElement('div');
  sky.className = 'bling-sky';
  sky.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 36; i++) {
    const star = document.createElement('i');
    star.style.left = Math.random() * 100 + '%';
    star.style.top = Math.random() * 100 + '%';
    star.style.animationDuration = 3 + Math.random() * 5 + 's';
    star.style.animationDelay = -Math.random() * 8 + 's';
    sky.append(star);
  }
  document.body.append(sky);
})();
