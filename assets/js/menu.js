// 휴대폰에서 메뉴 버튼(☰)을 누르면 왼쪽 프레임을 열고 닫는다
document.addEventListener('DOMContentLoaded', () => {
  // 권한(일반/관리자) 전환: 메뉴 맨 아래. 로컬 개발 서버에서만 보인다 (html.is-local-edit).
  // 고른 권한은 이 브라우저에 기억하고 사이트 전체에 적용한다 (html.is-admin). 바뀌면 'modechange' 알림.
  const root = document.documentElement;
  const modeButtons = document.querySelectorAll('.mode-switch [data-mode]');
  const setMode = (mode, notify = true) => {
    const admin = mode === 'admin' && root.classList.contains('is-local-edit');
    root.classList.toggle('is-admin', admin);
    localStorage.setItem('bizplan-mode', admin ? 'admin' : 'user');
    modeButtons.forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.mode === 'admin') === admin)));
    if (notify) document.dispatchEvent(new CustomEvent('modechange', { detail: { admin } }));
  };
  modeButtons.forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  setMode(localStorage.getItem('bizplan-mode') === 'admin' ? 'admin' : 'user', false);

  const button = document.querySelector('.menu-button');
  const backdrop = document.querySelector('.backdrop');
  if (!button) return;

  const setOpen = (open) => {
    document.body.classList.toggle('menu-open', open);
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', open ? '메뉴 닫기' : '메뉴 열기');
    backdrop.hidden = !open;
  };

  button.addEventListener('click', () => {
    document.body.classList.add('menu-anim');
    setOpen(!document.body.classList.contains('menu-open'));
  });
  backdrop.addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', (e) => e.key === 'Escape' && setOpen(false));
  // 화면이 넓어지면 열린 상태를 정리
  matchMedia('(min-width: 768px)').addEventListener('change', (e) => {
    document.body.classList.remove('menu-anim');
    if (e.matches) setOpen(false);
  });
});
