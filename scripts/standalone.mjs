// 사업 페이지 하나를 파일 하나짜리 HTML로 내보낸다 (일반/관리자 모드 전환 + 관리자 모드의 칸반 보드 포함).
// 사용: node scripts/build.mjs && node scripts/standalone.mjs year-strategy "C:/경로/중수사업.html"
// 관리자 모드에서 "적용"하면 이 브라우저(localStorage)에 저장하고 Biz Plan 그림을 다시 그린다. 사이트의 데이터 파일은 바뀌지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const [id = 'year-strategy', out = `${id}-standalone.html`] = process.argv.slice(2);
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const info = Object.fromEntries(JSON.parse(read(`data/pages/${id}.json`))['페이지'].map((r) => [r['항목'], r['값']]));
const src = read('scripts/pages.mjs');
const slice = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to); if (a < 0 || b < a) throw new Error(`pages.mjs에서 ${from} 구간을 찾지 못했습니다.`); return src.slice(a, b); };
// 그림을 그리는 코드(서버와 같은 코드)를 그대로 가져와 브라우저에서 다시 그리는 데 쓴다
const drawing = slice('const BORDER_NAMES', 'function readBusiness') + slice('function bzRows', 'function renderBusiness');
const args = [
  info['제품색'] === '없음' ? "'plain'" : info['제품색'] === '제품별' ? 'true' : 'false',
  info['잔가시'] === '없음' ? "'none'" : String(info['잔가시'] === '번갈아'),
  String(info['열이름'] === '백본안'), String(info['원'] === '없음'), String(info['열이름'] === '없음'), 'null', JSON.stringify(info['끝표시'] ?? ''),
].join(', ');

let h = read(`dist/${id}.html`);
h = h.replace(/<header class="topbar">[\s\S]*?<\/header>\s*/, '');
h = h.replace(/<aside class="sidebar"[\s\S]*?<\/aside>\s*<div class="backdrop" hidden><\/div>\s*/, '');
h = h.replace(/<script>document\.documentElement\.classList\.add\('is-local-edit'\)[\s\S]*?<\/script>/, '');
h = h.replace(/<link rel="stylesheet" href="assets\/css\/style.css(?:\?v=\w+)?">/, () => `<style>${read('assets/css/style.css')}
.shell{display:block}.content{max-width:none}
body .mode-toggle{position:fixed;top:10px;right:14px;z-index:20;margin:0;padding:8px 12px;background:#fff;color:#1f3864;border:1px solid #8aa0c8;box-shadow:0 2px 8px rgba(31,42,68,.15)}
.is-admin .content{padding-top:16px}
.is-admin .business .bz-fish-wrap{height:calc(100vh - 150px);min-height:420px;padding:25px}
.is-admin .business .bz-fish{width:100%;height:100%}</style>`);
h = h.replace(/<script src="assets\/js\/menu.js(?:\?v=\w+)?" defer><\/script>/, '');
h = h.replace(/<script src="assets\/js\/business.js(?:\?v=\w+)?" defer><\/script>/, '');

// 저장해 둔 보드·그림 복원 → 모드 표시 → 모드 버튼 → "적용" 처리 (business.js보다 먼저 실행된다)
const boot = `<script>(() => {
  const KEY = 'bizplan-standalone-${id}', MODE = 'bizplan-standalone-mode', root = document.documentElement;
  ${drawing}
  const escapeHtml = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  root.classList.add('is-local-edit');
  let admin = localStorage.getItem(MODE) === 'admin';
  root.classList.toggle('is-admin', admin);
  const wrap = () => document.querySelector('.bz-fish-wrap'), board = () => document.querySelector('.kb-board');
  // 그림을 만드는 코드로 Biz Plan을 다시 그린다 (저장해 둔 예전 그림을 그대로 쓰지 않아, 그리는 규칙이 바뀌어도 새 규칙을 따른다)
  const redraw = (products, cards) => {
    const colNames = [...document.querySelectorAll('.kb-col')].map((c) => c.dataset.col);
    const holder = document.createElement('div');
    holder.innerHTML = bzFishbone(colNames, cards, products.map((p, i) => ({ ...p, no: i + 1 })), ${args});
    wrap().replaceWith(holder.firstElementChild);
  };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s) {
      board().innerHTML = s.board;
      redraw([...document.querySelectorAll('.kb-prod')].map((p) => ({ col: p.closest('.kb-col').dataset.col, name: p.dataset.product, border: p.dataset.border || '', detail: p.dataset.detail || '', important: p.dataset.important === '1' })),
        [...document.querySelectorAll('.kb-card')].map((c) => ({ col: c.closest('.kb-col').dataset.col, product: c.closest('.kb-list').dataset.product || '', text: c.dataset.text, detail: c.dataset.detail || '', border: '' })));
    }
  } catch (e) { localStorage.removeItem(KEY); }
  document.addEventListener('DOMContentLoaded', () => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'mode-toggle';
    b.textContent = admin ? '일반 모드로 보기' : '편집 모드로 전환';
    b.addEventListener('click', () => { localStorage.setItem(MODE, admin ? 'view' : 'admin'); location.reload(); });
    document.body.append(b);
    if (admin) { // 이 브라우저에 저장된 내용(적용한 상태)을 파일로 내려받는다 → scripts/import-standalone.mjs로 사이트 데이터에 옮길 수 있다
      const x = document.createElement('button'); x.type = 'button'; x.className = 'mode-toggle'; x.style.right = '160px'; x.textContent = '데이터 내보내기';
      x.addEventListener('click', () => {
        const box = document.createElement('div'), saved = JSON.parse(localStorage.getItem(KEY) || 'null');
        box.innerHTML = saved ? saved.board : board().innerHTML;
        const data = { page: '${id}', products: [...box.querySelectorAll('.kb-prod')].map((p) => ({ col: p.closest('.kb-col').dataset.col, name: p.dataset.product, border: p.dataset.border || '', detail: p.dataset.detail || '', important: p.dataset.important === '1' })),
          cards: [...box.querySelectorAll('.kb-card')].map((c) => ({ col: c.closest('.kb-col').dataset.col, product: c.closest('.kb-list').dataset.product || '', text: c.dataset.text, detail: c.dataset.detail || '' })) };
        const a = document.createElement('a'); a.download = '${id}-data.json'; a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })); a.click();
      });
      document.body.append(x);
    }
  });
  window.BIZPLAN_APPLY = ({ products, cards }) => {
    redraw(products, cards);
    // 보드 상태는 화면에 있는 그대로 저장 (적용 전 변경 표시를 뺀 최신 HTML)
    board().querySelectorAll('.is-dragging').forEach((e) => e.classList.remove('is-dragging')); // 끄는 중 표시는 저장하지 않는다
    localStorage.setItem(KEY, JSON.stringify({ board: board().innerHTML }));
    return '이 브라우저에 저장했습니다.';
  };
})();</script>`;
h = h.replace('</body>', () => `${boot}\n<script>${read('assets/js/menu.js')}</script>\n<script>${read('assets/js/business.js')}</script>\n</body>`);
fs.writeFileSync(out, h);
console.log(`✔ ${out} (${Math.round(h.length / 1024)}KB)`);
