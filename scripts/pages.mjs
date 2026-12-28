// 페이지별 본문 만들기. data/pages/<페이지ID>.json 을 읽고, "페이지" 표의 "유형"에 맞는 양식으로 그린다.
// 새 유형을 추가하려면 아래 RENDERERS에 함수를 하나 더한다.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, PAGES_DATA, ASSETS, escapeHtml, readSheet, readJson } from './lib.mjs';

// 칸 안 줄바꿈(\n)을 화면 줄바꿈으로
const multiline = (s) => escapeHtml(s).replace(/\n/g, '<br>');

export async function renderPageContent(id, ctx = {}) {
  const file = path.join(PAGES_DATA, `${id}.json`);
  if (!fs.existsSync(file)) return null;
  const label = `pages/${id}.json`;
  const wb = readJson(file, label);
  const info = Object.fromEntries(
    readSheet(wb, '페이지', ['항목', '값'], label).map((r) => [r['항목'], r['값']])
  );
  const type = info['유형'];
  const render = RENDERERS[type];
  if (!render) {
    throw new Error(`${label} "페이지" 표: 유형 "${type}"을 모릅니다. 쓸 수 있는 유형: ${Object.keys(RENDERERS).join(', ')}`);
  }
  return render(wb, info, label, { ...ctx, id });
}

// 저장 도우미: 바꾸기 전 파일을 data/backups/에 남기고, 새 내용은 임시 파일에 쓴 뒤 한 번에 바꾼다
function backupFile(file, name) {
  if (!fs.existsSync(file)) return;
  const backups = path.join(DATA, 'backups');
  fs.mkdirSync(backups, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  fs.copyFileSync(file, path.join(backups, `${name}-${stamp}.json`));
}
function writeJsonFile(file, db) {
  const lines = Object.entries(db).map(([name, rows]) =>
    `  ${JSON.stringify(name)}: [${rows.length ? '\n' + rows.map((r) => '    ' + JSON.stringify(r)).join(',\n') + '\n  ' : ''}]`);
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, '{\n' + lines.join(',\n') + '\n}\n');
  fs.renameSync(tmp, file);
}

// 준비 중 영역: 제목 + Coming Soon 그림
const pendingSection = (title, key) => `
        <section class="home-section" aria-labelledby="home-${key}">
          <h2 class="section-title" id="home-${key}">${escapeHtml(title)}</h2>
          <div class="pending-box">
            <img src="assets/images/coming-soon.svg" alt="Coming Soon — Content is being prepared. In progress.">
          </div>
        </section>`;

// ───── 사업(business) 유형: Biz Plan 그림 + Action 보드(칸반) (2026-12-14) ─────
// Biz Plan 그림은 Action 보드를 그대로 그린다: 등뼈 위 원 하나 = 보드의 열 하나(2029년·2032년·2036년).
// 열 안에는 "제품"(등뼈에 붙는 큰 가시)을 만들 수 있고, Action은 그 제품 가시에 붙는 잔가시가 된다.
// 제품 없이 열에 바로 놓인 Action(예전 카드)은 등뼈에 짧은 가지로 붙는다.
// 파일: data/pages/<페이지ID>.json
//   "칸반열" 표: 순서 | 열            — Action 보드의 열(왼쪽부터) = 등뼈의 원(왼쪽부터)
//   "제품" 표:   열 | 제품            — (없어도 됨) 한 줄 = 제품 하나. 같은 열 안에서 줄 순서 = 등뼈의 왼쪽→오른쪽(위·아래 번갈아)
//   "칸반" 표:   열 | 제품 | 카드     — 한 줄 = Action 하나. 제품 칸이 비어 있으면 열에 바로 붙는 Action
const BORDER_NAMES = { 붉은색: 'red', 파란색: 'blue', 회색: 'gray' }; // 칸반 표 "테두리" 칸의 값 → 화면용 이름
const BADGE = { red: '전', blue: '사', gray: '관' }; // 테두리 색을 고르면 Action 좌측 상단에 원 안의 글자로도 표시한다
const detailAttr = (t) => escapeHtml(t).replace(/\n/g, '&#10;'); // Action 상세 내용을 속성에 넣을 때 줄바꿈을 지킨다
const BZ = { MAX_DETAIL: 2000, MAX_CARD: 80, MAX_CARDS: 300, MAX_PROD: 30, MAX_PRODS: 60, SHOW: 13, BAR: 28, BONE: 90, STEP: 110, BOX_H: 38, SUB_H: 32, ROW: 46, PAD: 56, PER_ROW: 12, COLORS: ['#2f5597', '#0F9D8A', '#7C5CD6'],
  PROD_COLORS: ['#2f5597', '#0F9D8A', '#7C5CD6', '#E07B39', '#C2417C', '#3A9BD5', '#8A9A1F', '#B8453B'] }; // PROD_COLORS: 페이지에 "제품색: 제품별"이 있으면 제품마다(페이지 안 순서대로) 다른 색

function readBusiness(wb, label) {
  const errors = [];
  const cols = readSheet(wb, '칸반열', ['순서', '열'], label)
    .map((r) => ({ name: r['열'], order: Number(r['순서']), row: r._row }))
    .sort((a, b) => a.order - b.order);
  for (const c of cols) if (!Number.isFinite(c.order) || !c.name) errors.push(`${label} "칸반열" 표 ${c.row}번째 줄: 순서(숫자)와 열 이름을 적어 주세요.`);
  if (!cols.length) errors.push(`${label} "칸반열" 표에 열이 하나도 없습니다.`);
  if (new Set(cols.map((c) => c.name)).size !== cols.length) errors.push(`${label} "칸반열" 표: 같은 열 이름이 두 번 있습니다.`);
  const products = [];
  if (Array.isArray(wb['제품'])) {
    for (const r of readSheet(wb, '제품', ['열', '제품'], label)) {
      const where = `${label} "제품" 표 ${r._row}번째 줄`;
      if (!cols.some((c) => c.name === r['열'])) { errors.push(`${where}: 열 "${r['열']}"이(가) "칸반열" 표에 없습니다.`); continue; }
      if (!r['제품']) { errors.push(`${where}: 제품 이름이 비어 있습니다.`); continue; }
      if (products.some((p) => p.col === r['열'] && p.name === r['제품'])) { errors.push(`${where}: 같은 열에 제품 "${r['제품']}"이(가) 두 번 있습니다.`); continue; }
      const pbs = String(r['테두리'] ?? '').split(/[,\s]+/).filter(Boolean); // 담당은 쉼표로 3개까지 (적은 순서대로 표시)
      if (pbs.some((x) => !BORDER_NAMES[x]) || pbs.length > 3 || new Set(pbs).size !== pbs.length) { errors.push(`${where}: 담당(테두리)은 붉은색·파란색·회색 중 서로 다른 것을 3개까지, 쉼표로 적어 주세요.`); continue; }
      products.push({ col: r['열'], name: r['제품'], detail: r['설명'] ?? '', border: pbs.map((x) => BORDER_NAMES[x]).join(' '), important: r['중요'] === '예' });
    }
  }
  const cards = [];
  for (const r of readSheet(wb, '칸반', ['열', '카드'], label)) {
    const where = `${label} "칸반" 표 ${r._row}번째 줄`;
    if (!cols.some((c) => c.name === r['열'])) { errors.push(`${where}: 열 "${r['열']}"이(가) "칸반열" 표에 없습니다.`); continue; }
    if (!r['카드']) { errors.push(`${where}: 카드 내용이 비어 있습니다.`); continue; }
    const product = r['제품'] ?? '';
    if (product && !products.some((p) => p.col === r['열'] && p.name === product)) { errors.push(`${where}: 제품 "${product}"이(가) "제품" 표에 없습니다.`); continue; }
    const bname = r['테두리'] ?? '';
    if (bname && !BORDER_NAMES[bname]) { errors.push(`${where}: 테두리는 붉은색·파란색·회색 중 하나여야 합니다.`); continue; }
    cards.push({ col: r['열'], product, text: r['카드'], detail: r['설명'] ?? '', border: BORDER_NAMES[bname] ?? '' });
  }
  if (errors.length) throw new Error('데이터에 문제가 있습니다.\n  - ' + errors.join('\n  - '));
  products.forEach((p, i) => { p.no = i + 1; }); // Mission 순서 번호 (파일 안 순서)
  return { cols: cols.map((c) => c.name), cards, products };
}

// Biz Plan 그림(SVG): 가로 화살표 등뼈, 열마다 원 + 위에 열 이름.
// 제품 = 등뼈에서 비스듬히 뻗은 큰 가시(끝에 제품 이름), Action = 그 가시에서 왼쪽으로 갈라진 잔가시 끝의 글상자
// 제품 없는 Action = 등뼈에 바로 붙는 짧은 가지 끝의 글상자
// 긴 등뼈를 Mission PER_ROW개씩 나눠 위에서 아래로 쌓는다. 모든 줄의 등뼈 길이를 가장 긴 줄에 맞춘다
function bzRows(cols, cards, products, byProduct, alt, labelIn, noCircle, noLabel, endLabel) {
  // 열이 여럿이면 열 하나가 한 줄, 열이 하나면 Mission PER_ROW개가 한 줄
  const chunks = [];
  if (cols.length > 1) cols.forEach((col, ci) => chunks.push({ cols: [col], ci, cards: cards.filter((c) => c.col === col), products: products.filter((p) => p.col === col) }));
  else for (let i = 0, per = Math.max(BZ.PER_ROW, Math.ceil(products.length / 2)); i < products.length; i += per) { // 등뼈는 최대 2줄: Mission이 많아지면 줄마다 더 담는다
    const list = products.slice(i, i + per);
    const names = new Set(list.map((p) => p.name));
    chunks.push({ cols, ci: 0, products: list, cards: cards.filter((c) => (c.product ? names.has(c.product) : i === 0)) });
  }
  const draw = (k, minEnd) => bzFishbone(k.cols, k.cards, k.products, byProduct, alt, labelIn, noCircle, noLabel, { minEnd, ci: k.ci, all: products, endLabel: k === chunks.at(-1) ? endLabel : '' });
  const minEnd = Math.max(...chunks.map((k) => draw(k, 0).endX));
  const rows = chunks.map((k) => draw(k, minEnd));
  const W = Math.max(...rows.map((r) => r.W));
  // 구분선을 긋는 그림은 선과 위·아래 상자 사이를 화면(1280×800)에서 25px 이상 띄운다 (그림이 화면에 맞춰 줄어드는 만큼 넉넉히)
  const gap = cols.length === 1 ? 80 : 12;
  let y = 0;
  const body = rows.map((r, i) => {
    const g = `<g transform="translate(0 ${y})">${(i ? r.parts.slice(1) : r.parts).join('\n              ')}</g>`;
    // 열이 하나인 그림(1년 전략)은 위·아래 줄 사이에 가로 구분선을 긋는다
    const sep = i && cols.length === 1 ? `<line x1="10" y1="${y - gap / 2}" x2="${W - 10}" y2="${y - gap / 2}" class="bz-row-sep"/>` : '';
    y += r.H + gap;
    return sep + g;
  }).join('\n              ');
  const H = y - gap;
  return `<div class="bz-fish-wrap" aria-label="Biz Plan">
            <svg class="bz-fish" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="group" aria-label="${escapeHtml(`Biz Plan: Mission ${products.length}개, Action ${cards.length}개`)}">
              ${body}
            </svg>
          </div>`;
}

// 휴대폰 안내 문구: 피시본 그림 대신 목록으로 보여 준다는 설명 (휴대폰에서만 보인다. 피시본이 있는 페이지마다 넣는다)
const BZ_MOBILE_GUIDE = '<p class="bz-mguide">휴대폰에서는 피시본 다이어그램 대신 Mission 목록으로 보여 드립니다. 피시본 그림은 PC 화면에서 볼 수 있습니다.</p>';

// 휴대폰용 Mission 목록: 열(연도 등)마다 번호·이름·담당 표시(사·전·관)를 세로로 쌓는다. 피시본은 휴대폰에서 숨긴다 (CSS). 누르면 내용 창이 열린다 (menu.js)
function bzMobileList(cols, products, hideColName = false, withGuide = false) {
  const groups = cols.map((c) => ({ c, ps: products.filter((p) => p.col === c) })).filter((g) => g.ps.length);
  const guide = withGuide ? BZ_MOBILE_GUIDE : '';
  if (!groups.length) return withGuide ? `${guide}<p class="bz-mempty">등록된 Mission이 없습니다.</p>` : '';
  return `${guide}<div class="bz-mlist" aria-label="Mission 목록">${groups.map((g) => `
            <section class="bz-mgroup">
              ${hideColName ? '' : `<h3 class="bz-mhead">${escapeHtml(g.c)}</h3>`}
              <ol class="bz-mol">${g.ps.map((p) => `<li class="bz-mitem" tabindex="0" role="button" data-title="${escapeHtml(p.no + '. ' + p.name)}" data-detail="${detailAttr(p.detail)}"${p.important ? ' data-important="1"' : ''}><span class="bz-mno">${p.no}</span><span class="bz-mname">${escapeHtml(p.name)}</span>${String(p.detail || '').trim() ? '<span class="bz-mmore" title="작성된 내용이 있습니다">내용</span>' : ''}<span class="bz-mbadges">${String(p.border || '').split(' ').filter((v) => BADGE[v]).map((v) => `<i data-b="${v}">${BADGE[v]}</i>`).join('')}</span></li>`).join('')}</ol>
            </section>`).join('')}</div>`;
}

function bzFishbone(cols, cards, products = [], byProduct = false, alt = false, labelIn = false, noCircle = false, noLabel = false, row = null, endLabel = '', single = false) {
  // 열이 하나뿐이고 열 이름이 없으면, Mission이 많을 때 여러 줄의 등뼈로 접어 그림과 글씨를 크게 유지한다
  if (!row && !single && (cols.length > 1 || (noLabel && products.length > BZ.PER_ROW))) return bzRows(cols, cards, products, byProduct, alt, labelIn, noCircle, noLabel, endLabel);
  const onRight = (k) => alt && k % 2 === 1; // 잔가시 번갈아: 짝수 번째는 왼쪽, 홀수 번째는 오른쪽
  const plain = byProduct === 'plain'; // 제품색: 없음 → 색 없이 연한 회청색 상자에 어두운 글자
  const prodColor = (p, fallback) => (plain ? '#e8edf3' : byProduct ? BZ.PROD_COLORS[products.indexOf(p) % BZ.PROD_COLORS.length] : fallback);
  const esc = escapeHtml;
  const badge = (b, x, y) => String(b || '').split(' ').filter((v) => BADGE[v]).slice(0, 3).map((v, i) => `<g class="bz-badge" data-border="${v}"><circle cx="${x + i * 24}" cy="${y}" r="11"/><text x="${x + i * 24}" y="${y}" text-anchor="middle" dominant-baseline="central">${BADGE[v]}</text></g>`).join('');
  const boxW = (t) => Math.max(...wrapName(t).map((l) => [...l].length)) * 17 + 30;
  const boxH = (t) => BZ.BOX_H + (wrapName(t).length - 1) * LINE_H;
  const subLines = (t) => wrapName(t, 13);
  const SUB_LH = 20;
  const subW = (t) => Math.max(...subLines(t).map((l) => [...l].length)) * 16 + 26;
  const subH = (t) => BZ.SUB_H + (subLines(t).length - 1) * SUB_LH;
  // Action 상자는 누르면 상세 내용 창이 열린다 (assets/js/menu.js)
  const openAttr = (c) => ` tabindex="0" role="button" data-title="${esc(c.text)}" data-detail="${detailAttr(c.detail)}"`;
  // Mission 이름은 "…"로 줄이지 않고 여러 줄로 나눠 쓴다 (한 줄 12자 안팎, 띄어쓰기에서 먼저 끊는다)
  const wrapName = (t, max = noSub ? 8 : 12) => { // Mission 페이지는 상자를 좁고 높게: 한 줄 8자 안팎
    const lines = [];
    let cur = '';
    for (const word of t.split(/\s+/).filter(Boolean)) {
      let w = [...word];
      while (w.length > max) { if (cur) { lines.push(cur); cur = ''; } lines.push(w.slice(0, max).join('')); w = w.slice(max); }
      const rest = w.join('');
      if (!cur) cur = rest;
      else if ([...cur].length + 1 + w.length <= max) cur += ' ' + rest;
      else { lines.push(cur); cur = rest; }
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [t];
  };
  const LINE_H = 22;
  const shownName = (p) => (noSub ? `${p.no}. ${p.name}` : p.name); // Mission 내용 창 제목에는 순서 번호를 앞에 붙인다
  const allActs = (p) => cards.filter((c) => c.col === p.col && c.product === p.name);
  const noSub = alt === 'none'; // 잔가시: 없음 → Action을 그리지 않고, Mission 상자를 누르면 그 Mission의 내용을 창으로 보여 준다
  // Mission 상자 왼쪽 안쪽의 순서 번호 칸 (사용자 선택 F안 "세로선 구분")
  const NO_W = noSub ? 30 : 0;
  const numberCell = (n, x, y, h) => `<g class="bz-no"><line x1="${x + NO_W + 4}" y1="${y + 9}" x2="${x + NO_W + 4}" y2="${y + h - 9}"/><text x="${x + NO_W / 2 + 4}" y="${y + h / 2}" text-anchor="middle" dominant-baseline="central">${n}</text></g>`;
  // Mission 페이지(잔가시: 없음)는 모든 상자를 가장 큰 이름에 맞춘 같은 크기로 그린다 (한글 17, 그 밖의 글자는 10 너비로 어림)
  const textW = (l) => [...l].reduce((w, ch) => w + (/[ㄱ-힝]/.test(ch) ? 17 : 10), 0);
  const sized = noSub ? (row?.all ?? products).map((p) => wrapName(p.name)) : [];
  const sameW = sized.length ? Math.max(...sized.flat().map(textW)) + NO_W + 56 : 0;
  const sameH = sized.length ? BZ.BOX_H + 16 + (Math.max(...sized.map((ls) => ls.length)) - 1) * LINE_H : 0; // +16: 높이를 더 키운다
  const labelH = (p) => sameH || BZ.BOX_H + (wrapName(p.name).length - 1) * LINE_H;
  const actsOf = (p) => (noSub ? [] : allActs(p));
  const prodAttr = (p) => (noSub ? ` tabindex="0" role="button" data-title="${esc(shownName(p))}" data-detail="${detailAttr(p.detail)}"` : '') + (p.important ? ' data-important="1"' : ''); // 중요 Mission은 안쪽을 옅은 붉은색으로
  // 내용이 적힌 Mission은 상자 오른쪽 아래에 표시한다
  const note = (x, y) => `<g class="bz-note"><title>내용 있음</title><circle cx="${x}" cy="${y}" r="10"/><path d="M${x - 5} ${y - 4}h10M${x - 5} ${y}h10M${x - 5} ${y + 4}h6"/></g>`;
  const subExtra = Math.max(0, ...cards.map((c) => (subLines(c.text).length - 1) * SUB_LH));
  const step = (alt ? 38 : BZ.ROW) + subExtra; // 번갈아면 왼쪽·오른쪽이 같은 높이에 나란히 서지 않고, 순서대로 한 칸씩 위로 붙는다
  const prodLen = (n) => Math.max(BZ.BONE, 60 + n * step);
  const maxLb = Math.max(BZ.BONE, ...products.map((p) => prodLen(actsOf(p).length)));
  const maxLabelH = Math.max(BZ.BOX_H, ...products.map(labelH), ...cards.filter((c) => !c.product).map((c) => boxH(c.text)));
  const spineY = 8 + maxLabelH + maxLb + BZ.BAR + 6;
  const H = spineY * 2;
  const bandTop = spineY - BZ.BAR, bandBot = spineY + BZ.BAR;
  const segs = [];
  let x = BZ.PAD;
  for (const col of cols) {
    const items = [
      ...cards.filter((c) => c.col === col && !c.product).map((c) => ({ kind: 'card', c })),
      ...products.filter((p) => p.col === col).map((p) => ({ kind: 'prod', p, acts: actsOf(p) })),
    ];
    let lastBx = x - 40; // 앞 가시의 위치: 다음 가시는 위·아래 번갈아 이보다 오른쪽에 붙어 지그재그가 된다
    const cur = [x + 30, x + 30]; // 위·아래 줄에서 다음 가시가 놓일 수 있는 가장 왼쪽 자리
    items.forEach((it, i) => {
      it.lane = noSub ? (i < (cols.length === 1 ? Math.max(6, Math.ceil(items.length / 2)) : Math.ceil(items.length / 2)) ? 0 : 1) : i % 2; // 0 = 위, 1 = 아래 (잔가시 없음: 등뼈 위를 먼저 다 채우고 아래를 채운다. 열이 하나면 위 6개를 채운 뒤 아래 6개)
      let L, R;
      if (it.kind === 'card') {
        const w = boxW(it.c.text);
        L = w / 2 + 22; R = Math.max(0, w / 2 - 22);
      } else {
        it.Lb = prodLen(it.acts.length);
        it.shift = noSub ? 0 : it.Lb * 0.3; // 잔가시 없음(Mission만): 등뼈에 붙는 선은 사선이 아니라 반듯한 직선
        it.nameLines = wrapName(it.p.name);
        it.labelH = labelH(it.p);
        it.labelW = sameW || Math.max(...it.nameLines.map((l) => [...l].length)) * 17 + 38 + NO_W;
        const subMax = Math.max(0, ...it.acts.filter((a, k) => !onRight(k)).map((a) => subW(a.text)));
        const subMaxR = Math.max(0, ...it.acts.filter((a, k) => onRight(k)).map((a) => subW(a.text)));
        L = Math.max(it.labelW / 2 + it.shift, subMax + 14 + it.shift);
        R = Math.max(0, it.labelW / 2 - it.shift, subMaxR ? subMaxR + 14 : 0);
      }
      it.bx = Math.max(cur[it.lane] + L, noSub ? 0 : lastBx + BZ.STEP);
      lastBx = it.bx;
      cur[it.lane] = it.bx + R + 16;
    });
    const circle = Math.max(cur[0], cur[1] + 0, x + 200) + (items.length ? 14 : 0);
    const w = circle + 40 - x;
    segs.push({ col, items, start: x, w, circle });
    x += w;
  }
  const endX = Math.max(x + 130, row?.minEnd ?? 0); // 등뼈 끝 (마지막 원에서 길게 뻗음)
  const W = endX + 24;
  // 네오모피즘: 바탕과 같은 색 위에 밝은 그림자(왼쪽 위)와 어두운 그림자(오른쪽 아래)로 도드라지게 한다
  const parts = [`<defs>
                <filter id="bz-neu" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="3" dy="3" stdDeviation="3" flood-color="#9fb0c8" flood-opacity="0.7" result="a"/><feDropShadow in="SourceGraphic" dx="-3" dy="-3" stdDeviation="3" flood-color="#ffffff" flood-opacity="0.95" result="b"/><feMerge><feMergeNode in="a"/><feMergeNode in="b"/></feMerge></filter>
              </defs>`];
  // 등뼈는 한 덩어리 윤곽선 하나로 그린다 (사용자 선택 "쉐브론 꼬리", 2026-12-14): 몸통과 같은 굵기로 끝이 뾰족하게 모이고, 왼쪽 끝은 ‘<’ 모양으로 파인다. 모서리는 둥글게
  const NOTCH = 18, TIP = 52, x0 = 10, hx = endX - TIP;
  parts.push(`<path d="M${x0} ${bandTop} H${hx} L${endX} ${spineY} L${hx} ${bandBot} H${x0} L${x0 + NOTCH} ${spineY} Z" class="bz-spine" filter="url(#bz-neu)"/>`);
  segs.forEach((s, si) => {
    const color = BZ.COLORS[(row ? row.ci : si) % BZ.COLORS.length];
    if (!noCircle) parts.push(`<circle cx="${s.circle}" cy="${spineY}" r="14" class="bz-circle"/><circle cx="${s.circle}" cy="${spineY}" r="5" fill="${color}"/>`);
    // "2029년(매출 1,000억원)" → 연도 / (매출 …) 두 줄
    const m = /^(.*?)\s*(\(.*\))$/.exec(s.col);
    const lines = m && m[1] ? [m[1], m[2]] : [s.col];
    if (noLabel) { /* 열 이름 없음 */ } else if (labelIn) { // 열 이름을 등뼈 안, 앞의 원과 이 원 사이 가운데에 한 줄로 (첫 열은 등뼈 왼쪽 끝과 이 원 사이)
      parts.push(`<text x="${noCircle && segs.length === 1 ? (x0 + NOTCH + hx) / 2 : ((si ? segs[si - 1].circle : x0 + NOTCH) + s.circle) / 2}" y="${spineY}" class="bz-col" text-anchor="middle" dominant-baseline="central">${esc(s.col)}</text>`);
    } else lines.forEach((ln, k) => {
      parts.push(`<text x="${s.circle}" y="${bandTop - 14 - (lines.length - 1 - k) * 23}" class="bz-col" text-anchor="middle">${esc(ln)}</text>`);
    });
    s.items.forEach((it) => {
      const up = it.lane === 0;
      const dir = up ? -1 : 1;
      const edge = up ? bandTop : bandBot;
      const bx = it.bx;
      if (it.kind === 'card') {
        const ex = bx - 22; // 가지 끝(바깥쪽, 왼쪽으로 비스듬히)
        const ey = edge + dir * BZ.BONE;
        const w = boxW(it.c.text);
        const h = boxH(it.c.text), ls = wrapName(it.c.text);
        const boxY = up ? ey - h : ey;
        parts.push(`<g class="bz-card"${openAttr(it.c)}><title>${esc(`${it.c.col} · ${it.c.text}`)}</title><line x1="${bx}" y1="${edge}" x2="${ex}" y2="${ey}" class="bz-bone"/><rect x="${ex - w / 2}" y="${boxY}" width="${w}" height="${h}" rx="${BZ.BOX_H / 2}" class="bz-box" filter="url(#bz-neu)"/>${ls.map((ln, k) => `<text x="${ex}" y="${boxY + h / 2 - (ls.length - 1) * LINE_H / 2 + k * LINE_H}" class="bz-box-text" text-anchor="middle" dominant-baseline="central">${esc(ln)}</text>`).join('')}</g>`);
        return;
      }
      const ex = bx - it.shift, ey = edge + dir * it.Lb;
      const boxY = up ? ey - it.labelH : ey;
      const g = [`<title>${esc(noSub ? it.p.name : `${it.p.col} · ${it.p.name} (Action ${allActs(it.p).length}개)`)}</title>`,
        `<line x1="${bx}" y1="${edge}" x2="${ex}" y2="${ey}" class="bz-pbone"/>`];
      it.acts.forEach((a, k) => {
        const hh = subH(it.acts[k].text); const d = 20 + hh / 2 + (alt ? it.acts.length - 1 - k : k) * step; // 등뼈에 가장 가까운 Action도 상자 끝이 등뼈에서 20px 이상 떨어진다 // 번갈아면 보드에서 위에 있는(우선순위 높은) Action일수록 등뼈에서 멀리
        const yy = edge + dir * d;
        const xb = bx + (ex - bx) * (d / it.Lb); // 큰 가시 위의 이 잔가시 자리
        const w = subW(a.text), h = subH(a.text), sl = subLines(a.text);
        const sg = onRight(k) ? 1 : -1; // 잔가시가 뻗는 쪽
        const rx = sg > 0 ? xb + 14 : xb - 14 - w;
        g.push(`<g class="bz-card"${it.p.border ? ` data-border="${it.p.border}"` : ''}${openAttr(a)}><title>${esc(`${a.col} · ${it.p.name} · ${a.text}`)}</title><line x1="${xb}" y1="${yy}" x2="${xb + sg * 14}" y2="${yy}" class="bz-bone"/><rect x="${rx}" y="${yy - h / 2}" width="${w}" height="${h}" rx="${BZ.SUB_H / 2}" class="bz-box" filter="url(#bz-neu)"/>${sl.map((ln, k2) => `<text x="${rx + w / 2}" y="${yy - (sl.length - 1) * SUB_LH / 2 + k2 * SUB_LH}" class="bz-sub-text" text-anchor="middle" dominant-baseline="central">${esc(ln)}</text>`).join('')}</g>`);
      });
      const ty0 = boxY + it.labelH / 2 - (it.nameLines.length - 1) * LINE_H / 2;
      g.push(`<rect x="${ex - it.labelW / 2}" y="${boxY}" width="${it.labelW}" height="${it.labelH}" rx="${BZ.BOX_H / 2}" fill="${prodColor(it.p, color)}" class="bz-plabel"${it.p.border ? ` data-border="${it.p.border}"` : ''} filter="url(#bz-neu)"/>${it.nameLines.map((ln, k) => `<text x="${noSub ? ex - it.labelW / 2 + NO_W + 32 : ex}" y="${ty0 + k * LINE_H}" class="bz-prod-text${plain ? ' is-plain' : ''}" text-anchor="${noSub ? 'start' : 'middle'}" dominant-baseline="central">${esc(ln)}</text>`).join('')}${noSub ? numberCell(it.p.no, ex - it.labelW / 2, boxY, it.labelH) : ''}${badge(it.p.border, ex - it.labelW / 2 + 4, boxY - 3)}${noSub && it.p.detail ? note(ex + it.labelW / 2 - 10, boxY + it.labelH - 4) : ''}`);
      parts.push(`<g class="bz-prod"${prodAttr(it.p)}>${g.join('')}</g>`);
    });
  });
  // 페이지에 "끝표시"가 있으면 (맨 아래) 등뼈 끝에 원을 그리고 그 앞 등뼈 안에 글자를 쓴다
  const goal = row ? row.endLabel : endLabel;
  if (goal) parts.push(`<circle cx="${hx}" cy="${spineY}" r="18" class="bz-circle"/><circle cx="${hx}" cy="${spineY}" r="7" fill="#2f5597"/><text x="${hx - 30}" y="${spineY}" class="bz-col bz-goal" text-anchor="end" dominant-baseline="central">${esc(goal)}</text>`);
  if (row) return { parts, W, H, endX };
  const summary = `Biz Plan: ${cols.map((c) => `${c} 제품 ${products.filter((p) => p.col === c).length}개, Action ${cards.filter((x) => x.col === c).length}개`).join(' / ')}`;
  return `<div class="bz-fish-wrap" aria-label="Biz Plan">
            <svg class="bz-fish" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="group" aria-label="${esc(summary)}">
              ${parts.join('\n              ')}
            </svg>
          </div>`;
}

function renderBusiness(wb, info, label, ctx = {}) {
  const { cols, cards, products } = readBusiness(wb, label);
  const title = info['제목'] || '사업';
  const prodLabel = info['제품이름'] || '제품'; // 페이지 표 "제품이름: Mission" 이면 "+ 제품" 버튼을 열 이름 옆에 "+ Mission"으로 둔다
  const useProd = info['제품사용'] === '예'; // 아니면 제품 없이 열에 Action을 바로 단다 (사업·단계별·1년 전략)
  const byProduct = info['제품색'] === '제품별';
  const noSub = info['잔가시'] === '없음'; // Action 없이 Mission에 내용을 적는 페이지
  const plainProd = info['제품색'] === '없음'; // Mission 기본은 색 없음: 분류(전략·사업·관리)를 골라야 색이 생긴다
  const pcol = (p) => (byProduct ? ` style="--kb-c:${BZ.PROD_COLORS[products.indexOf(p) % BZ.PROD_COLORS.length]}"` : '');
  if (ctx.diagramOnly) { // 첫 화면 Dashboard: Biz Plan 그림만 (Action 보드 없이)
    return `          <section class="bp-section" aria-label="${escapeHtml(title)} Biz Plan">
            <header class="bp-section-head"><h3 class="bp-section-title">${escapeHtml(title)}</h3></header>
            ${bzFishbone(cols, cards, products, plainProd ? 'plain' : byProduct, info['잔가시'] === '없음' ? 'none' : info['잔가시'] === '번갈아', info['열이름'] === '백본안', info['원'] === '없음', info['열이름'] === '없음', null, info['끝표시'] ?? '', info['백본'] === '1개')}${noSub && useProd ? bzMobileList(cols, products, info['열이름'] === '없음') : ''}
          </section>`;
  }
  const H = ctx.nested ? 'h2' : 'h1';
  const cardLi = (x) => `<li class="kb-card" data-text="${escapeHtml(x.text)}" data-detail="${detailAttr(x.detail)}"><span class="kb-text">${escapeHtml(x.text)}</span><button type="button" class="kb-del" aria-label="Action 삭제">×</button></li>`;
  const board = cols
    .map((c) => {
      const mine = cards.filter((x) => x.col === c);
      const prods = products.filter((p) => p.col === c);
      return `<div class="kb-col" data-col="${escapeHtml(c)}">
              <h3 class="kb-col-head">${info['열이름'] === '없음' ? '' : `<span class="kb-col-name">${escapeHtml(c)}</span>`}${useProd ? '' : `<span class="kb-count">${mine.length}</span>`}${useProd && info['제품이름'] ? `<button type="button" class="kb-add-prod">+ ${escapeHtml(prodLabel)}</button>` : ''}</h3>
              <ul class="kb-list kb-loose" data-product="" aria-label="${escapeHtml(c)} 제품 없는 Action">${mine.filter((x) => !x.product).map(cardLi).join('')}</ul>
              ${useProd ? `<div class="kb-prods">${prods.map((p) => `
                <section class="kb-prod" data-product="${escapeHtml(p.name)}"${p.border ? ` data-border="${p.border}"` : ''}${p.important ? ' data-important="1"' : ''}${noSub ? ` data-detail="${detailAttr(p.detail)}"` : ''}${pcol(p)}>
                  <span class="kb-badges">${String(p.border || '').split(' ').filter((v) => BADGE[v]).map((v) => `<i data-b="${v}">${BADGE[v]}</i>`).join('')}</span>
                  <div class="kb-prod-head"><span class="kb-prod-name">${escapeHtml(p.name)}</span><span class="kb-pcount" title="Action 개수">${mine.filter((x) => x.product === p.name).length}</span><button type="button" class="kb-prod-del" aria-label="제품 삭제">×</button></div>
                  <ul class="kb-list" data-product="${escapeHtml(p.name)}" aria-label="${escapeHtml(p.name)} Action">${mine.filter((x) => x.product === p.name).map(cardLi).join('')}</ul>
                  <button type="button" class="kb-add">+ Action</button>
                </section>`).join('')}
              </div>
              ${info['제품이름'] ? '' : '<button type="button" class="kb-add-prod">+ 제품</button>'}` : '<button type="button" class="kb-add">+ Action</button>'}
            </div>`;
    })
    .join('\n            ');
  return `      <article class="business" data-page="${escapeHtml(ctx.id)}">
        <header class="page-head">
          <${H} class="page-title">${escapeHtml(title)}</${H}>
        </header>

        <section class="bp-section" aria-labelledby="bz-fish-title">
          <header class="bp-section-head"><h2 class="bp-section-title" id="bz-fish-title">Biz Plan</h2></header>
          ${bzFishbone(cols, cards, products, plainProd ? 'plain' : byProduct, info['잔가시'] === '없음' ? 'none' : info['잔가시'] === '번갈아', info['열이름'] === '백본안', info['원'] === '없음', info['열이름'] === '없음', null, info['끝표시'] ?? '', info['백본'] === '1개')}${noSub && useProd ? bzMobileList(cols, products, info['열이름'] === '없음', true) : ''}
        </section>

        <section class="bp-section kb-section" aria-labelledby="bz-kanban-title">
          <header class="bp-section-head">
            <h2 class="bp-section-title" id="bz-kanban-title">${escapeHtml(info['제품이름'] || 'Action')}</h2>
            <div class="kb-bar"><button type="button" class="kb-apply" disabled>적용</button><span class="kb-dirty" role="status"></span></div>
          </header>
          <p class="bp-msg kb-msg" role="status" hidden></p>
          <div class="kb-board${useProd ? '' : ' kb-plain'}${plainProd ? ' kb-nocolor' : ''}${info['보드스타일'] === 'clean' ? ' kb-clean' : ''}${info['제품배치'] === '가로' ? ' kb-wide' : ''}${noSub ? ' kb-nosub' : ''}" tabindex="0" aria-label="${escapeHtml(info['제품이름'] || 'Action')}, 옆으로 밀어서 봅니다" data-prod-label="${escapeHtml(prodLabel)}" style="--kb-cols:${cols.length}"${byProduct ? ` data-prod-colors='${JSON.stringify(BZ.PROD_COLORS)}'` : ''}>
            ${board}
          </div>
          <dialog class="kb-dialog" aria-labelledby="kb-dlg-title">
            <form method="dialog" class="kb-form">
              <h3 id="kb-dlg-title" class="kb-dlg-title">Action 더하기</h3>
              <label><span class="kb-dlg-label">내용</span><input type="text" name="text" maxlength="${BZ.MAX_CARD}" data-max-card="${BZ.MAX_CARD}" data-max-prod="${BZ.MAX_PROD}" required autocomplete="off"></label>
              <label class="kb-dlg-detail"><span>${noSub ? '내용 (Slack 마크다운 · Ctrl+B: 굵게 · Tab: 하위 항목 · Shift+Enter: 같은 목록 이어쓰기)' : '상세 내용'} (${BZ.MAX_DETAIL}자까지)</span><textarea name="detail" rows="8" maxlength="${BZ.MAX_DETAIL}"${noSub ? ' placeholder="*굵게* _기울임_ ~취소선~ `코드`&#10;- 목록&#10;&gt; 인용&#10;&lt;https://example.com|링크&gt;"' : ''}></textarea></label>
              <fieldset class="kb-dlg-border"><legend>담당 (3개까지 · 누른 순서대로 표시)</legend><label class="kb-bopt kb-bopt-red"><input type="checkbox" name="border" value="red"><span>전략</span><b class="kb-bn"></b></label><label class="kb-bopt kb-bopt-blue"><input type="checkbox" name="border" value="blue"><span>사업</span><b class="kb-bn"></b></label><label class="kb-bopt kb-bopt-gray"><input type="checkbox" name="border" value="gray"><span>관리</span><b class="kb-bn"></b></label></fieldset>
              <label class="kb-dlg-important"><input type="checkbox" name="important" role="switch"><span class="kb-switch" aria-hidden="true"></span><span>중요 표시</span></label>
              <div class="kb-dlg-actions"><button type="button" class="kb-dlg-add" hidden>+ Action</button><button type="button" class="kb-cancel">취소</button><button type="submit" class="kb-ok" value="ok">더하기</button></div>
            </form>
          </dialog>
        </section>
      </article>
      <script src="assets/js/business.js" defer></script>`;
}

// 로컬 개발 서버에서 Action 보드 전체를 한 번에 저장한다: { products: [{ col, name }, …], cards: [{ col, product, text }, …] } (순서 = 파일 안 줄 순서)
// 바꾸기 전 파일은 data/backups/에 남긴다. 틀리면 아무것도 바꾸지 않고 오류를 던진다.
export async function saveBusinessKanban(pageId, input = {}) {
  if (!/^[a-z0-9-]+$/.test(pageId)) throw new Error('페이지 이름이 올바르지 않습니다.');
  const file = path.join(PAGES_DATA, `${pageId}.json`);
  const label = `pages/${pageId}.json`;
  const db = readJson(file, label);
  const info = Object.fromEntries(readSheet(db, '페이지', ['항목', '값'], label).map((r) => [r['항목'], r['값']]));
  if (info['유형'] !== 'business') throw new Error(`${pageId} 페이지는 Action 보드를 쓰지 않습니다.`);
  const { cols } = readBusiness(db, label);
  const list = Array.isArray(input.cards) ? input.cards : null;
  if (!list) throw new Error('Action 목록이 없습니다.');
  if (list.length > BZ.MAX_CARDS) throw new Error(`Action은 ${BZ.MAX_CARDS}개까지입니다.`);
  const plist = Array.isArray(input.products) ? input.products : [];
  if (plist.length > BZ.MAX_PRODS) throw new Error(`제품은 ${BZ.MAX_PRODS}개까지입니다.`);
  const prods = plist.map((p) => ({ col: String(p?.col ?? ''), name: String(p?.name ?? '').replace(/\s+/g, ' ').trim(), detail: String(p?.detail ?? '').replace(/\r\n?/g, '\n').trim(), border: String(p?.border ?? '').split(/[\s,]+/).filter(Boolean).join(' '), important: p?.important === true }));
  for (const p of prods) {
    if (p.detail.length > BZ.MAX_DETAIL) throw new Error(`내용은 ${BZ.MAX_DETAIL}자까지입니다.`);
    if (!cols.includes(p.col)) throw new Error(`열 "${p.col}"을(를) 모릅니다.`);
    if (!p.name) throw new Error('제품 이름이 비어 있습니다.');
    const bl = p.border ? p.border.split(' ') : [];
    if (bl.some((v) => !Object.values(BORDER_NAMES).includes(v)) || bl.length > 3 || new Set(bl).size !== bl.length) throw new Error('담당은 전략·사업·관리 중 서로 다른 것을 3개까지 고를 수 있습니다.');
    if ([...p.name].length > BZ.MAX_PROD) throw new Error(`제품 이름은 ${BZ.MAX_PROD}자까지입니다.`);
    if (prods.filter((q) => q.col === p.col && q.name === p.name).length > 1) throw new Error(`같은 열에 제품 "${p.name}"이(가) 두 번 있습니다.`);
  }
  const clean = list.map((c) => ({ col: String(c?.col ?? ''), product: String(c?.product ?? '').replace(/\s+/g, ' ').trim(), text: String(c?.text ?? '').replace(/\s+/g, ' ').trim(), detail: String(c?.detail ?? '').replace(/\r\n?/g, '\n').trim(), border: String(c?.border ?? '') }));
  for (const c of clean) {
    if (c.detail.length > BZ.MAX_DETAIL) throw new Error(`상세 내용은 ${BZ.MAX_DETAIL}자까지입니다.`);
    if (!cols.includes(c.col)) throw new Error(`열 "${c.col}"을(를) 모릅니다.`);
    if (!c.text) throw new Error('Action 내용이 비어 있습니다.');
    if (c.border && !Object.values(BORDER_NAMES).includes(c.border)) throw new Error('테두리는 붉은색·파란색·회색 중 하나여야 합니다.');
    if ([...c.text].length > BZ.MAX_CARD) throw new Error(`Action 내용은 ${BZ.MAX_CARD}자까지입니다.`);
    if (c.product && !prods.some((p) => p.col === c.col && p.name === c.product)) throw new Error(`제품 "${c.product}"을(를) 모릅니다.`);
  }
  if (!Array.isArray(db['칸반'])) throw new Error(`${label}에 "칸반" 표가 없습니다.`);
  const bkor = Object.fromEntries(Object.entries(BORDER_NAMES).map(([k, v]) => [v, k]));
  db['제품'] = prods.map((p) => ({ 열: p.col, 제품: p.name, ...(p.detail ? { 설명: p.detail } : {}), ...(p.border ? { 테두리: p.border.split(' ').map((v) => bkor[v]).join(',') } : {}), ...(p.important ? { 중요: '예' } : {}) }));
  db['칸반'] = clean.map((c) => ({ 열: c.col, ...(c.product ? { 제품: c.product } : {}), 카드: c.text, ...(c.detail ? { 설명: c.detail } : {}), ...(c.border ? { 테두리: bkor[c.border] } : {}) }));
  backupFile(file, `page-${pageId}`);
  writeJsonFile(file, db);
  return { message: `Action을 저장했습니다. (제품 ${prods.length}개, Action ${clean.length}개)` };
}

const RENDERERS = {
  business: renderBusiness,

  // 첫 화면: "구성" 표에 적은 영역을 위에서부터 차례로 쌓는다.
  //   페이지ID를 적으면 그 페이지 내용을 그대로 넣고, 비어 있거나 그 페이지 파일이 없으면 "준비 중" 영역
  async home(wb, info, label, ctx) {
    if (ctx.nested) throw new Error(`${label}: 첫 화면(home) 유형은 다른 페이지 안에 넣을 수 없습니다.`);
    const rows = readSheet(wb, '구성', ['순서', '제목'], label)
      .map((r) => ({ ...r, order: Number(r['순서']) }))
      .sort((a, b) => a.order - b.order);
    const errors = [];
    for (const r of rows) {
      const where = `${label} "구성" 표 ${r._row}번째 줄`;
      if (!Number.isFinite(r.order)) errors.push(`${where}: 순서는 숫자여야 합니다.`);
      if (!r['제목']) errors.push(`${where}: 제목이 비어 있습니다.`);
      const pid = r['페이지ID'] ?? '';
      if (pid && !/^[a-z0-9-]+$/.test(pid)) errors.push(`${where}: 페이지ID "${pid}"는 영어 소문자·숫자·하이픈(-)만 쓸 수 있습니다.`);
      if (pid === ctx.id) errors.push(`${where}: 첫 화면 안에 첫 화면을 넣을 수 없습니다.`);
    }
    if (!rows.length) errors.push(`${label} "구성" 표에 영역이 하나도 없습니다.`);
    if (errors.length) throw new Error('데이터에 문제가 있습니다.\n  - ' + errors.join('\n  - '));

    const parts = [];
    for (const [i, r] of rows.entries()) {
      const pid = r['페이지ID'] ?? '';
      const dia = (r['다이어그램'] ?? '').split(',').map((s) => s.trim()).filter(Boolean); // 이 영역에 Biz Plan 그림을 차례로 보여줄 페이지ID들
      if (dia.length) {
        const figs = [];
        for (const d of dia) figs.push(await renderPageContent(d, { ...ctx, nested: true, diagramOnly: true }) ?? `          <p class="bp-msg is-error">${escapeHtml(d)} 페이지를 찾을 수 없습니다.</p>`);
        parts.push(`
        <section class="home-section" aria-label="${escapeHtml(r['제목'])}">
          <header class="page-head"><h2 class="page-title">${escapeHtml(r['제목'])}</h2></header>
          ${BZ_MOBILE_GUIDE}
${figs.join('\n')}
        </section>`);
        continue;
      }
      const inner = pid ? await renderPageContent(pid, { ...ctx, nested: true }) : null;
      parts.push(inner
        ? `
        <section class="home-section" aria-label="${escapeHtml(r['제목'])}">
${inner}
        </section>`
        : pendingSection(r['제목'], i + 1));
    }
    return `      <div class="home">
        <h1 class="visually-hidden">${escapeHtml(info['제목'] || 'Dashboard')}</h1>${parts.join('')}
      </div>`;
  },

  // 비전: 피라미드 그림 + 단계 설명 (LORDIN Vision 2036)
  vision(wb, info, label, ctx = {}) {
    // 첫 화면 안에 들어갈 때는 제목을 h2로 (페이지 제목 h1은 하나만)
    const H = ctx.nested ? 'h2' : 'h1';
    const errors = [];
    const stages = readSheet(wb, '단계', ['단계', '시작연도', '종료연도', '이름', '설명'], label).map((r) => {
      const where = `${label} "단계" 표 ${r._row}번째 줄`;
      const start = Number(r['시작연도']);
      const end = Number(r['종료연도']);
      if (!Number.isInteger(start) || !Number.isInteger(end)) errors.push(`${where}: 시작연도·종료연도는 숫자(예: 2027)여야 합니다.`);
      else if (start > end) errors.push(`${where}: 시작연도가 종료연도보다 늦습니다.`);
      if (!r['이름']) errors.push(`${where}: 이름이 비어 있습니다.`);
      return { label: r['단계'], start, end, name: r['이름'], desc: r['설명'] };
    }).sort((a, b) => a.start - b.start);

    for (let i = 1; i < stages.length; i++) {
      if (stages[i].start <= stages[i - 1].end) {
        errors.push(`${label} "단계" 표: "${stages[i - 1].label}"과 "${stages[i].label}"의 연도가 겹칩니다.`);
      }
    }
    const image = info['그림'];
    if (image && !fs.existsSync(path.join(ASSETS, 'images', image))) {
      errors.push(`${label} "페이지" 표: 그림 파일 assets/images/${image}이(가) 없습니다.`);
    }
    if (!stages.length) errors.push(`${label} "단계" 표에 단계가 하나도 없습니다.`);
    if (errors.length) throw new Error('데이터에 문제가 있습니다.\n  - ' + errors.join('\n  - '));

    // 단계 색: 첫 단계는 밝게, 마지막 단계는 진하게 (피라미드와 같은 방향)
    const tone = (i) => `stage-tone-${Math.min(3, Math.round((i / Math.max(1, stages.length - 1)) * 2) + 1)}`;

    const stageCards = stages
      .map((s, i) => ({ s, i }))
      .reverse() // 피라미드처럼 가장 늦은 단계를 위에
      .map(({ s, i }) => `
          <li class="vision-stage ${tone(i)}">
            <div class="vision-stage-head">
              <span class="vision-stage-badge">${escapeHtml(s.label)}</span>
              <span class="vision-stage-period">${s.start}~${s.end}</span>
            </div>
            <h3 class="vision-stage-name">${escapeHtml(s.name)}</h3>
            <p class="vision-stage-desc">${multiline(s.desc)}</p>
          </li>`)
      .join('');

    return `      <article class="vision">
        <header class="page-head">
          ${info['머리말'] ? `<p class="page-eyebrow">${escapeHtml(info['머리말'])}</p>` : ''}
          <${H} class="page-title">${escapeHtml(info['제목'])}</${H}>
          ${info['부제'] ? `<p class="page-lead">${multiline(info['부제'])}</p>` : ''}
        </header>

        <section class="vision-main">
          ${image ? `<figure class="vision-figure"><img src="assets/images/${escapeHtml(image)}" alt="${escapeHtml(info['그림설명'] || info['제목'])}"></figure>` : ''}
          <ol class="vision-stages" aria-label="단계별 목표">${stageCards}
          </ol>
        </section>
${info['하단영역'] ? `
        <section class="pending-area" aria-labelledby="pending-title">
          <h2 class="section-title" id="pending-title">${escapeHtml(info['하단영역'])}</h2>
          <div class="pending-box">
            <img src="assets/images/coming-soon.svg" alt="Coming Soon — Content is being prepared. In progress.">
          </div>
        </section>` : ''}
      </article>`;
  },
};
