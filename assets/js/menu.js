// 휴대폰에서 메뉴 버튼(☰)을 누르면 왼쪽 프레임을 열고 닫는다
document.addEventListener('DOMContentLoaded', () => {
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
