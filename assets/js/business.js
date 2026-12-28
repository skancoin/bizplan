// 사업 페이지: Action 보드. 열 안에 제품(등뼈에 붙는 큰 가시)을 만들고, Action(제품 가시에 붙는 잔가시)을 그 안에 둔다.
// 로컬 개발 서버에서만 끌고, 더하고, 고치고, 지울 수 있다.
// 고친 내용은 화면에서만 바뀐 "초안"이다. "적용" 버튼을 눌러야 데이터에 저장되고 Biz Plan이 새로 그려진다.
(() => {
  const board = document.querySelector('.kb-board');
  if (!board) return;
  const root = document.documentElement;
  const page = document.querySelector('.business')?.dataset.page;
  const msgEl = document.querySelector('.kb-msg');
  const applyBtn = document.querySelector('.kb-apply');
  const dirtyEl = document.querySelector('.kb-dirty');
  const MSG_KEY = 'bizplan-edit-result';
  const say = (text, kind = 'ok') => {
    if (!msgEl) return;
    msgEl.textContent = text;
    msgEl.className = `bp-msg kb-msg is-${kind}`;
    msgEl.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    msgEl.hidden = false;
  };
  const saved = sessionStorage.getItem(MSG_KEY);
  if (saved) { sessionStorage.removeItem(MSG_KEY); say(saved); }

  const editable = () => root.classList.contains('is-local-edit'); // 로컬 개발 서버에서는 누구나 고칠 수 있다 (권한 구분 없음)
  const cols = () => [...board.querySelectorAll('.kb-col')];
  const cardsOf = () => cols().flatMap((col) =>
    [...col.querySelectorAll('.kb-card')].map((li) => ({ col: col.dataset.col, product: li.closest('.kb-list').dataset.product || '', text: li.dataset.text, detail: li.dataset.detail || '' })));
  const productsOf = () => cols().flatMap((col) =>
    [...col.querySelectorAll('.kb-prod')].map((p) => ({ col: col.dataset.col, name: p.dataset.product, border: p.dataset.border || '', detail: p.dataset.detail || '', important: p.dataset.important === '1' })));
  const snapshot = () => JSON.stringify([cardsOf(), productsOf()]);
  const original = snapshot(); // 저장된 상태
  const isDirty = () => snapshot() !== original;
  const recount = () => cols().forEach((col) => {
    const total = col.querySelector('.kb-count'); // 제품을 쓰는 페이지에는 열 전체 개수가 없다
    if (total) total.textContent = col.querySelectorAll('.kb-card').length;
    col.querySelectorAll('.kb-prod').forEach((p) => { p.querySelector('.kb-pcount').textContent = p.querySelectorAll('.kb-card').length; });
  });
  // 바뀐 곳이 있으면 "적용" 버튼을 켠다
  // 제품마다 다른 색(페이지에 "제품색: 제품별"이 있을 때): 페이지 안 제품 순서대로 고른다. Biz Plan과 같은 순서·색
  const palette = board.dataset.prodColors ? JSON.parse(board.dataset.prodColors) : null;
  const paint = () => palette && [...board.querySelectorAll('.kb-prod')].forEach((p, i) => p.style.setProperty('--kb-c', palette[i % palette.length]));
  function refresh() {
    recount();
    paint();
    const dirty = isDirty();
    if (applyBtn) applyBtn.disabled = !dirty;
    if (dirtyEl) dirtyEl.textContent = dirty ? '아직 적용하지 않은 변경이 있습니다. 적용을 눌러야 저장되고 Biz Plan에 반영됩니다.' : '';
  }
  const sync = () => board.querySelectorAll('.kb-card, .kb-prod').forEach((li) => (li.draggable = editable()));
  sync();
  refresh();
  let leaving = false; // 적용 뒤 새로 고칠 때는 "저장하지 않은 변경" 경고를 띄우지 않는다
  window.addEventListener('beforeunload', (e) => { if (!leaving && isDirty()) { e.preventDefault(); e.returnValue = ''; } });

  // ── 적용: 화면의 보드를 통째로 저장하고, 새로 고쳐 Biz Plan을 다시 그린다 ──
  async function apply() {
    if (window.BIZPLAN_APPLY) return window.BIZPLAN_APPLY({ page, products: productsOf(), cards: cardsOf() }); // 파일 하나짜리 내보내기(scripts/standalone.mjs)에서는 이 브라우저에 저장
    const res = await fetch('/__business/kanban', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ page, products: productsOf(), cards: cardsOf() }),
    });
    const data = await res.json().catch(() => null);
    if (!data) throw new Error('고치기는 로컬 개발 서버(npm run dev)에서만 됩니다.');
    if (!data.ok) throw new Error(data.message);
    return data.message;
  }
  applyBtn?.addEventListener('click', async () => {
    if (!editable() || !isDirty()) return;
    applyBtn.disabled = true;
    try {
      const m = await apply();
      sessionStorage.setItem(MSG_KEY, `${m} Biz Plan에 반영했습니다.`);
      leaving = true;
      location.reload();
    } catch (err) {
      say(err.message, 'error'); // 초안은 그대로 두고 이유만 보인다
      refresh();
    }
  });

  // ── 끌어서 옮기기: Action을 다른 제품·열로 끌 수 있다. 끄는 동안 바로 그 자리로 움직인다 (저장은 적용 때) ──
  let dragged = null;
  // 자리가 바뀔 때 다른 카드들이 "툭" 튀지 않고 미끄러지듯 움직이게 한다 (FLIP: 옮기기 전 위치를 재 두고, 옮긴 뒤 그 위치에서 제자리로 부드럽게 이동)
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  function flip(mutate) {
    const items = [...board.querySelectorAll('.kb-card, .kb-prod, .kb-add, .kb-add-prod')].filter((el) => el !== dragged);
    const before = new Map(items.map((el) => [el, el.getBoundingClientRect()]));
    mutate();
    if (reduceMotion.matches) return;
    for (const el of items) {
      const a = before.get(el);
      const z = el.getBoundingClientRect();
      const dx = a.left - z.left, dy = a.top - z.top;
      if (!dx && !dy) continue;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], { duration: 220, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    }
  }
  board.addEventListener('dragstart', (e) => {
    const li = e.target.closest?.('.kb-card') ?? e.target.closest?.('.kb-prod'); // Action 또는 Mission(제품) 통째로
    if (!li || !editable()) return e.preventDefault();
    dragged = li;
    setTimeout(() => { li.classList.add('is-dragging'); if (li.classList.contains('kb-card')) board.classList.add('is-dragging-card'); }); // 끌려 가는 그림(고스트)에는 흐린 모양이 들어가지 않도록 한 박자 뒤에 // 비어 있는 '제품 없음' 자리도 놓을 곳으로 보인다
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', li.dataset.text ?? li.dataset.product);
  });
  board.addEventListener('dragover', (e) => {
    if (!dragged) return;
    if (dragged.classList.contains('kb-prod')) return dragProd(e); // Mission을 끌 때: 같은 열 안 순서 바꾸기·다른 열로 옮기기
    const list = e.target.closest?.('.kb-list') ?? e.target.closest?.('.kb-prod')?.querySelector('.kb-list');
    if (!list) return;
    e.preventDefault();
    board.querySelectorAll('.kb-list.is-over').forEach((l) => l !== list && l.classList.remove('is-over'));
    list.classList.add('is-over');
    const after = [...list.querySelectorAll('.kb-card')].filter((c) => c !== dragged).find((c) => {
      const r = c.getBoundingClientRect();
      return e.clientY < r.top + r.height / 2;
    });
    const sameSpot = dragged.parentNode === list && (after ? dragged.nextElementSibling === after : !dragged.nextElementSibling);
    if (!sameSpot) { // 자리가 실제로 바뀔 때만 옮긴다 (마우스를 움직일 때마다 다시 그리지 않는다)
      flip(() => (after ? list.insertBefore(dragged, after) : list.appendChild(dragged)));
      recount();
    }
  });
  function dragProd(e) {
    const col = e.target.closest?.('.kb-col');
    const prods = col?.querySelector('.kb-prods');
    if (!prods) return;
    const name = dragged.dataset.product;
    if (col !== dragged.closest('.kb-col') && [...prods.querySelectorAll('.kb-prod')].some((p) => p.dataset.product === name)) return; // 그 열에 같은 이름이 이미 있으면 못 옮긴다
    e.preventDefault();
    const row = getComputedStyle(prods).flexDirection === 'row'; // 옆으로 쌓이는 배치(가로)면 좌우, 아니면 위아래로 자리를 잰다
    const after = [...prods.querySelectorAll('.kb-prod')].filter((c) => c !== dragged).find((c) => {
      const r = c.getBoundingClientRect();
      return row ? (e.clientY < r.top || (e.clientY <= r.bottom && e.clientX < r.left + r.width / 2)) : e.clientY < r.top + r.height / 2; // 줄바꿈되는 가로 배치: 윗줄은 건너뛰고 같은 줄에서는 좌우로 잰다
    });
    const sameSpot = dragged.parentNode === prods && (after ? dragged.nextElementSibling === after : !dragged.nextElementSibling);
    if (!sameSpot) flip(() => (after ? prods.insertBefore(dragged, after) : prods.appendChild(dragged)));
  }
  board.addEventListener('drop', (e) => { if (dragged) e.preventDefault(); });
  board.addEventListener('dragend', () => {
    if (!dragged) return;
    const dropped = dragged;
    dropped.classList.remove('is-dragging');
    dropped.classList.add('is-dropped'); // 놓는 순간 살짝 안착하는 모션
    setTimeout(() => dropped.classList.remove('is-dropped'), 350);
    board.classList.remove('is-dragging-card');
    board.querySelectorAll('.kb-list.is-over').forEach((l) => l.classList.remove('is-over'));
    dragged = null;
    refresh();
  });

  // ── 제품·Action 더하기·고치기(같은 창)·지우기 ──
  const dlg = document.querySelector('.kb-dialog');
  const form = dlg.querySelector('form');
  const MAX_CARD = Number(form.elements.text.dataset.maxCard) || 80;
  const MAX_PROD = Number(form.elements.text.dataset.maxProd) || 30;
  // job: { kind: 'action' | 'product', target: 고치는 요소(없으면 더하기), col: 열 이름, list: Action을 더할 목록 }
  const PL = board.dataset.prodLabel || '제품'; // 제품을 부르는 이름 (예: Mission)
  let job = null;
  const noSub = board.classList.contains('kb-nosub'); // Action 없이 Mission에 내용을 적는 페이지
  dlg.querySelector('.kb-cancel').addEventListener('click', () => dlg.close());
  // 내용 입력창: Tab = 들여쓰기(하위 항목), Shift+Tab = 내어쓰기 (담당으로 넘어가지 않는다). 여러 줄을 고르면 줄마다 적용. 키보드로 빠져나오려면 Esc 다음 Tab
  const detailBox = form.elements.detail;
  let tabFree = false;
  // Shift+Enter: 지금 줄이 목록(•, -, *, 1.)이면 같은 종류·같은 들여쓰기의 다음 항목을 이어 쓴다 (번호는 1씩 늘린다). 빈 항목에서 누르면 목록을 끝낸다
  detailBox.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
    const v = detailBox.value, st = detailBox.selectionStart, en = detailBox.selectionEnd;
    const ls = v.lastIndexOf('\n', st - 1) + 1;
    const nl = v.indexOf('\n', en);
    const le = nl < 0 ? v.length : nl;
    const m = /^(\s*)([-*•]|\d+)([.)]?)\s+(.*)$/.exec(v.slice(ls, le)) || /^(\s*)([-*•])()\s*$/.exec(v.slice(ls, le));
    if (!m || (/^\d+$/.test(m[2]) && !m[3])) return; // 목록 줄이 아니면 그냥 줄바꿈
    e.preventDefault();
    if (!(m[4] ?? '').trim() && st === en && st >= le) { // 비어 있는 항목: 표시를 지우고 목록을 끝낸다
      detailBox.setRangeText('', ls, le, 'end');
      return;
    }
    const mark = /^\d+$/.test(m[2]) ? (Number(m[2]) + 1) + m[3] : m[2];
    detailBox.setRangeText('\n' + m[1] + mark + ' ', st, en, 'end');
  });
  // Ctrl+B: 고른 글자를 *굵게* 로 감싼다 (이미 감싸져 있으면 풀고, 고른 글자가 없으면 ** 를 넣고 그 사이에 커서를 둔다)
  detailBox.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'b' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    e.preventDefault();
    const v = detailBox.value, st = detailBox.selectionStart, en = detailBox.selectionEnd;
    const sel = v.slice(st, en);
    if (sel.length > 1 && sel.startsWith('*') && sel.endsWith('*')) { // 고른 범위에 * 가 포함된 경우
      detailBox.setRangeText(sel.slice(1, -1), st, en, 'select');
    } else if (st > 0 && v[st - 1] === '*' && v[en] === '*' && sel) { // * 바로 안쪽만 고른 경우
      detailBox.setRangeText(sel, st - 1, en + 1, 'select');
    } else if (sel) {
      detailBox.setRangeText('*' + sel + '*', st, en, 'preserve');
      detailBox.setSelectionRange(st + 1, en + 1);
    } else {
      detailBox.setRangeText('**', st, en, 'end');
      detailBox.setSelectionRange(st + 1, st + 1);
    }
  });
  detailBox.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { tabFree = true; return; }
    if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey) { tabFree = false; return; }
    if (tabFree) { tabFree = false; return; }
    e.preventDefault();
    const v = detailBox.value, st = detailBox.selectionStart, en = detailBox.selectionEnd;
    const ls = v.lastIndexOf('\n', st - 1) + 1; // 첫 줄의 시작
    const le0 = v.indexOf('\n', st) < 0 ? v.length : v.indexOf('\n', st);
    const onList = /^\s*([-*•]|\d+[.)])\s/.test(v.slice(ls, le0)); // 목록 줄에서는 커서가 어디에 있든 줄 전체를 들여쓴다
    if (st === en && !e.shiftKey && !onList) { detailBox.setRangeText('  ', st, en, 'end'); return; }
    const block = v.slice(ls, en);
    const out = block.split('\n').map((l) => (e.shiftKey ? l.replace(/^( {1,2}|\t)/, '') : '  ' + l)).join('\n');
    detailBox.setRangeText(out, ls, en, 'preserve');
    const d = out.length - block.length;
    const firstDelta = e.shiftKey ? Math.max(-2, -(block.match(/^( {1,2}|\t)/)?.[0].length ?? 0)) : 2;
    detailBox.setSelectionRange(Math.max(ls, st + firstDelta), en + d);
  });
  function openDialog(next, { title, ok, text = '', border = '', detail = '', important = false }) {
    job = next;
    const max = job.kind === 'product' ? MAX_PROD : MAX_CARD;
    form.elements.text.maxLength = max;
    dlg.querySelector('.kb-dlg-label').textContent = `${job.kind === 'product' ? `${PL} 이름` : '내용'} (${max}자까지)`;
    dlg.querySelector('.kb-dlg-title').textContent = title;
    dlg.querySelector('.kb-ok').textContent = ok;
    form.reset();
    form.elements.text.value = text;
    setBorders(border);
    form.elements.important.checked = important;
    form.elements.detail.value = detail;
    dlg.querySelector('.kb-dlg-detail').classList.toggle('is-off', job.kind !== 'action' && !noSub); // 내용은 Action에, Action이 없는 페이지에서는 Mission에 적는다
    const mission = job.kind === 'product' && PL !== '제품'; // Mission(제품)도 전략·사업·관리를 고르고 "+ Action"을 더한다
    dlg.querySelector('.kb-dlg-border').classList.toggle('is-off', !mission);
    dlg.querySelector('.kb-dlg-important').classList.toggle('is-off', !mission); // 중요 표시도 Mission만 // 담당은 Mission(제품)만 고른다. Action은 Mission의 담당 색을 따른다
    dlg.querySelector('.kb-dlg-add').hidden = !(mission && job.target) || noSub;
    dlg.showModal();
    form.elements.text.focus();
    form.elements.text.select();
  }
  function setText(li, text) {
    li.dataset.text = text;
    li.querySelector('.kb-text').textContent = text;
  }
  function newCard(text, detail) {
    const li = document.createElement('li');
    li.className = 'kb-card';
    li.dataset.text = text;
    li.dataset.detail = detail;
    li.draggable = editable();
    li.innerHTML = '<span class="kb-text"></span><button type="button" class="kb-del" aria-label="Action 삭제">×</button>';
    li.querySelector('.kb-text').textContent = text;
    return li;
  }
  function nameProd(prod, name) {
    prod.dataset.product = name;
    const list = prod.querySelector('.kb-list');
    list.dataset.product = name;
    list.setAttribute('aria-label', `${name} Action`);
    prod.querySelector('.kb-prod-name').textContent = name;
  }
  const BADGE = { red: '전', blue: '사', gray: '관' };
  // 담당(전·사·관) 고르기: 누른 순서대로 번호가 붙고 그 순서로 표시한다 (3개까지)
  let bOrder = [];
  const bBoxes = () => [...form.querySelectorAll('input[name=border]')];
  function showBOrder() { bBoxes().forEach((c) => { const n = bOrder.indexOf(c.value); c.checked = n >= 0; c.parentElement.querySelector('.kb-bn').textContent = n >= 0 ? n + 1 : ''; }); }
  function setBorders(str) { bOrder = (str || '').split(' ').filter((v) => BADGE[v]); showBOrder(); }
  form.addEventListener('change', (e) => {
    if (e.target.name !== 'border') return;
    const v = e.target.value;
    bOrder = e.target.checked ? [...bOrder.filter((x) => x !== v), v].slice(-3) : bOrder.filter((x) => x !== v);
    showBOrder();
  });
  function setPBorder(prod, b) {
    if (b) prod.dataset.border = b; else delete prod.dataset.border;
    const sp = prod.querySelector('.kb-badges') || prod.insertBefore(Object.assign(document.createElement('span'), { className: 'kb-badges' }), prod.firstChild);
    sp.innerHTML = '';
    for (const v of b ? b.split(' ') : []) { const i = document.createElement('i'); i.dataset.b = v; i.textContent = BADGE[v] || ''; sp.append(i); }
  }
  function newProd(name, border = '') {
    const prod = document.createElement('section');
    prod.className = 'kb-prod';
    prod.innerHTML = '<div class="kb-prod-head"><span class="kb-prod-name"></span><span class="kb-pcount" title="Action 개수">0</span><button type="button" class="kb-prod-del" aria-label="제품 삭제">×</button></div>'
      + '<ul class="kb-list"></ul><button type="button" class="kb-add">+ Action</button>';
    nameProd(prod, name);
    setPBorder(prod, border);
    prod.draggable = editable();
    return prod;
  }
  let chainTo = null; // Mission 편집 창의 "+ Action": 저장한 뒤 바로 이 Mission에 Action 더하기 창을 연다
  let chain = false;
  dlg.querySelector('.kb-dlg-add').addEventListener('click', () => { chain = true; form.requestSubmit(); chain = false; });
  const colEl = (name) => cols().find((c) => c.dataset.col === name);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = form.elements.text.value.replace(/\s+/g, ' ').trim();
    if (!text || !job) return;
    if (job.kind === 'product') {
      if ([...text].length > MAX_PROD) return say(`제품 이름은 ${MAX_PROD}자까지입니다.`, 'error');
      const col = colEl(job.col);
      const same = [...col.querySelectorAll('.kb-prod')].some((p) => p !== job.target && p.dataset.product === text);
      if (same) return say(`"${job.col}" 열에 제품 "${text}"이(가) 이미 있습니다.`, 'error');
      const pb = PL === '제품' ? '' : bOrder.join(' ');
      const note = form.elements.detail.value.replace(/\r\n?/g, '\n').trim();
      const prod = job.target ?? col.querySelector('.kb-prods').appendChild(newProd(text, pb));
      if (job.target) { nameProd(prod, text); setPBorder(prod, pb); chainTo = prod; }
      if (noSub) prod.dataset.detail = note;
      if (PL !== '제품') { if (form.elements.important.checked) prod.dataset.important = '1'; else delete prod.dataset.important; }
    } else {
      if ([...text].length > MAX_CARD) return say(`Action 내용은 ${MAX_CARD}자까지입니다.`, 'error');
      const detail = form.elements.detail.value.replace(/\r\n?/g, '\n').trim();
      if (job.target) { setText(job.target, text); job.target.dataset.detail = detail; }
      else job.list.appendChild(newCard(text, detail));
    }
    const next = chain && chainTo;
    chainTo = null;
    dlg.close();
    refresh();
    if (next) openDialog({ kind: 'action', list: next.querySelector('.kb-list') }, { title: `"${next.dataset.product}" ${PL}에 Action 더하기`, ok: '더하기' });
  });
  board.addEventListener('click', (e) => {
    if (!editable()) return;
    const addProd = e.target.closest('.kb-add-prod');
    const add = e.target.closest('.kb-add');
    const delProd = e.target.closest('.kb-prod-del');
    const del = e.target.closest('.kb-del');
    const prodName = noSub ? !e.target.closest('.kb-card') && e.target.closest('.kb-prod') : e.target.closest('.kb-prod-name'); // Action이 없는 페이지는 Mission 상자 어디를 눌러도 편집 창
    const txt = e.target.closest('.kb-text');
    if (addProd) {
      const col = addProd.closest('.kb-col').dataset.col;
      openDialog({ kind: 'product', col }, { title: `"${col}" 열에 ${PL} 더하기`, ok: '더하기' });
    } else if (add) {
      const prod = add.closest('.kb-prod');
      const col = add.closest('.kb-col');
      openDialog({ kind: 'action', list: (prod ?? col).querySelector('.kb-list') }, { title: prod ? `"${prod.dataset.product}" ${PL}에 Action 더하기` : `"${col.dataset.col}" 열에 Action 더하기`, ok: '더하기' });
    } else if (delProd) {
      const prod = delProd.closest('.kb-prod');
      const n = prod.querySelectorAll('.kb-card').length;
      const more = n ? `, 안의 Action ${n}개도 함께` : '';
      if (!confirm(`제품 "${prod.dataset.product}"${more} 지울까요? (적용을 눌러야 저장됩니다)`)) return;
      prod.remove();
      refresh();
    } else if (del) {
      const li = del.closest('.kb-card');
      if (!confirm(`"${li.dataset.text}" Action을 지울까요? (적용을 눌러야 저장됩니다)`)) return;
      li.remove();
      refresh();
    } else if (prodName) {
      const prod = prodName.closest('.kb-prod');
      openDialog({ kind: 'product', target: prod, col: prod.closest('.kb-col').dataset.col }, { title: PL === '제품' ? '제품 이름 고치기' : `${PL} 편집`, ok: PL === '제품' ? '고치기' : '편집', text: prod.dataset.product, border: prod.dataset.border || '', detail: prod.dataset.detail || '', important: prod.dataset.important === '1' });
    } else if (txt) {
      openDialog({ kind: 'action', target: txt.closest('.kb-card') }, { title: 'Action 편집', ok: '편집', text: txt.closest('.kb-card').dataset.text, detail: txt.closest('.kb-card').dataset.detail });
    }
  });
})();

