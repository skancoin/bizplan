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

// 일반/관리자 모드 전환 (로컬 개발 서버에서만: 저장할 수 있는 곳이 거기뿐이다). 일반 = Biz Plan만, 관리자 = Mission 보드까지
document.addEventListener('DOMContentLoaded', () => {
  const root = document.documentElement;
  const sidebar = document.querySelector('.sidebar');
  if (!root.classList.contains('is-local-edit') || !sidebar) return;
  if (document.querySelector('.home')) return; // Dashboard(첫 화면)에는 편집/일반 모드 버튼을 두지 않는다
  const admin = root.classList.contains('is-admin');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'mode-toggle';
  btn.textContent = admin ? '일반 모드로 보기' : '편집 모드로 전환';
  btn.addEventListener('click', () => {
    localStorage.setItem('bizplan-mode', admin ? 'view' : 'admin');
    location.reload();
  });
  sidebar.append(btn);
});

// 메뉴 드롭다운: 바깥을 누르거나 Esc를 누르면 닫는다. 휴대폰 옆 메뉴에서는 지금 보는 항목이 든 드롭다운을 펼쳐 둔다
document.addEventListener('DOMContentLoaded', () => {
  const drops = [...document.querySelectorAll('.nav-drop')];
  if (matchMedia('(max-width: 767px)').matches) drops.forEach((d) => { if (d.querySelector('[aria-current="page"]')) d.open = true; });
  document.addEventListener('click', (e) => drops.forEach((d) => { if (!d.contains(e.target) && matchMedia('(min-width: 768px)').matches) d.open = false; }));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') drops.forEach((d) => { d.open = false; }); });
});

// Biz Plan의 상자를 누르면 창으로 보여 준다: Action은 상세 내용, Mission(잔가시: 없음)은 적어 둔 내용 (일반·관리자 모드 모두, 읽기 전용)
(() => {
  const ITEM = '.bz-card[data-title], .bz-prod[data-title], .bz-mitem[data-title]';
  if (!document.querySelector(ITEM)) return;
  // 마크다운 → 화면 요소 (글자는 textContent로만 넣어 스크립트가 끼어들 수 없다). 제목(#), 굵게, 기울임, 취소선, `코드`, 목록, 번호 목록, 인용, 구분선, 코드 블록, 링크
  const el = (tag, parent, text) => { const n = document.createElement(tag); if (text != null) n.textContent = text; parent.appendChild(n); return n; };
  // Slack 마크다운(mrkdwn): *굵게* _기울임_ ~취소선~ `코드`, ```코드 블록```, > 인용, - 또는 • 목록, 1. 번호 목록, <https://주소|글자> 링크 (제목·표·구분선은 Slack에 없다)
  const INLINE = /(`[^`\n]+`)|(<(?:https?:\/\/|mailto:)[^>|\s]+(?:\|[^>]*)?>)|(https?:\/\/[^\s<>]+)|(\*[^*\s][^*\n]*\*)|(_[^_\s][^_\n]*_)|(~[^~\s][^~\n]*~)/;
  function inline(text, parent) {
    let prev = '';
    for (let rest = text; rest;) {
      const m = INLINE.exec(rest);
      if (!m) { parent.append(rest); return; }
      const before = m.index ? rest.slice(0, m.index) : '';
      const t = m[0];
      const last = (before || prev).slice(-1);
      // 글자 중간의 * _ ~ 는 서식이 아니다 (예: snake_case_name)
      if ((m[4] || m[5] || m[6]) && /[0-9A-Za-z가-힣]/.test(last)) {
        parent.append(before + t[0]);
        prev = t[0];
        rest = rest.slice(m.index + 1);
        continue;
      }
      if (before) parent.append(before);
      if (m[1]) el('code', parent, t.slice(1, -1));
      else if (m[2]) {
        const [, url, label] = /^<([^|>]+)(?:\|([^>]*))?>$/.exec(t);
        const a = el('a', parent); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = label || url.replace(/^mailto:/i, '');
      } else if (m[3]) {
        const a = el('a', parent); a.href = t; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = t;
      } else if (m[4]) inline(t.slice(1, -1), el('strong', parent));
      else if (m[5]) inline(t.slice(1, -1), el('em', parent));
      else inline(t.slice(1, -1), el('del', parent));
      prev = t.slice(-1);
      rest = rest.slice(m.index + t.length);
    }
  }
  function markdown(src, root) {
    const lines = src.replace(/\r\n?/g, '\n').split('\n');
    let i = 0;
    const para = [];
    const flush = () => {
      if (!para.length) return;
      const p = el('p', root);
      para.forEach((l, k) => { if (k) el('br', p); inline(l, p); });
      para.length = 0;
    };
    while (i < lines.length) {
      const line = lines[i];
      let m;
      if (/^```/.test(line)) {
        flush();
        const code = [];
        for (i++; i < lines.length && !/^```/.test(lines[i]); i++) code.push(lines[i]);
        el('code', el('pre', root), code.join('\n'));
        i++;
      } else if (!line.trim()) { flush(); i++; }
      else if (/^>\s?/.test(line)) {
        flush();
        const q = [];
        for (; i < lines.length && /^>\s?/.test(lines[i]); i++) q.push(lines[i].replace(/^>\s?/, ''));
        markdown(q.join('\n'), el('blockquote', root));
      } else if (/^\s*([-*•]|\d+[.)])\s+/.test(line)) {
        flush();
        // 앞에 공백(탭)을 더 넣으면 하위 항목: 들여쓴 만큼 안쪽 목록이 된다. 목록 종류(• / 1.)가 바뀌면 새 목록
        const items = [];
        for (; i < lines.length && (m = /^(\s*)(?:([-*•])|(\d+[.)]))\s+(.*)$/.exec(lines[i])); i++) items.push({ ind: m[1].replace(/\t/g, '    ').length, ord: !!m[3], text: m[4] });
        const stack = [];
        for (const it of items) {
          let top;
          while ((top = stack.at(-1)) && (it.ind < top.ind || (it.ind === top.ind && it.ord !== top.ord))) stack.pop();
          top = stack.at(-1);
          if (!top || it.ind > top.ind) {
            top = { ind: it.ind, ord: it.ord, li: null };
            top.list = el(it.ord ? 'ol' : 'ul', stack.length ? stack.at(-1).li : root);
            stack.push(top);
          }
          top.li = el('li', top.list);
          inline(it.text, top.li);
        }
      } else { para.push(line); i++; }
    }
    flush();
  }
  const dlg = document.createElement('dialog');
  dlg.className = 'bz-dialog';
  dlg.setAttribute('aria-labelledby', 'bz-dlg-title');
  dlg.innerHTML = '<h3 id="bz-dlg-title" class="kb-dlg-title"></h3><div class="bz-dlg-body"></div><form method="dialog" class="kb-dlg-actions"><button>닫기</button></form>';
  document.body.appendChild(dlg);
  const open = (card) => {
    dlg.querySelector('h3').textContent = card.dataset.title;
    const body = dlg.querySelector('.bz-dlg-body');
    body.textContent = '';
    if (card.dataset.detail) markdown(card.dataset.detail, body);
    else el('p', body, '작성된 내용이 없습니다.');
    dlg.showModal();
  };
  document.addEventListener('click', (e) => {
    if (e.target === dlg) return dlg.close(); // 창 밖(어두운 곳)을 누르면 닫는다
    const card = e.target.closest?.(ITEM);
    if (card) open(card);
  });
  document.addEventListener('keydown', (e) => {
    const card = e.target.closest?.(ITEM);
    if (!card || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    open(card);
  });
})();

// 휴대폰: 위쪽 바에 새로고침(↻) 버튼. 당겨서 새로고침이 안 되는 환경(앱 안 브라우저 등)에서 최신 화면을 받는다
document.addEventListener('DOMContentLoaded', () => {
  const bar = document.querySelector('.topbar');
  const menuBtn = document.querySelector('.menu-button');
  if (!bar || !menuBtn) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'refresh-button';
  btn.setAttribute('aria-label', '새로고침');
  btn.textContent = '↻';
  btn.addEventListener('click', async () => {
    btn.classList.add('spin');
    try { if (window.caches) await Promise.all((await caches.keys()).map((k) => caches.delete(k))); } catch (e) { /* 무시 */ }
    // 주소에 시각을 붙여 브라우저가 저장해 둔 옛 화면 대신 새로 받게 한다
    const url = new URL(location.href);
    url.searchParams.set('r', Date.now());
    location.replace(url.toString());
  });
  const right = document.createElement('div');
  right.className = 'topbar-right';
  menuBtn.replaceWith(right);
  right.append(btn, menuBtn);
});
