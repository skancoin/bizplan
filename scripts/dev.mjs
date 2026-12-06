// npm run dev — 엑셀(data/*.xlsx)을 저장하면 HTML을 다시 만들고 브라우저를 자동 새로고침한다
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { buildAll, DATA, TEMPLATES, ASSETS, DIST } from './lib.mjs';
import { editMasterPlan, addActionPlanSub, editActionPlanSub, deleteActionPlanSub, readActionPlanSubLog, addActionPlanPhase, deleteActionPlanPhase, setActionPlanMilestone } from './pages.mjs';

const PORT = Number(process.env.PORT || 4000);
// 개발 서버에서만 화면에 담당자 이메일·연락처를 담는다 (편집 창이 읽음). 배포용 빌드(npm run build)에는 담지 않는다
process.env.BIZPLAN_DEV = '1';
const clients = new Set();
// 자동 새로고침 + 이 화면이 로컬 개발 서버라는 표시(is-local-edit: 관리자 모드 전환 버튼을 보여 준다)
// 관리자 모드를 골라 두었으면 처음부터 is-admin (편집 버튼이 깜빡이지 않게)
const RELOAD = `<script>document.documentElement.classList.add('is-local-edit');if(localStorage.getItem('bizplan-mode')==='admin')document.documentElement.classList.add('is-admin');new EventSource('/__reload').onmessage = () => location.reload();</script>\n`;

// 관리자 모드로 엑셀을 고친 직후 잠깐은 자동 새로고침을 보내지 않는다 (고친 화면이 답을 받은 뒤 스스로 새로 고친다)
let quietUntil = 0;

async function rebuild(attempt = 1) {
  try {
    await buildAll({ extraHead: RELOAD });
    if (Date.now() >= quietUntil) for (const res of clients) res.write('data: reload\n\n');
  } catch (err) {
    // 엑셀이 아직 저장 중이면 파일이 잠깐 잠겨 있을 수 있어 몇 번 다시 시도한다
    if (/EBUSY|EPERM|end of central directory|Corrupted zip/i.test(err.message) && attempt < 5) {
      setTimeout(() => rebuild(attempt + 1), 400);
      return;
    }
    console.error('✖ 빌드 실패 (이전 화면을 그대로 둡니다)\n  ' + err.message);
  }
}

await rebuild();

// 저장 한 번에 이벤트가 여러 번 오므로 잠깐 모았다가 한 번만 빌드
let timer;
// docs: Framework 원본(docs/plan-structure.html)도 지켜본다
for (const dir of [DATA, TEMPLATES, ASSETS, path.resolve(import.meta.dirname, '..', 'docs')]) {
  if (!fs.existsSync(dir)) continue;
  fs.watch(dir, { recursive: true }, (_e, file) => {
    const name = String(file ?? '');
    if (path.basename(name).startsWith('~$')) return; // 엑셀 임시 파일 무시
    clearTimeout(timer);
    timer = setTimeout(() => {
      console.log(`↻ 변경 감지: ${path.join(path.basename(dir), name)}`);
      rebuild();
    }, 300);
  });
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.gif': 'image/gif', '.webp': 'image/webp',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

// 관리자 모드(로컬 개발 서버에서만)가 엑셀을 고치는 요청: 본문 = JSON, 답 = JSON {ok, message, ...}
// 고친 뒤 바로 다시 빌드하고 답한다 (화면은 답을 받은 뒤 스스로 새로 고친다)
// 엑셀을 고치는 요청은 한 번에 하나씩 차례로 처리한다 (동시에 읽고 쓰면 먼저 쓴 쪽의 수정이 사라진다)
let editQueue = Promise.resolve();
const inLine = (task) => {
  const result = editQueue.then(task);
  editQueue = result.catch(() => {});
  return result;
};

// 이 서버는 내 컴퓨터(localhost) 안에서만 쓴다: 다른 사이트의 페이지나 다른 컴퓨터가 보낸 요청은 거절한다
//  - Host: localhost / 127.0.0.1 / [::1] 만 (DNS 다시 묶기 막기)
//  - Origin: 있으면 위와 같은 주소여야 함 (다른 사이트의 페이지가 보낸 요청 막기)
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const isJson = (req) => /^application\/json\b/i.test(req.headers['content-type'] ?? '');
function localOnly(req) {
  if (!LOCAL.test(req.headers.host ?? '')) return false;
  const origin = req.headers.origin;
  if (origin) {
    try { if (!LOCAL.test(new URL(origin).host)) return false; } catch { return false; }
  }
  return true;
}
const deny = (res) => {
  res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ ok: false, message: '이 컴퓨터(localhost)의 화면에서 보낸 요청만 받습니다.' }));
};

function jsonEdit(req, res, label, run) {
  if (!localOnly(req) || !isJson(req)) return deny(res);
  const reply = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  };
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (c) => {
    body += c;
    if (body.length > 20000) {
      reply(413, { ok: false, message: '내용이 너무 깁니다.' });
      req.destroy();
    }
  });
  req.on('end', async () => {
    if (res.writableEnded) return;
    let input;
    try {
      input = JSON.parse(body);
    } catch {
      return reply(400, { ok: false, message: '보낸 내용을 읽을 수 없습니다.' });
    }
    try {
      quietUntil = Date.now() + 2000;
      const r = await inLine(async () => {
        const out = await run(String(input.page ?? ''), input);
        console.log(`✎ ${label}: ${input.page} — ${out.message}`);
        await rebuild();
        return out;
      });
      reply(200, { ok: true, ...r });
    } catch (err) {
      console.error(`✖ ${label} 거절: ${err.message}`);
      reply(400, { ok: false, message: err.message });
    }
  });
}

// Master Plan Key Initiative 더하기·지우기·옮기기: POST /__master-plan/edit {page, op, ...}
// Action Plan 소분류 더하기: POST /__action-plan/add-sub {page, initiative, phase, cat, name, desc}
// Action Plan Phase 더하기: POST /__action-plan/add-phase {page, initiative}
// Action Plan Phase 지우기: POST /__action-plan/delete-phase {page, initiative, phase}
const EDITS = {
  '/__master-plan/edit': ['Master Plan 편집', editMasterPlan],
  '/__action-plan/add-phase': ['Phase 추가', addActionPlanPhase],
  '/__action-plan/delete-phase': ['Phase 삭제', deleteActionPlanPhase],
  // Action Plan Milestone 입력: POST /__action-plan/milestone {page, initiative, phase, text}
  '/__action-plan/milestone': ['Milestone 입력', setActionPlanMilestone],
  '/__action-plan/add-sub': ['소분류 추가', async (page, input) => {
    const r = await addActionPlanSub(page, input);
    return { code: r.code, message: `${r.catLabel}에 "${r.code} ${r.name}"을(를) 더했습니다.` };
  }],
  // Action Plan 소분류 고치기: POST /__action-plan/edit-sub {page, initiative, phase, code, name, desc, text, 담당자, 시작일, 종료일, 상태, 예산}
  '/__action-plan/edit-sub': ['소분류 편집', async (page, input) => {
    const r = await editActionPlanSub(page, input);
    return { code: r.code, message: `"${r.code} ${r.name}"을(를) 고쳤습니다.` };
  }],
  // Action Plan 소분류 지우기 (관리자 모드의 편집 창): POST /__action-plan/delete-sub {page, initiative, phase, code}
  '/__action-plan/delete-sub': ['소분류 삭제', async (page, input) => {
    const r = await deleteActionPlanSub(page, input);
    return { message: `"${r.code} ${r.name}"을(를) 지웠습니다.` };
  }],
};

// 소분류 변경 기록 읽기 (진행 사항 관리 창 맨 아래, 읽기 전용): POST /__action-plan/sub-log {page, initiative, phase, code}
// 엑셀을 고치지 않으므로 다시 만들지 않는다
function readLog(req, res) {
  if (!localOnly(req) || !isJson(req)) return deny(res);
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (c) => { body += c; if (body.length > 2000) req.destroy(); });
  req.on('end', async () => {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    try {
      const input = JSON.parse(body);
      res.end(JSON.stringify({ ok: true, log: await readActionPlanSubLog(String(input.page ?? ''), input) }));
    } catch (err) {
      res.end(JSON.stringify({ ok: false, message: err.message }));
    }
  });
}

function handle(req, res) {
  if (req.method === 'POST' && req.url === '/__action-plan/sub-log') return readLog(req, res);
  if (req.method === 'POST' && EDITS[req.url]) return jsonEdit(req, res, ...EDITS[req.url]);
  if (req.url === '/__reload') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (!LOCAL.test(req.headers.host ?? '')) { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('localhost에서만 열 수 있습니다.'); }
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname); // 깨진 주소(%)는 오류로 서버가 꺼지지 않게 400
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('주소가 올바르지 않습니다.');
  }
  if (urlPath.endsWith('/')) urlPath += 'index.html';
  const file = path.join(DIST, urlPath);
  if (!(file === DIST || file.startsWith(DIST + path.sep)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('페이지가 없습니다: ' + urlPath);
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}

// 내 컴퓨터에서만 연다 (다른 컴퓨터는 접속 불가). localhost가 IPv4·IPv6 어느 쪽으로 풀려도 되게 둘 다 연다
let opened = 0;
for (const host of ['127.0.0.1', '::1']) {
  const server = http.createServer(handle);
  server.on('error', (err) => {
    if (host === '::1' && err.code !== 'EADDRINUSE') return; // IPv6를 못 쓰는 컴퓨터는 건너뜀
    console.error(`✖ ${host}:${PORT}를 열지 못했습니다: ${err.message}`);
    if (!opened) process.exit(1);
  });
  server.listen(PORT, host, () => {
    if (opened++) return;
    console.log(`
  사업계획 사이트: http://localhost:${PORT}  (이 컴퓨터에서만 접속됩니다)
  data/site.xlsx를 저장하면 자동으로 반영됩니다. (종료: Ctrl+C)
`);
  });
}
