// 사업계획 페이지: Master Plan의 Key Initiative를 누르면 아래에 그 Key Initiative의 Action Plan을 보여 준다
(() => {
  const events = [...document.querySelectorAll('.fb-event')];
  if (!events.length) return;
  const hint = document.querySelector('.plan-hint');
  const parts = (id) => document.querySelectorAll(`[data-bone="${CSS.escape(id)}"]`);

  function select(id, { scroll = true } = {}) {
    const panel = document.getElementById(`plan-${id}`);
    if (!panel) return;
    for (const btn of events) {
      const on = btn.dataset.event === id;
      btn.setAttribute('aria-pressed', String(on));
      parts(btn.dataset.event).forEach((el) => el.classList.toggle('is-active', on));
    }
    document.querySelectorAll('.plan-panel').forEach((p) => (p.hidden = p !== panel));
    if (hint) hint.hidden = true;
    history.replaceState(null, '', `#${id}`);
    if (scroll) {
      // 세부계획 영역이 화면 밖에 있으면 그쪽으로 내려간다
      const area = document.querySelector('.bp-plans') || panel;
      const r = area.getBoundingClientRect();
      if (r.top < 0 || r.top > window.innerHeight - 120) area.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  // 고른 Key Initiative가 Master Plan 판 안에서 보이도록 옆으로 민다 (페이지는 움직이지 않음)
  function reveal(id) {
    const wrap = document.querySelector('.fishbone-wrap');
    const btn = events.find((b) => b.dataset.event === id);
    if (!wrap || !btn) return;
    const w = wrap.getBoundingClientRect(), b = btn.getBoundingClientRect();
    if (b.left < w.left || b.right > w.right) wrap.scrollLeft += b.left - w.left - (w.width - b.width) / 2;
  }

  for (const btn of events) {
    const id = btn.dataset.event;
    btn.addEventListener('click', () => select(id));
    // 글상자에 마우스를 올리면 그 가시도 함께 강조
    btn.addEventListener('mouseenter', () => parts(id).forEach((el) => el.classList.add('is-hover')));
    btn.addEventListener('mouseleave', () => parts(id).forEach((el) => el.classList.remove('is-hover')));
  }


  // 주소 끝에 #InitiativeID가 있으면 그 Key Initiative를 연 채로 시작
  const fromHash = decodeURIComponent(location.hash.slice(1));
  if (fromHash) {
    select(fromHash, { scroll: false });
    reveal(fromHash);
  }

  // ───── 관리자 권한: Key Initiative 더하기·지우기·끌어서 옮기기, 소분류 더하기 ─────
  // 엑셀을 고치는 기능이라 로컬 개발 서버(npm run dev)에서만 보이고 동작한다 (html.is-local-edit).
  // 권한 전환은 왼쪽 메뉴 맨 아래 (menu.js, 사이트 전체에 적용: html.is-admin).
  const root = document.documentElement;
  const msgEl = document.querySelector('.bp-msg');
  const say = (text, kind = 'ok') => {
    if (!msgEl) return;
    msgEl.textContent = text;
    msgEl.className = `bp-msg is-${kind}`;
    msgEl.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    msgEl.hidden = false;
  };
  const MSG_KEY = 'bizplan-edit-result';
  const OPEN_KEY = 'bizplan-open-title';
  const NEW_KEY = 'bizplan-new-sub';

  // 고친 뒤 새로 고친 화면: 결과 알림, 열려 있던 Key Initiative 다시 열기(순서가 바뀌면 주소의 번호도 바뀌므로 이름으로 찾음)
  const savedMsg = sessionStorage.getItem(MSG_KEY);
  if (savedMsg) {
    sessionStorage.removeItem(MSG_KEY);
    say(savedMsg, 'ok');
  }
  const openTitle = sessionStorage.getItem(OPEN_KEY);
  if (openTitle !== null) {
    sessionStorage.removeItem(OPEN_KEY);
    const btn = events.find((b) => b.dataset.title === openTitle);
    if (btn) {
      select(btn.dataset.event, { scroll: false });
      reveal(btn.dataset.event);
    } else if (fromHash) {
      history.replaceState(null, '', location.pathname);
      document.querySelectorAll('.plan-panel').forEach((p) => (p.hidden = true));
      events.forEach((b) => b.setAttribute('aria-pressed', 'false'));
      if (hint) hint.hidden = false;
    }
  }
  const justAdded = sessionStorage.getItem(NEW_KEY);
  if (justAdded) {
    sessionStorage.removeItem(NEW_KEY);
    try {
      const { initiative, code } = JSON.parse(justAdded);
      const fish = [...document.querySelectorAll('.ap-fish')].find((f) => f.dataset.initiative === initiative);
      const sub = fish?.querySelector(`.ap-sub[data-code="${CSS.escape(code)}"]`);
      if (sub) {
        sub.classList.add('is-new');
        sub.scrollIntoView({ block: 'nearest', inline: 'center' });
      }
    } catch { /* 무시 */ }
  }
  const admin = document.querySelector('.bp-admin');
  if (!root.classList.contains('is-local-edit') || !admin) return;

  const page = admin.dataset.page;
  const isAdmin = () => root.classList.contains('is-admin');
  const openNow = () => events.find((b) => b.getAttribute('aria-pressed') === 'true')?.dataset.title ?? '';

  // 엑셀을 고치는 요청. 되면 결과를 기억해 두고 새로 고친다
  async function edit(url, payload, keepOpen = openNow()) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ page, ...payload }),
    });
    const data = await res.json().catch(() => null);
    if (!data) throw new Error('관리자 모드는 로컬 개발 서버(npm run dev)에서만 됩니다.');
    if (!data.ok) throw new Error(data.message);
    sessionStorage.setItem(MSG_KEY, data.message);
    sessionStorage.setItem(OPEN_KEY, keepOpen);
    return data;
  }
  const editMaster = (payload, keepOpen) =>
    edit('/__master-plan/edit', payload, keepOpen).then(() => location.reload()).catch((err) => say(err.message, 'error'));

  // 권한은 왼쪽 메뉴 맨 아래에서 바꾼다 (menu.js). 관리자일 때만 Key Initiative를 끌 수 있다
  const syncDrag = () => events.forEach((b) => (b.draggable = isAdmin()));
  syncDrag();
  document.addEventListener('modechange', syncDrag);

  // 작은 입력 창 (Key Initiative 더하기, 소분류 더하기)
  function makeDialog(title, fields, submitText = '더하기') {
    const dialog = document.createElement('dialog');
    dialog.className = 'ap-add-dialog';
    const id = `dlg-${Math.random().toString(36).slice(2, 8)}`;
    dialog.setAttribute('aria-labelledby', id);
    dialog.innerHTML = `
      <form method="dialog">
        <h2 id="${id}">${title}</h2>
        <p class="ap-add-where"></p>
        ${fields}
        <p class="ap-add-msg" role="alert" hidden></p>
        <div class="ap-add-actions">
          <button type="button" value="cancel">취소</button>
          <button type="submit">${submitText}</button>
        </div>
      </form>`;
    document.body.append(dialog);
    const form = dialog.querySelector('form');
    const msg = dialog.querySelector('.ap-add-msg');
    const submit = form.querySelector('button[type="submit"]');
    dialog.querySelector('button[value="cancel"]').addEventListener('click', () => dialog.close());
    const open = (where) => {
      dialog.querySelector('.ap-add-where').textContent = where;
      form.reset();
      msg.hidden = true;
      submit.disabled = false;
      dialog.showModal();
      form.querySelector('input, select')?.focus();
    };
    const onSubmit = (fn) =>
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        submit.disabled = true;
        msg.hidden = true;
        try {
          await fn(form.elements);
          location.reload();
        } catch (err) {
          msg.textContent = err.message || '하지 못했습니다.';
          msg.hidden = false;
          submit.disabled = false;
        }
      });
    return { open, onSubmit, dialog, form, msg };
  }

  // ① Key Initiative 더하기
  const start = Number(admin.dataset.start), end = Number(admin.dataset.end);
  const yearOptions = Array.from({ length: end - start + 1 }, (_, i) => `<option>${start + i}</option>`).join('');
  const addInit = makeDialog('Key Initiative 더하기', `
      <label>연도 <select name="year" required>${yearOptions}</select></label>
      <label>Key Initiative 이름 <input name="title" required maxlength="40" autocomplete="off" placeholder="예: 증류타워 2기"></label>`);
  addInit.onSubmit((f) => edit('/__master-plan/edit', { op: 'add', year: Number(f.year.value), title: f.title.value }, f.title.value.trim()));
  admin.querySelector('.bp-add-initiative').addEventListener('click', () => addInit.open('그 해의 맨 뒤에 들어갑니다. 끌어서 순서를 바꿀 수 있습니다.'));

  // ② Key Initiative 지우기: 상자 오른쪽 위 × (관리자 모드에서만 보임)
  for (const btn of events) {
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'fb-del';
    del.textContent = '×';
    del.title = `"${btn.dataset.title}" 삭제`;
    del.setAttribute('aria-label', `${btn.dataset.title} Key Initiative 삭제`);
    btn.after(del);
    del.addEventListener('click', () => {
      const hasPlan = document.querySelector(`#plan-${CSS.escape(btn.dataset.event)} .ap-fish`);
      const note = hasPlan ? '\n\n이 Key Initiative의 Action Plan 내용도 함께 삭제됩니다.' : '';
      if (!confirm(`"${btn.dataset.title}" (${btn.dataset.year}) Key Initiative를 삭제할까요?${note}\n(이전 엑셀은 data/backups/에 남습니다)`)) return;
      const open = openNow();
      editMaster({ op: 'delete', title: btn.dataset.title, year: Number(btn.dataset.year) }, open === btn.dataset.title ? '' : open);
    });
  }

  // ②-1 Key Initiative 고치기: 상자 오른쪽 아래 설정 버튼(⚙, 관리자 모드에서만 보임) → 이름·연도 고치는 창
  const editInit = makeDialog('Key Initiative 수정', `
      <label>연도 <select name="year" required>${yearOptions}</select></label>
      <label>Key Initiative 이름 <input name="title" required maxlength="40" autocomplete="off"></label>`, '저장');
  let editing = null;
  editInit.onSubmit((f) => {
    const t = f.title.value.trim();
    const open = openNow();
    return edit('/__master-plan/edit', { op: 'edit', title: editing.dataset.title, year: Number(editing.dataset.year), newTitle: t, newYear: Number(f.year.value) },
      open === editing.dataset.title ? t : open);
  });
  for (const btn of events) {
    const gear = document.createElement('button');
    gear.type = 'button';
    gear.className = 'fb-set';
    gear.innerHTML = '<svg viewBox="0 0 24 24" width="11" height="11" aria-hidden="true"><path fill="currentColor" d="M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3h-4l-.4 2.9a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.4 7.4 0 0 0 1.7 1L11 21h4l.4-2.9a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.5L19.4 13zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg>';
    gear.title = `"${btn.dataset.title}" 수정`;
    gear.setAttribute('aria-label', `${btn.dataset.title} Key Initiative 수정`);
    btn.nextElementSibling.after(gear); // × 다음
    gear.addEventListener('click', () => {
      editing = btn;
      editInit.open('이름을 바꾸면 Action Plan의 이름도 함께 바뀝니다. 연도를 바꾸면 그 해의 맨 뒤로 갑니다.');
      const f = document.querySelector('dialog[open] form').elements;
      f.year.value = btn.dataset.year;
      f.title.value = btn.dataset.title;
      f.title.select();
    });
  }

  // × 위치: 상자 오른쪽 위 모서리, 설정 버튼: 오른쪽 아래 모서리 (글꼴을 다 읽은 뒤 상자 크기가 바뀔 수 있어 한 번 더)
  const placeDels = () => {
    for (const btn of events) {
      const del = btn.nextElementSibling;
      const gear = del.nextElementSibling;
      const right = btn.offsetLeft + btn.offsetWidth - 9;
      del.style.left = `${right}px`;
      del.style.top = `${btn.offsetTop - btn.offsetHeight / 2 - 9}px`;
      gear.style.left = `${right}px`;
      gear.style.top = `${btn.offsetTop + btn.offsetHeight / 2 - 9}px`;
    }
  };
  placeDels();
  document.fonts?.ready.then(placeDels);

  // ③ 끌어서 옮기기. 끄는 동안 놓일 자리를 늘 하나 표시하고, 놓으면 (어디서 놓든) 표시된 그대로 옮긴다.
  //    - 백본의 연도 칸 위: 그 연도가 표시됨 → 그 해의 맨 뒤로
  //    - 그 밖(Master Plan 판 안): 가장 가까운 Key Initiative에 앞(왼쪽 선)·뒤(오른쪽 선) 표시
  //      → 그 Key Initiative 앞·뒤로 (연도도 그 Key Initiative의 연도로)
  //    - 지금 자리와 같으면 아무것도 바꾸지 않는다. Master Plan 판 밖에서 놓으면 취소
  let dragging = null;
  let mark = null; // { btn, after } 또는 { zone }
  const board = document.querySelector('.fishbone');
  const clearMarks = () => {
    document.querySelectorAll('.is-drop-before, .is-drop-after, .is-drop').forEach((el) => el.classList.remove('is-drop-before', 'is-drop-after', 'is-drop'));
  };
  const setMark = (m) => {
    clearMarks();
    mark = m;
    if (m?.zone) m.zone.classList.add('is-drop');
    else if (m?.btn) m.btn.classList.add(m.after ? 'is-drop-after' : 'is-drop-before');
  };
  // 마우스에서 가장 가까운 Key Initiative (끌고 있는 것은 빼고)
  const nearest = (x, y) => {
    let best = null, bestD = Infinity;
    for (const b of events) {
      if (b === dragging) continue;
      const r = b.getBoundingClientRect();
      const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      const d = Math.hypot(dx, dy);
      if (d < bestD) { bestD = d; best = b; }
    }
    if (!best) return null;
    const r = best.getBoundingClientRect();
    return { btn: best, after: x > r.left + r.width / 2 };
  };
  // 지금 자리와 같은지: 화면 순서(= 엑셀 순서)에서 바로 옆 Key Initiative의 바로 그 쪽에 놓은 경우
  const samePlace = (m) => {
    if (!m?.btn || m.btn.dataset.year !== dragging.dataset.year) return false;
    const i = events.indexOf(dragging), t = events.indexOf(m.btn);
    return (!m.after && t === i + 1) || (m.after && t === i - 1);
  };
  for (const btn of events) {
    btn.addEventListener('dragstart', (ev) => {
      if (!isAdmin()) return ev.preventDefault();
      dragging = btn;
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', btn.dataset.title);
      btn.classList.add('is-dragging');
      root.classList.add('is-dragging-initiative');
    });
    btn.addEventListener('dragend', () => {
      dragging = null;
      btn.classList.remove('is-dragging');
      root.classList.remove('is-dragging-initiative');
      setMark(null);
    });
  }
  board.addEventListener('dragover', (ev) => {
    if (!dragging) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'move';
    const zone = ev.target.closest?.('.fb-year-zone');
    setMark(zone ? { zone } : nearest(ev.clientX, ev.clientY));
  });
  board.addEventListener('drop', (ev) => {
    if (!dragging || !mark) return;
    ev.preventDefault();
    const moved = dragging, m = mark;
    setMark(null);
    if (samePlace(m)) return;
    const payload = { op: 'move', title: moved.dataset.title, year: Number(moved.dataset.year) };
    if (m.zone) payload.toYear = Number(m.zone.dataset.year);
    else Object.assign(payload, { target: m.btn.dataset.title, after: m.after });
    editMaster(payload);
  });

  // ④ Action Plan Phase 더하기: Key Initiative 제목 옆 "+ Phase" (마지막 Phase의 중분류·소분류를 그대로 복사, Milestone도 함께)
  document.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('.ap-add-phase');
    if (!btn || !isAdmin()) return;
    const n = String(btn.dataset.next).padStart(2, '0');
    const copy = Number(btn.dataset.next) > 1
      ? '\n(바로 앞 Phase의 중분류·소분류를 그대로 가져옵니다. 내용은 비워 둡니다)'
      : '\n(중분류만 만듭니다. 소분류는 + 버튼으로 더하세요)';
    if (!confirm(`"${btn.dataset.initiative}"에 Phase #${n} · Milestone #${n}를 새로 만들까요?${copy}`)) return;
    btn.disabled = true;
    try {
      await edit('/__action-plan/add-phase', { initiative: btn.dataset.initiative }, btn.dataset.initiative);
      location.reload();
    } catch (err) {
      say(err.message, 'error');
      btn.disabled = false;
    }
  });

  // ⑤ Action Plan Phase 지우기: 가장 마지막 Phase 화살표 안에만 ×. Phase #01까지 지우면 "준비 중"
  document.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('.ap-del-phase');
    if (!btn || !isAdmin()) return;
    const fish = btn.closest('.ap-fish');
    const n = btn.dataset.phase;
    const nn = String(n).padStart(2, '0');
    const sel = `[data-phase="${n}"]`;
    const texts = fish.querySelectorAll(`.ap-cell${sel} .ap-text`).length;
    const goal = fish.querySelector(`.ap-stage${sel} .ap-goal-text:not(.is-empty)`) ? 1 : 0;
    const subs = fish.querySelectorAll(`.ap-cell${sel} .ap-sub`).length;
    const lines = [`"${fish.dataset.initiative}"의 Phase #${nn}와 Milestone #${nn}를 삭제할까요?`, `(소분류 ${subs}개${texts + goal ? `, 적어 둔 내용 ${texts + goal}개` : ''} 함께 삭제)`];
    if (n === '1') lines.push('마지막 남은 Phase라서, 지우면 Action Plan은 "준비 중"이 됩니다.');
    lines.push('(이전 엑셀은 data/backups/에 남습니다)');
    if (!confirm(lines.join('\n'))) return;
    btn.disabled = true;
    try {
      await edit('/__action-plan/delete-phase', { initiative: fish.dataset.initiative, phase: Number(n) }, fish.dataset.initiative);
      location.reload();
    } catch (err) {
      say(err.message, 'error');
      btn.disabled = false;
    }
  });

  // ⑥ Action Plan 소분류 더하기: 중분류 아래 + 버튼
  // ⑦ Milestone 입력: Milestone 상자 오른쪽 아래 설정 버튼(⚙, 관리자 모드에서만 보임). 비워서 저장하면 "입력 전"
  const msDlg = makeDialog('Milestone 입력', `
      <label>Phase가 끝날 때 달성할 목표 <textarea name="text" rows="3" maxlength="300" placeholder="예: 시제품 고객 평가 통과"></textarea></label>`, '저장');
  let msTarget = null;
  msDlg.onSubmit((f) => edit('/__action-plan/milestone', { ...msTarget, text: f.text.value }, msTarget.initiative));
  document.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.ap-goal-set');
    if (!btn || !isAdmin()) return;
    const fish = btn.closest('.ap-fish');
    const goal = btn.closest('.ap-goal');
    msTarget = { initiative: fish.dataset.initiative, phase: Number(btn.dataset.phase) };
    msDlg.open(`${msTarget.initiative} · Milestone #${String(msTarget.phase).padStart(2, '0')}`);
    const ta = document.querySelector('dialog[open] textarea[name="text"]');
    const now = goal.querySelector('.ap-goal-text:not(.is-empty)');
    ta.value = now ? now.innerText.trim() : '';
    ta.focus();
  });

  // 소분류 더하기·고치기 창이 함께 쓰는 칸 (상태 이름표 id만 다르게). * = 필수:
  //   소분류*, 설명, 진행 사항 기록(엑셀 "내용" 칸), 진행 관리: 담당자* · 담당자 이메일* / 연락처* · 참여자 / 시작일 · 종료일* / 상태* / 예산/비용
  const REQ = '<span class="ap-req" aria-hidden="true">*</span>';
  const STATUS = [['예정', 'plan'], ['진행중', 'doing'], ['완료', 'done'], ['보류', 'hold'], ['경고', 'warn']];
  const subFields = (id) => `
      <label>소분류 ${REQ}<input name="name" required maxlength="30" autocomplete="off" placeholder="예: 대체 조달처"></label>
      <label>설명 (선택, 마우스를 올리면 보임) <textarea name="desc" rows="2" maxlength="300"></textarea></label>
      <label>진행 사항 기록 <textarea name="text" rows="3" maxlength="1000"></textarea></label>
      <fieldset class="ap-add-track">
        <legend>진행 관리</legend>
        <div class="ap-add-row">
          <label>담당자 ${REQ}<input name="owner" required maxlength="30" autocomplete="off"></label>
          <label>담당자 이메일 ${REQ}<input type="email" name="email" required maxlength="60" autocomplete="off" placeholder="name@example.com"></label>
        </div>
        <div class="ap-add-row">
          <label>연락처 ${REQ}<input type="tel" name="phone" required maxlength="13" autocomplete="off" placeholder="010-0000-0000" pattern="01[016789]-[0-9]{3,4}-[0-9]{4}" title="010-1234-5678처럼 적어 주세요"></label>
          <label>참여자 <input name="members" maxlength="60" autocomplete="off" placeholder="여러 명이면 쉼표로"></label>
        </div>
        <div class="ap-add-row">
          <label>시작일 <input type="date" name="start"></label>
          <label>종료일 ${REQ}<input type="date" name="end" required></label>
        </div>
        <div class="ap-add-status-wrap">
          <span class="ap-add-status-label" id="${id}">상태 ${REQ}</span>
          <div class="ap-add-status" role="radiogroup" aria-labelledby="${id}" aria-required="true">
            ${STATUS.map(([v, k], i) => `<label class="ap-st-opt"><input type="radio" name="status" value="${v}"${i ? '' : ' required'}><span class="st-ico" data-st="${k}" aria-hidden="true"></span>${v}</label>`).join('')}
          </div>
        </div>
        <div class="ap-add-row">
          <label>예산/비용 <input name="budget" maxlength="30" autocomplete="off" placeholder="예: 3억원"></label>
        </div>
      </fieldset>`;
  const subValues = (f) => ({
    name: f.name.value, desc: f.desc.value, text: f.text.value,
    담당자: f.owner.value, '담당자 이메일': f.email.value, 연락처: f.phone.value, 참여자: f.members.value,
    시작일: f.start.value, 종료일: f.end.value, 상태: f.status.value, '예산/비용': f.budget.value,
    role: isAdmin() ? 'admin' : 'user', // 변경 기록에 남길 권한
  });
  // 연락처: 숫자만 적어도 010-1234-5678 꼴로
  document.addEventListener('input', (ev) => {
    if (ev.target.name !== 'phone' || !ev.target.closest('.ap-add-dialog')) return;
    const d = ev.target.value.replace(/\D/g, '').slice(0, 11);
    ev.target.value = d.length < 4 ? d : d.length < 8 ? `${d.slice(0, 3)}-${d.slice(3)}` : `${d.slice(0, 3)}-${d.slice(3, d.length - 4)}-${d.slice(-4)}`;
  });

  const addSub = makeDialog('소분류 및 진행 관리사항 작성하기', subFields('ap-st-label'));
  let target = null;
  addSub.onSubmit(async (f) => {
    const data = await edit('/__action-plan/add-sub', { ...target, ...subValues(f) }, target.initiative);
    sessionStorage.setItem(NEW_KEY, JSON.stringify({ initiative: target.initiative, code: data.code }));
  });

  // 소분류(진행 관리 상자·회색 글씨 모두)를 누르면 편집 창 "진행 사항 관리" (일반·관리자 모두). 기호(P1-5)는 그대로, 비운 칸은 엑셀에서도 지운다.
  // 삭제 버튼은 관리자 모드에서만 보인다. 맨 아래 = 이 소분류의 변경 기록 (읽기 전용, 엑셀 "변경 기록" 시트)
  const editSub = makeDialog('진행 사항 관리', subFields('ap-st-label-edit'), '저장');
  let editTarget = null;
  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'ap-sub-del';
  delBtn.textContent = '삭제';
  editSub.form.querySelector('.ap-add-actions').prepend(delBtn);
  const logBox = document.createElement('section');
  logBox.className = 'ap-sub-log';
  logBox.setAttribute('aria-labelledby', 'ap-sub-log-title');
  logBox.innerHTML = '<h3 id="ap-sub-log-title">변경 기록</h3><div class="ap-sub-log-body" role="log" tabindex="0" aria-readonly="true"></div>';
  editSub.form.append(logBox);
  const logBody = logBox.querySelector('.ap-sub-log-body');
  const escHtml = (v) => String(v ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  async function loadLog(t) {
    logBody.innerHTML = '<p class="ap-sub-log-empty">불러오는 중…</p>';
    try {
      const res = await fetch('/__action-plan/sub-log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page, ...t }) });
      const data = await res.json();
      if (t !== editTarget) return; // 그 사이 다른 소분류를 열었으면 버림
      if (!data.ok) throw new Error(data.message);
      logBody.innerHTML = data.log.length
        ? `<ol>${data.log.map((e) => `<li><span class="ap-sub-log-meta">${escHtml(e.time)} · ${escHtml(e.action)}${e.role ? ` · ${escHtml(e.role)}` : ''}</span><span class="ap-sub-log-detail">${escHtml(e.detail).replace(/\n/g, '<br>')}</span></li>`).join('')}</ol>`
        : '<p class="ap-sub-log-empty">아직 기록이 없습니다. (이 창에서 저장할 때부터 기록됩니다)</p>';
    } catch (err) {
      logBody.innerHTML = `<p class="ap-sub-log-empty">기록을 읽지 못했습니다: ${escHtml(err.message)}</p>`;
    }
  }
  delBtn.addEventListener('click', async () => {
    if (!isAdmin()) return;
    const label = `${editTarget.code} ${editSub.form.elements.name.defaultValue || ''}`.trim();
    if (!confirm(`"${label}"을(를) 삭제할까요?\n(설명·진행 사항 기록·진행 관리도 함께 지웁니다. 이전 엑셀은 data/backups/에 남습니다)`)) return;
    delBtn.disabled = true;
    try {
      await edit('/__action-plan/delete-sub', { ...editTarget, role: 'admin' }, editTarget.initiative);
      location.reload();
    } catch (err) {
      editSub.msg.textContent = err.message || '지우지 못했습니다.';
      editSub.msg.hidden = false;
      delBtn.disabled = false;
    }
  });
  editSub.onSubmit(async (f) => {
    const data = await edit('/__action-plan/edit-sub', { ...editTarget, ...subValues(f) }, editTarget.initiative);
    sessionStorage.setItem(NEW_KEY, JSON.stringify({ initiative: editTarget.initiative, code: data.code }));
  });
  function openEditSub(sub) {
    let d;
    try { d = JSON.parse(sub.dataset.info); } catch { return; }
    const fish = sub.closest('.ap-fish');
    editTarget = { initiative: fish.dataset.initiative, phase: Number(d.phase), code: d.code };
    editSub.open(`${editTarget.initiative} · Phase #${d.phase} · ${d.cat} · ${d.code}`);
    const f = editSub.form.elements;
    f.name.value = f.name.defaultValue = d.name ?? '';
    delBtn.hidden = !isAdmin();
    delBtn.disabled = false;
    f.desc.value = d.desc ?? '';
    f.text.value = d.text ?? '';
    f.owner.value = d['담당자'] ?? '';
    f.email.value = d['담당자 이메일'] ?? '';
    f.phone.value = d['연락처'] ?? '';
    f.members.value = d['참여자'] ?? '';
    f.budget.value = d['예산/비용'] ?? '';
    f.start.value = d['시작일'] ?? '';
    f.end.value = d['종료일'] ?? '';
    f.status.value = d['상태'] ?? '';
    f.name.focus();
    loadLog(editTarget);
  }
  document.addEventListener('click', (ev) => {
    const sub = ev.target.closest('.ap-sub[data-info]');
    if (sub) openEditSub(sub);
  });
  document.addEventListener('keydown', (ev) => {
    const sub = ev.target.closest?.('.ap-sub[data-info]');
    if (sub && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); openEditSub(sub); }
  });
  document.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.ap-add');
    if (!btn) return; // 진행 사항 관리 만들기: 일반·관리자 모두
    const fish = btn.closest('.ap-fish');
    target = { initiative: fish.dataset.initiative, phase: Number(btn.dataset.phase), cat: btn.dataset.cat };
    addSub.open(`${target.initiative} · Phase #${String(target.phase).padStart(2, '0')} · ${btn.dataset.label}`);
  });
})();

// ⑧ 소분류 · 진행 관리 상자를 누르면 모달 창에 자세히 보여 준다 (읽기 전용).
//    엑셀을 고칠 수 없는 화면(빌드한 사이트)에서만. 로컬 개발 서버에서는 일반·관리자 모두 ⑥의 편집 창
(() => {
  const editable = () => document.documentElement.classList.contains('is-local-edit');
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  let dialog = null;
  function show(card) {
    let d;
    try { d = JSON.parse(card.dataset.info); } catch { return; }
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.className = 'ap-add-dialog ap-info-dialog';
      dialog.setAttribute('aria-labelledby', 'ap-info-title');
      document.body.append(dialog);
      dialog.addEventListener('click', (ev) => { if (ev.target === dialog || ev.target.closest('[data-close]')) dialog.close(); });
    }
    const fish = card.closest('.ap-fish');
    const row = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : '');
    const status = d['상태'] ? `<span class="ap-info-status">${d.st ? `<span class="st-ico" data-st="${esc(d.st)}" aria-hidden="true"></span>` : ''}${esc(d['상태'])}</span>` : '';
    const period = d['시작일'] || d['종료일'] ? `${esc(d['시작일'] || '—')} ~ ${esc(d['종료일'] || '—')}` : '';
    dialog.innerHTML = `
      <h2 id="ap-info-title">${esc(d.name)}</h2>
      <p class="ap-add-where">${esc(fish?.dataset.initiative ?? '')} · Phase #${esc(d.phase)} · ${esc(d.cat)} · ${esc(d.code)}</p>
      <dl class="ap-info">
        ${row('설명', esc(d.desc))}
        ${row('담당자', esc(d['담당자']))}
        ${row('담당자 이메일', esc(d['담당자 이메일']))}
        ${row('연락처', esc(d['연락처']))}
        ${row('참여자', esc(d['참여자']))}
        ${row('기간', period)}
        ${row('상태', status)}
        ${row('예산/비용', esc(d['예산/비용']))}
        ${row('진행 사항 기록', esc(d.text).replace(/\n/g, '<br>'))}
      </dl>
      <div class="ap-add-actions"><button type="button" data-close>닫기</button></div>`;
    dialog.showModal();
    dialog.querySelector('[data-close]').focus();
  }
  document.addEventListener('click', (ev) => {
    const card = ev.target.closest('.ap-card[data-info]');
    if (card && !editable()) show(card);
  });
  document.addEventListener('keydown', (ev) => {
    const card = ev.target.closest?.('.ap-card[data-info]');
    if (card && !editable() && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); show(card); }
  });
})();
