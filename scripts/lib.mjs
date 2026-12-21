// data/site.json, data/pages/*.json  →  dist/*.html 변환 로직 (build.mjs, dev.mjs가 함께 사용)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { renderPageContent } from './pages.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
export const DATA = path.join(ROOT, 'data');
export const TEMPLATES = path.join(ROOT, 'templates');
export const ASSETS = path.join(ROOT, 'assets');
export const DIST = path.join(ROOT, 'dist');
const SITE_JSON = path.join(DATA, 'site.json');
export const PAGES_DATA = path.join(DATA, 'pages');

export const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// 데이터 파일(JSON) 읽기. 파일 하나 = { "표 이름": [ {칸 이름: 값, …}, … ], … }
export function readJson(file, label = path.basename(file)) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') throw new Error(`${label} 파일이 없습니다.`);
    throw err;
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`${label}을(를) 읽을 수 없습니다 (JSON 형식 오류): ${err.message}`);
  }
}

// 칸 값을 글자로 (숫자도 글자로, 앞뒤 공백 제거)
const cellText = (v) => (v == null ? '' : String(v).replace(/\r\n/g, '\n').trim());

// 표 하나를 [{칸 이름: 값}] 목록으로 읽는다. required: 꼭 있어야 하는 칸 이름. label은 오류 문장에 쓰는 파일 이름.
// _row = 그 표의 몇 번째 줄인지 (1부터)
export function readSheet(db, name, required, label = 'site.json') {
  const table = db?.[name];
  if (!Array.isArray(table)) throw new Error(`${label}에 "${name}" 표가 없습니다.`);
  const rows = [];
  table.forEach((raw, i) => {
    const r = { _row: i + 1 };
    for (const [k, v] of Object.entries(raw ?? {})) r[k] = cellText(v);
    for (const h of required) {
      if (!(h in r)) r[h] = '';
    }
    if (required.some((h) => r[h] !== '')) rows.push(r);
  });
  return rows;
}

// site.json을 읽고 규칙에 맞는지 검사한다. 틀리면 몇 번째 줄인지 알려 준다.
async function loadSite() {
  const db = readJson(SITE_JSON, 'site.json');

  const settings = Object.fromEntries(
    readSheet(db, '설정', ['항목', '값']).map((r) => [r['항목'], r['값']])
  );

  const errors = [];
  const ids = new Set();
  let dividers = 0;
  const menu = readSheet(db, '메뉴', ['순서', '페이지ID', '메뉴이름', '표시'])
    .map((r) => {
      const where = `"메뉴" 표 ${r._row}번째 줄`;
      // 메뉴이름이 --- 이면 구분선 (페이지ID는 비워 둠, 맨 위 단계에만)
      if (/^-{3,}$/.test(r['메뉴이름'])) {
        const order = Number(r['순서']);
        if (!Number.isFinite(order)) errors.push(`${where}: 순서는 숫자여야 합니다.`);
        if (r['상위ID']) errors.push(`${where}: 구분선(---)은 하위 메뉴 안에 둘 수 없습니다. 상위ID를 비워 주세요.`);
        return { id: `divider-${++dividers}`, divider: true, order, show: r['표시'].toUpperCase() !== 'N', parent: '', where };
      }
      const id = r['페이지ID'];
      if (!/^[a-z0-9-]+$/.test(id)) errors.push(`${where}: 페이지ID "${id}"는 영어 소문자·숫자·하이픈(-)만 쓸 수 있습니다.`);
      if (ids.has(id)) errors.push(`${where}: 페이지ID "${id}"가 중복됩니다.`);
      ids.add(id);
      if (!r['메뉴이름']) errors.push(`${where}: 메뉴이름이 비어 있습니다.`);
      const show = r['표시'].toUpperCase();
      if (!['Y', 'N'].includes(show)) errors.push(`${where}: 표시는 Y 또는 N만 쓸 수 있습니다.`);
      const order = Number(r['순서']);
      if (!Number.isFinite(order)) errors.push(`${where}: 순서는 숫자여야 합니다.`);
      const use = (r['사용'] || 'Y').toUpperCase(); // 사용=N: 메뉴 글자는 보이지만 눌리지 않고 페이지도 만들지 않는다
      if (!['Y', 'N'].includes(use)) errors.push(`${where}: 사용은 Y 또는 N만 쓸 수 있습니다.`);
      return { id, title: r['메뉴이름'], order, show: show === 'Y', disabled: use === 'N', parent: r['상위ID'] || '', where };
    })
    .sort((a, b) => a.order - b.order);

  // 상위ID 검사: 메뉴는 두 단계까지만 (그룹 → 하위 메뉴)
  const byId = new Map(menu.map((m) => [m.id, m]));
  for (const m of menu) {
    if (!m.parent) continue;
    const p = byId.get(m.parent);
    if (!p) errors.push(`${m.where}: 상위ID "${m.parent}"인 메뉴가 없습니다.`);
    else if (p.id === m.id) errors.push(`${m.where}: 자기 자신을 상위ID로 쓸 수 없습니다.`);
    else if (byId.get(p.parent)?.parent) errors.push(`${m.where}: 메뉴는 그룹 → 하위 메뉴 → 드롭다운 항목, 세 단계까지만 됩니다.`);
    else if (p.id === 'index') errors.push(`${m.where}: 첫 화면(index) 아래에는 하위 메뉴를 둘 수 없습니다.`);
  }

  if (errors.length) throw new Error('데이터에 문제가 있습니다.\n  - ' + errors.join('\n  - '));

  // 하위 메뉴가 있는 줄은 "그룹"이 된다: 페이지 없이 하위 메뉴를 묶는 제목 역할
  const items = menu
    .filter((m) => !m.parent)
    .map((m) => ({ ...m, children: menu.filter((c) => c.parent === m.id).map((c) => ({ ...c, children: menu.filter((g) => g.parent === c.id) })) }));
  // 하위 메뉴에 다시 하위 항목이 있으면 드롭다운이 된다 (예: 1년 전략 → 중수사업·Pt 도펀트)
  return { title: settings['사이트제목'] ?? '사업계획', items };
}

// 아직 내용이 없는 페이지의 본문: "Coming Soon" 그림
const COMING_SOON = `      <section class="coming-soon">
        <img src="assets/images/coming-soon.svg" alt="Coming Soon — Content is being prepared. In progress.">
      </section>`;

// 페이지ID → 파일 이름 (페이지ID가 index면 첫 화면 index.html)
const fileOf = (id) => `${id}.html`;

// 왼쪽 메뉴 HTML. 숨김(N) 메뉴는 빼고, 숨긴 그룹은 하위 메뉴까지 숨긴다.
function renderNav(items, currentId) {
  const link = (m, cls) => {
    if (m.disabled) return `<span class="${cls} is-disabled" aria-disabled="true">${escapeHtml(m.title)}</span>`;
    const current = m.id === currentId ? ' aria-current="page"' : '';
    return `<a class="${cls}" href="${fileOf(m.id)}"${current}>${escapeHtml(m.title)}</a>`;
  };
  return items
    .filter((m) => m.show)
    .map((m) => {
      if (m.divider) return '<hr class="nav-divider">';
      const kids = m.children.filter((c) => c.show);
      if (!m.children.length) return link(m, 'nav-item');
      if (!kids.length) return '';
      const sub = (c) => {
        const list = (c.children ?? []).filter((g) => g.show);
        if (!list.length) return link(c, 'nav-item nav-subitem');
        const current = list.some((g) => g.id === currentId);
        return `<details class="nav-drop"><summary class="nav-item nav-subitem"${current ? ' aria-current="true"' : ''}>${escapeHtml(c.title)}</summary><div class="nav-drop-menu">${list.map((g) => link(g, 'nav-item nav-drop-item')).join('')}</div></details>`;
      };
      return `<div class="nav-group" role="group" aria-labelledby="group-${m.id}">
            <div class="nav-group-label" id="group-${m.id}">${escapeHtml(m.title)}</div>
            <div class="nav-sub">
              ${kids.map(sub).join('\n              ')}
            </div>
          </div>`;
    })
    .join('\n          ');
}

function copyDir(src, dst) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    e.isDirectory() ? copyDir(s, d) : fs.copyFileSync(s, d);
  }
}

// 사이트 전체를 다시 만든다. extraHead: 개발 서버가 자동 새로고침 스크립트를 넣을 때 사용
export async function buildAll({ extraHead = '' } = {}) {
  const started = Date.now();
  const site = await loadSite();
  const layout = fs.readFileSync(path.join(TEMPLATES, 'layout.html'), 'utf8');
  // 페이지가 되는 메뉴: 보이는 일반 메뉴 + 보이는 그룹의 보이는 하위 메뉴
  const pageMenus = site.items.filter((m) => m.show && !m.divider).flatMap((m) =>
    m.children.length ? m.children.filter((c) => c.show) : [m]
  ).flatMap((m) => (m.children?.length ? m.children.filter((g) => g.show) : [m])).filter((m) => !m.disabled);
  const pages = pageMenus.map((m) => ({ file: fileOf(m.id), id: m.id, title: m.title }));
  // 메뉴에 index가 없어도 첫 화면은 항상 만든다
  if (!pages.some((p) => p.id === 'index')) pages.unshift({ file: 'index.html', id: 'index', title: site.title });

  // 새 결과물을 임시 폴더에 다 만든 뒤 한 번에 바꾼다 (중간에 실패해도 이전 화면 유지)
  const tmp = DIST + '.tmp';
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });

  const assetVersion = crypto.createHash('sha1').update(fs.readdirSync(ASSETS, { recursive: true }).filter((f) => /\.(css|js)$/.test(f)).sort().map((f) => fs.readFileSync(path.join(ASSETS, f))).join('\n')).digest('hex').slice(0, 10);
  for (const page of pages) {
    const nav = renderNav(site.items, page.id);
    const docTitle = [...new Set([page.title, site.title, 'LORDIN'].filter(Boolean))].join(' · ');
    // data/pages/<페이지ID>.json이 있으면 그 내용으로, 없으면 Coming Soon
    const content = (await renderPageContent(page.id)) ?? COMING_SOON;
    const siteTitleBlock = site.title ? `<a href="index.html" class="site-title">${escapeHtml(site.title)}</a>` : '';
    // 바꿀 내용에 $ 기호가 있어도 그대로 들어가도록 함수로 넘긴다
    const html = layout
      .replace('{{siteTitleBlock}}', () => siteTitleBlock)
      .replaceAll('{{pageTitle}}', () => escapeHtml(docTitle))
      .replace('{{nav}}', () => nav)
      .replace('{{content}}', () => content)
      .replace('</head>', () => `${extraHead}</head>`);
    // CSS·JS 주소 끝에 내용 지문(?v=)을 붙여, 파일이 바뀌면 모바일·브라우저가 옛 캐시를 쓰지 않고 새로 받게 한다
    fs.writeFileSync(path.join(tmp, page.file), html.replace(/(assets\/(?:css|js)\/[\w.-]+\.(?:css|js))"/g, `$1?v=${assetVersion}"`));
  }
  copyDir(ASSETS, path.join(tmp, 'assets'));

  // OneDrive 동기화가 폴더를 잠깐 잡고 있을 수 있어, 바꾸기를 몇 번 다시 시도한다
  for (let i = 1; ; i++) {
    try {
      fs.rmSync(DIST, { recursive: true, force: true });
      fs.renameSync(tmp, DIST);
      break;
    } catch (err) {
      if (i >= 8 || !/EPERM|EBUSY|EACCES/.test(err.code)) throw err;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  console.log(`✔ ${pages.length}개 페이지 빌드 (${Date.now() - started}ms)`);
  return pages;
}
