// 페이지별 본문 만들기. data/pages/<페이지ID>.xlsx 를 읽고, "페이지" 시트의 "유형"에 맞는 양식으로 그린다.
// 새 유형을 추가하려면 아래 RENDERERS에 함수를 하나 더하고, make-sample.mjs에 견본을 만든다.
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { DATA, PAGES_DATA, ASSETS, escapeHtml, readSheet, cellText } from './lib.mjs';

// 엑셀 칸 안 줄바꿈(Alt+Enter)을 화면 줄바꿈으로
const multiline = (s) => escapeHtml(s).replace(/\n/g, '<br>');

export async function renderPageContent(id, ctx = {}) {
  const file = path.join(PAGES_DATA, `${id}.xlsx`);
  if (!fs.existsSync(file)) return null;
  const label = `pages/${id}.xlsx`;

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const info = Object.fromEntries(
    readSheet(wb, '페이지', ['항목', '값'], label).map((r) => [r['항목'], r['값']])
  );
  const type = info['유형'];
  const render = RENDERERS[type];
  if (!render) {
    throw new Error(`${label} "페이지" 시트: 유형 "${type}"을 모릅니다. 쓸 수 있는 유형: ${Object.keys(RENDERERS).join(', ')}`);
  }
  return render(wb, info, label, { ...ctx, id });
}

// ───── 사업계획(bizplan) 유형: 10년 타임라인(피시본) + Key Initiative별 세부계획 ─────
// 피시본 그림 크기(px). 연도 폭 = max(MIN_YEAR, Key Initiative 수 × PER_EVENT + YEAR_PAD). Key Initiative는 모두 백본 아래
//   BAR: 백본 굵기의 절반, BOX_W: 글상자 최대 폭, GAP: 글상자 오른쪽 끝 ~ 이음점 가로 거리
//   LEVEL0·LEVEL_STEP: 백본 중심에서 첫 줄 글상자 가운데까지 거리, 한 줄 더 내려갈 때마다 더하는 거리 (줄 수는 필요한 만큼)
//   BOX_HALF: 글상자 높이의 절반 여유
const FB = {
  RIGHT: 56, MIN_YEAR: 170, PER_EVENT: 156, YEAR_PAD: 24, // PER_EVENT ≥ BOX_W + 10 + 6: 글상자가 백본 아래 한 줄에 겹치지 않고 들어간다
  // 2026-12-06 사용자 지정: 백본 50% 굵게(BAR 17.5 → 26.25), Key Initiative 상자 크게(폭 110 → 140, 높이 80 = style.css .fb-event min-height)
  BAR: 26.25, BOX_W: 140, GAP: 24, LEVEL0: 84, LEVEL_STEP: 100, BOX_HALF: 46, SEP_R: 20, TARGET_R: 20, TARGET_ROOM: 56, // TARGET_R: Goal 원도 다른 원과 같은 크기 (2026-12-06 사용자 지정, 13 → 20)
};
const fbLevel = (lv) => FB.LEVEL0 + lv * FB.LEVEL_STEP;

// ───── Master Plan 엑셀: 시트 1개, 한 줄 = Key Initiative 하나 (DB처럼) ─────
// 파일: data/master-plan/<페이지ID>.xlsx  (다운로드·업로드도 이 파일 그대로)
//   연도 | Key Initiative        줄 순서 = 화면 순서. 다른 칸이 더 있으면 읽지 않는다
export const MASTER_DIR = path.resolve(import.meta.dirname, '..', 'data', 'master-plan');
const MP_COLS = [
  { header: '연도', width: 8, note: 'Key Initiative 연도 (숫자, 예: 2027)' },
  { header: 'Key Initiative', width: 40, note: 'Master Plan에 보이는 Key Initiative 이름' },
];

// 이름 칸 머리글: 지금은 Key Initiative (2026-12-06 용어 변경). 예전 파일(Initiative, 더 예전 Milestone)도 그대로 읽는다
function nameCol(ws) {
  const heads = [];
  ws.getRow(1).eachCell((c) => heads.push(cellText(c.value)));
  return ['Key Initiative', 'Initiative', 'Milestone'].find((h) => heads.includes(h)) ?? 'Key Initiative';
}
// Action Plan의 Phase 칸 머리글: 지금은 Phase. 예전 파일(단계)도 그대로 읽는다
function phaseCol(ws) {
  const heads = [];
  ws.getRow(1).eachCell((c) => heads.push(cellText(c.value)));
  return !heads.includes('Phase') && heads.includes('단계') ? '단계' : 'Phase';
}
const MILESTONE_WORDS = ['milestone', '목표'];
const phaseNo = (n) => String(n).padStart(2, '0');

export function styleHeader(ws) {
  const row = ws.getRow(1);
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3864' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}

// 첫 번째 시트를 읽고 검사한다. 틀리면 몇 번째 줄인지 모아서 알려 준다.
// 연도·Key Initiative가 똑같은 줄이 또 있으면 하나로 본다.
export function parseMasterPlan(wb, label, start, end) {
  const ws = wb.worksheets[0];
  if (!ws) throw new Error(`${label}에 시트가 없습니다.`);
  const col = nameCol(ws);
  const rows = readSheet(wb, ws.name, ['연도', col], label);
  const errors = [];
  const events = [];
  const seen = new Set();
  for (const r of rows) {
    const where = `${label} ${r._row}번째 줄`;
    const year = Number(r['연도']);
    const title = r[col];
    if (!Number.isInteger(year) || year < start || year > end) errors.push(`${where}: 연도는 ${start}~${end} 사이 숫자여야 합니다.`);
    if (!title) errors.push(`${where}: Key Initiative가 비어 있습니다.`);
    const key = `${year}|${title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    events.push({ id: `M${String(events.length + 1).padStart(2, '0')}`, year, month: null, title });
  }
  // Key Initiative가 하나도 없어도 된다 (새 사업 페이지: 빈 Master Plan, Action Plan은 안내만)
  if (errors.length) throw new Error('엑셀 내용에 문제가 있습니다.\n  - ' + errors.join('\n  - '));
  return { events, plans: [] };
}

// 정리된 Master Plan 엑셀(시트 1개, 연도·Key Initiative)을 쓴다. 관리자 모드 편집·견본 만들기에 함께 사용
export async function writeMasterPlanFile(file, events) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Master Plan');
  ws.columns = MP_COLS.map(({ header, width }) => ({ header, width }));
  MP_COLS.forEach((c, i) => (ws.getCell(1, i + 1).note = c.note));
  for (const e of events) ws.addRow([e.year, e.title]);
  styleHeader(ws);
  ws.autoFilter = { from: 'A1', to: 'B1' };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await wb.xlsx.writeFile(file);
}

// ───── Action Plan 엑셀: 시트 1개, 한 줄 = 소분류 하나 (DB처럼) ─────
// 파일: data/action-plan/<페이지ID>.xlsx  (없어도 됨: 줄이 없는 Key Initiative는 "준비 중")
//   Key Initiative | Phase | 중분류 | 소분류 | 설명 | 내용   (예전 머리글 "단계"도 읽음)
//   Key Initiative: Master Plan의 Key Initiative 이름과 똑같이   Phase: 1부터 (화면에는 Phase #01처럼, Key Initiative마다 Phase 수가 다를 수 있음)
//   중분류: "P1 원자재"처럼 기호+이름 = 피시본 가시. P(제품)는 백본 위, M(관리)는 백본 아래
//   소분류: "P1-1 조달처"처럼 = 가시 안의 작은 가시. 비우면 중분류만 보인다
//   설명: 소분류가 무엇인지 (화면에는 마우스를 올리면 보임)
//   내용: 그 Phase에서 할 일. 비워 두어도 되고, 적으면 소분류 아래에 작게 보인다
//   진행 관리 (소분류마다): 담당자 | 담당자 이메일 | 연락처 | 참여자 | 시작일 | 종료일 | 상태 | 예산/비용 (화면의 "진행 사항 관리" 창에서는 AP_TRACK_REQUIRED가 필수)
//   변경 기록: 두 번째 시트 "변경 기록" (화면에서 만들기·고치기·지우기를 할 때마다 한 줄씩, 창 맨 아래에 읽기 전용으로 보임)
//     시작일·종료일은 2027-03-01처럼, 상태는 AP_STATUS 중 하나. 화면에는 소분류에 마우스를 올리면 설명과 함께 보인다
//     예전 파일에 이 칸이 없으면, 관리자 모드로 소분류를 더할 때 1행 끝에 머리글을 붙인다
//   보이는 순서는 기호 번호 순서
//   Milestone: 중분류 칸에 "Milestone"이라고 적은 줄(예전 "목표"도 읽음)은 그 Phase가 끝날 때 달성할 목표 (내용 칸).
//              각 Phase 화살표 바로 뒤 상자에 Milestone #01처럼 보인다 (줄이 없거나 비어 있으면 "입력 전")
export const ACTION_DIR = path.resolve(import.meta.dirname, '..', 'data', 'action-plan');
export const AP_MAX_PHASES = 20;
// 새 Key Initiative의 Phase #01에 넣는 중분류 (Action Plan 엑셀에 중분류가 하나도 없을 때만 씀. 있으면 엑셀에 쓰인 중분류를 따른다)
// 분류 체계: "중수 사업 계획 항목 분류 체계"(2026.12.04)
const AP_DEFAULT_CATS = ['P1 원자재', 'P2 기술', 'P3 개발', 'P4 생산', 'P5 품질', 'P6 물류', 'M1 사업성 검토', 'M2 전략', 'M3 영업', 'M4 재무', 'M5 규제', 'M6 조직', 'M7 협력'];
const AP_SIDE = { P: 'Product', M: 'Management' };
export const AP_COLS = [
  { header: 'Key Initiative', width: 14, note: 'Master Plan의 Key Initiative 이름 (똑같이 적기)' },
  { header: 'Phase', width: 7, note: `1부터 ${AP_MAX_PHASES}까지 숫자 (화면에는 Phase #01처럼 보입니다)` },
  { header: '중분류', width: 14, note: '기호 + 이름 (예: P1 원자재, M7 협력). P = 제품(백본 위), M = 관리(백본 아래). "Milestone"이라고 적으면 그 Phase가 끝날 때 달성할 목표 줄 (내용 칸에 목표를 적기)' },
  { header: '소분류', width: 22, note: '기호 + 이름 (예: P1-1 조달처). 비워 두면 중분류만 보입니다' },
  { header: '설명', width: 44, note: '소분류가 무엇인지. 화면에서는 마우스를 올리면 보입니다' },
  { header: '내용', width: 44, note: '그 Phase에서 할 일. 비워 두어도 됩니다. 적으면 소분류 아래에 보입니다' },
  ...AP_TRACK_COLS(),
];
// 진행 관리 칸 (소분류마다). 화면에서 저장할 때 필수: 소분류, 담당자, 담당자 이메일, 연락처, 종료일, 상태 (AP_TRACK_REQUIRED)
export const AP_STATUS = ['예정', '진행중', '완료', '보류', '경고'];
// 상태 → 그림 이름 (style.css .st-ico[data-st]: 예정 = 회색 시계, 진행중 = 파란 재생, 완료 = 연두 체크, 보류 = 주황 일시정지, 경고 = 붉은 경고)
const AP_STATUS_KEY = { 예정: 'plan', 진행중: 'doing', 완료: 'done', 보류: 'hold', 경고: 'warn' };
function AP_TRACK_COLS() {
  return [
    { header: '담당자', width: 12, note: '진행 관리: 담당자 (화면에서 저장할 때 필수)' },
    { header: '담당자 이메일', width: 22, note: '진행 관리: 담당자 이메일 (화면에서 저장할 때 필수)' },
    { header: '연락처', width: 15, note: '진행 관리: 담당자 연락처 (화면에서 저장할 때 필수, 예: 010-1234-5678)' },
    { header: '참여자', width: 18, note: '진행 관리: 참여자 (선택, 여러 명이면 쉼표로)' },
    { header: '시작일', width: 12, note: '진행 관리: 시작일 (선택, 예: 2027-03-01)' },
    { header: '종료일', width: 12, note: '진행 관리: 종료일 (화면에서 저장할 때 필수, 예: 2027-06-30, 시작일보다 앞이면 안 됨)' },
    { header: '상태', width: 9, note: '진행 관리: 상태 (화면에서 저장할 때 필수, 예정 / 진행중 / 완료 / 보류 / 경고)' },
    { header: '예산/비용', width: 14, note: '진행 관리: 예산/비용 (선택, 예: 3억원)' },
  ];
}
const AP_TRACK = ['담당자', '담당자 이메일', '연락처', '참여자', '시작일', '종료일', '상태', '예산/비용'];
const AP_PRIVATE = ['담당자 이메일', '연락처']; // 개인정보: 배포용 HTML에 싣지 않는다 (renderActionFishbone)
const AP_TRACK_REQUIRED = ['담당자', '담당자 이메일', '연락처', '종료일', '상태'];
// 형식 검사: 화면에서 저장할 때(readTrack)와 엑셀을 직접 고쳤을 때(parseActionPlan) 같은 규칙을 쓴다
const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RE_PHONE = /^01[016789]-\d{3,4}-\d{4}$/;
// 2027-03-01 꼴이고 실제 있는 날짜인지 (2027-02-31 같은 날짜는 거절)
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
// 엑셀 "상태" 칸에 드롭다운 목록을 건다 (엑셀에서 직접 고를 수 있게). 이미 걸려 있으면 그대로 둔다
const AP_VALIDATION_ROWS = 500;
function ensureStatusList(ws, col) {
  if (!col || ws.getCell(2, col).dataValidation) return;
  for (let r = 2; r <= AP_VALIDATION_ROWS; r++) {
    ws.getCell(r, col).dataValidation = {
      type: 'list', allowBlank: true, formulae: [`"${AP_STATUS.join(',')}"`],
      showErrorMessage: true, errorTitle: '상태', error: `${AP_STATUS.join(' · ')} 중에서 골라 주세요.`,
    };
  }
}
// 엑셀 1행에 진행 관리 머리글이 없으면 끝에 붙인다 (예전 파일). 예전 머리글 "예산"은 "예산/비용"으로 바꾼다. 머리글 → 칸 번호를 돌려준다
function ensureTrackCols(ws) {
  const heads = {};
  ws.getRow(1).eachCell((c, i) => (heads[cellText(c.value)] = i));
  if (heads['예산'] && !heads['예산/비용']) {
    const cell = ws.getCell(1, heads['예산']);
    cell.value = '예산/비용';
    cell.note = AP_TRACK_COLS().find((c) => c.header === '예산/비용').note;
    heads['예산/비용'] = heads['예산'];
    delete heads['예산'];
  }
  let next = Math.max(0, ...Object.values(heads)) + 1;
  for (const c of AP_TRACK_COLS()) {
    if (heads[c.header]) continue;
    const cell = ws.getCell(1, next);
    cell.value = c.header;
    cell.note = c.note;
    const first = ws.getCell(1, 1);
    if (first.style) cell.style = { ...first.style };
    ws.getColumn(next).width = c.width;
    heads[c.header] = next++;
  }
  ensureStatusList(ws, heads['상태']);
  return heads;
}
// 진행 관리 값 검사 (화면에서 받은 값). 필수 칸이 비면 거절
function readTrack(input) {
  const t = Object.fromEntries(AP_TRACK.map((k) => [k, String(input[k] ?? '').trim()]));
  const missing = AP_TRACK_REQUIRED.filter((k) => !t[k]);
  if (missing.length) throw new Error(`${missing.join(', ')}을(를) 적어 주세요 (필수).`);
  if (t['담당자'].length > 30) throw new Error('담당자는 30자까지 적어 주세요.');
  if (t['담당자 이메일'].length > 60 || !RE_EMAIL.test(t['담당자 이메일'])) throw new Error('담당자 이메일을 name@example.com처럼 적어 주세요.');
  if (!RE_PHONE.test(t['연락처'])) throw new Error('연락처는 010-1234-5678처럼 적어 주세요.');
  if (t['참여자'].length > 60) throw new Error('참여자는 60자까지 적어 주세요.');
  if (t['예산/비용'].length > 30) throw new Error('예산/비용은 30자까지 적어 주세요.');
  for (const k of ['시작일', '종료일']) {
    if (t[k] && !isDay(t[k])) throw new Error(`${k}은 2027-03-01처럼 적어 주세요.`);
  }
  if (t['시작일'] && t['종료일'] && t['시작일'] > t['종료일']) throw new Error('종료일이 시작일보다 앞입니다.');
  if (!AP_STATUS.includes(t['상태'])) throw new Error(`상태는 ${AP_STATUS.join(' · ')} 중에서 골라 주세요.`);
  return t;
}
// 엑셀 날짜 칸이 Date로 읽혀도 2027-03-01처럼
const dayText = (v) => (/^\d{4}-\d{2}-\d{2}T/.test(v) ? v.slice(0, 10) : v);

export function parseActionPlan(wb, label, events) {
  const ws = wb.worksheets[0];
  if (!ws) throw new Error(`${label}에 시트가 없습니다.`);
  const col = nameCol(ws);
  const pcol = phaseCol(ws);
  const rows = readSheet(wb, ws.name, [col, pcol, '중분류'], label);
  const titles = new Set(events.map((e) => e.title));
  const errors = [];
  const warnings = [];
  // Key Initiative 이름 → { cats: Map(`${Phase}|${중분류기호}` → {stage, side, code, no, name, subs: [...]}), goals: [Phase별 Milestone] }
  const plans = new Map();
  for (const r of rows) {
    const where = `${label} ${r._row}번째 줄`;
    const ms = r[col];
    const stage = Number(r[pcol]);
    const m = /^([PM])\s*(\d+)\s+(.+)$/i.exec(r['중분류']);
    const subRaw = r['소분류'] ?? '';
    const s = subRaw ? /^([PM])\s*(\d+)-(\d+)\s+(.+)$/i.exec(subRaw) : null;
    if (!titles.has(ms)) errors.push(`${where}: Master Plan에 "${ms}" Key Initiative가 없습니다.`);
    if (!Number.isInteger(stage) || stage < 1 || stage > AP_MAX_PHASES) { errors.push(`${where}: Phase는 1~${AP_MAX_PHASES} 숫자여야 합니다.`); continue; }
    const plan = plans.get(ms) ?? { cats: new Map(), goals: [], phases: 0 };
    plan.phases = Math.max(plan.phases, stage);
    plans.set(ms, plan);
    if (MILESTONE_WORDS.includes(r['중분류'].trim().toLowerCase())) {
      plan.goals[stage - 1] = r['내용'] ?? '';
      continue;
    }
    if (!m) { errors.push(`${where}: 중분류는 "P1 원자재", "M2 영업"처럼 적어야 합니다.`); continue; }
    const letter = m[1].toUpperCase();
    const code = `${letter}${Number(m[2])}`;
    if (subRaw && !s) { errors.push(`${where}: 소분류는 "P1-1 조달처"처럼 적어야 합니다.`); continue; }
    if (s && `${s[1].toUpperCase()}${Number(s[2])}` !== code) { errors.push(`${where}: 소분류 "${subRaw}"가 중분류 ${code}에 속하지 않습니다.`); continue; }
    const key = `${stage}|${code}`;
    const cat = plan.cats.get(key) ?? { stage, side: AP_SIDE[letter], code, no: Number(m[2]), name: m[3].trim(), subs: [] };
    plan.cats.set(key, cat);
    if (s) {
      const sub = { code: `${code}-${Number(s[3])}`, no: Number(s[3]), name: s[4].trim(), desc: r['설명'] ?? '', text: r['내용'] ?? '' };
      sub.track = Object.fromEntries(AP_TRACK.map((k) => [k, dayText(r[k] ?? (k === '예산/비용' ? r['예산'] : '') ?? '')]).filter(([, v]) => v));
      // 엑셀을 직접 고쳤을 때도 화면에서 저장할 때와 같은 규칙으로 검사한다 (틀린 값은 줄 번호와 함께 빌드를 멈춤)
      const t = sub.track;
      const at = `${where} (${sub.code} ${sub.name})`;
      if (cat.subs.some((x) => x.code === sub.code)) { errors.push(`${at}: 같은 Phase·중분류에 ${sub.code}가 두 번 있습니다.`); continue; }
      if (t['상태'] && !AP_STATUS.includes(t['상태'])) errors.push(`${at}: 상태 "${t['상태']}"은(는) ${AP_STATUS.join(' · ')} 중 하나여야 합니다.`);
      if (t['담당자 이메일'] && !RE_EMAIL.test(t['담당자 이메일'])) errors.push(`${at}: 담당자 이메일 "${t['담당자 이메일']}"이(가) name@example.com 꼴이 아닙니다.`);
      if (t['연락처'] && !RE_PHONE.test(t['연락처'])) errors.push(`${at}: 연락처 "${t['연락처']}"이(가) 010-1234-5678 꼴이 아닙니다.`);
      for (const k of ['시작일', '종료일']) if (t[k] && !isDay(t[k])) errors.push(`${at}: ${k} "${t[k]}"은(는) 2027-03-01 꼴의 실제 날짜여야 합니다.`);
      if (t['시작일'] && t['종료일'] && isDay(t['시작일']) && isDay(t['종료일']) && t['시작일'] > t['종료일']) errors.push(`${at}: 종료일이 시작일보다 앞입니다.`);
      // 진행 관리를 적기 시작한 소분류의 필수 칸이 비어 있으면 알림만 (빌드는 멈추지 않음: 예전에 적은 줄이 있어도 사이트는 보여야 하므로)
      const lack = AP_TRACK_REQUIRED.filter((k) => Object.keys(t).length && !t[k]);
      if (lack.length) warnings.push(`${at}: 필수 항목이 비어 있습니다 — ${lack.join(', ')}`);
      cat.subs.push(sub);
    }
  }
  if (errors.length) throw new Error('엑셀 내용에 문제가 있습니다.\n  - ' + errors.join('\n  - '));
  plans.warnings = warnings;
  return plans;
}

function newActionPlanWorkbook(rows = []) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Action Plan');
  ws.columns = AP_COLS.map(({ header, width }) => ({ header, width }));
  AP_COLS.forEach((c, i) => (ws.getCell(1, i + 1).note = c.note));
  for (const r of rows) ws.addRow(r);
  for (const c of [5, 6]) ws.getColumn(c).alignment = { wrapText: true, vertical: 'top' };
  styleHeader(ws);
  ws.autoFilter = { from: 'A1', to: { row: 1, column: AP_COLS.length } };
  return wb;
}

export async function writeActionPlanFile(file, rows) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await newActionPlanWorkbook(rows).xlsx.writeFile(file);
}

// Action Plan 엑셀에 한 Key Initiative의 새 Phase 줄들을 넣는다 (통합 문서만 고침, 저장은 부르는 쪽에서).
//   - 그 Key Initiative의 Phase가 하나도 없으면 Phase 1: 엑셀에 쓰인 중분류(없으면 기본 12개)와, 다른 Key Initiative에 쓰인 소분류·설명 (내용은 비움)
//   - 있으면 마지막 Phase 다음 번호: 마지막 Phase의 중분류·소분류·설명을 그대로 (내용은 비움; 마지막 Phase에 소분류가 없으면 위처럼 채움)
//   - 그리고 그 Phase의 Milestone 줄 하나 (내용 비움 → 화면에 "입력 전")
// 넣는 자리는 그 Key Initiative의 마지막 줄 바로 아래 (없으면 맨 아래). 새 Phase 번호를 돌려준다.
function addPhaseRows(wb, initiative) {
  const ws = wb.worksheets[0];
  const heads = {};
  ws.getRow(1).eachCell((c, i) => (heads[cellText(c.value)] = i));
  const iCol = heads[nameCol(ws)], pCol = heads[phaseCol(ws)], cCol = heads['중분류'], sCol = heads['소분류'], dCol = heads['설명'];
  if (!iCol || !pCol || !cCol || !sCol) throw new Error('Action Plan 엑셀의 1행 머리글이 바뀌었습니다. 엑셀을 확인해 주세요.');
  const isMilestone = (v) => MILESTONE_WORDS.includes(v.trim().toLowerCase());
  let last = 0, lastRow = 0;
  const allCats = new Set();
  const catalog = new Map(); // 중분류 → Map(소분류 기호 → {sub, desc}): 엑셀 안 다른 Key Initiative들에 쓰인 소분류·설명 (처음 나온 것)
  const rows = [];
  ws.eachRow((row, r) => {
    if (r === 1) return;
    const cat = cellText(row.getCell(cCol).value);
    if (cat && !isMilestone(cat)) {
      allCats.add(cat);
      const sub = cellText(row.getCell(sCol).value);
      const code = /^\S+/.exec(sub)?.[0];
      if (code) {
        if (!catalog.has(cat)) catalog.set(cat, new Map());
        const m = catalog.get(cat);
        if (!m.has(code)) m.set(code, { sub, desc: dCol ? cellText(row.getCell(dCol).value) : '' });
      }
    }
    if (cellText(row.getCell(iCol).value) !== initiative) return;
    const p = Number(cellText(row.getCell(pCol).value));
    lastRow = r;
    if (Number.isInteger(p)) last = Math.max(last, p);
    rows.push({ p, cat, sub: cellText(row.getCell(sCol).value), desc: dCol ? cellText(row.getCell(dCol).value) : '' });
  });
  const phase = last + 1;
  if (phase > AP_MAX_PHASES) throw new Error(`Phase는 ${AP_MAX_PHASES}개까지 만들 수 있습니다.`);
  const vals = (cat, sub = '', desc = '') => {
    const v = [];
    v[iCol] = initiative; v[pCol] = phase; v[cCol] = cat;
    if (sub) v[sCol] = sub;
    if (dCol && desc) v[dCol] = desc;
    return v;
  };
  let add;
  // 바로 앞 Phase에 소분류가 하나도 없으면(예전에 중분류만 만든 Phase) 복사할 것이 없으므로 Phase 1처럼 채운다
  const prevSubs = rows.some((x) => x.p === last && x.sub && !isMilestone(x.cat));
  if (last === 0 || !prevSubs) {
    // 기호 순서로 (P 먼저, 번호 순)
    const key = (c) => { const m = /^([PM])\s*(\d+)/i.exec(c); return m ? (m[1].toUpperCase() === 'P' ? 0 : 1000) + Number(m[2]) : 9999; };
    const cats = allCats.size ? [...allCats].sort((a, b) => key(a) - key(b)) : AP_DEFAULT_CATS;
    // 중분류마다 엑셀에 쓰인 소분류·설명을 번호 순으로 붙인다 (소분류가 없는 중분류는 중분류만, 내용은 비움)
    const subNo = (s) => Number(/-(\d+)/.exec(s)?.[1] ?? 9999);
    add = cats.flatMap((c) => {
      const subs = [...(catalog.get(c)?.values() ?? [])].sort((a, b) => subNo(a.sub) - subNo(b.sub));
      return subs.length ? subs.map((s) => vals(c, s.sub, s.desc)) : [vals(c)];
    });
  } else {
    add = rows.filter((x) => x.p === last && x.cat && !isMilestone(x.cat)).map((x) => vals(x.cat, x.sub, x.desc));
  }
  add.push(vals('Milestone'));
  if (lastRow) ws.insertRows(lastRow + 1, add, 'i');
  else add.forEach((v) => ws.addRow(v));
  return phase;
}

// 관리자 권한의 Phase ×: 그 Key Initiative의 Phase 하나를 지운다 (그 Phase의 소분류·내용·Milestone 줄 모두).
// 뒤 Phase들은 번호를 하나씩 당긴다 (Phase #03을 지우면 #04 → #03). 마지막 남은 Phase를 지우면 그 Key Initiative는 다시 "준비 중".
export async function deleteActionPlanPhase(pageId, input = {}) {
  if (!/^[a-z0-9-]+$/.test(pageId)) throw new Error('페이지 이름이 올바르지 않습니다.');
  const { start, end } = await readBizplanPage(pageId);
  const initiative = String(input.initiative ?? '').trim();
  const phase = Number(input.phase);
  const file = path.join(ACTION_DIR, `${pageId}.xlsx`);
  if (!fs.existsSync(file)) throw new Error(`action-plan/${pageId}.xlsx 파일이 없습니다.`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.worksheets[0];
  const heads = {};
  ws.getRow(1).eachCell((c, i) => (heads[cellText(c.value)] = i));
  const iCol = heads[nameCol(ws)], pCol = heads[phaseCol(ws)], tCol = heads['내용'];
  if (!iCol || !pCol) throw new Error('Action Plan 엑셀의 1행 머리글이 바뀌었습니다. 엑셀을 확인해 주세요.');
  const phases = new Set();
  const remove = [];
  let filled = 0;
  ws.eachRow((row, r) => {
    if (r === 1 || cellText(row.getCell(iCol).value) !== initiative) return;
    const p = Number(cellText(row.getCell(pCol).value));
    phases.add(p);
    if (p === phase) {
      remove.push(r);
      if (tCol && cellText(row.getCell(tCol).value)) filled++;
    } else if (p > phase) row.getCell(pCol).value = p - 1;
  });
  if (!remove.length) throw new Error(`"${initiative}"에 Phase #${phaseNo(phase)}가 없습니다. 화면을 새로 고친 뒤 다시 해 주세요.`);
  // 가장 마지막 Phase만 지울 수 있다 (중간 Phase를 지워 번호가 바뀌는 일이 없게)
  const last = Math.max(...phases);
  if (phase !== last) throw new Error(`가장 마지막 Phase(#${phaseNo(last)})만 지울 수 있습니다.`);
  for (const r of remove.reverse()) ws.spliceRows(r, 1);
  purgeLog(wb, initiative, phase); // 지운 Phase의 변경 기록도 함께 (같은 번호로 다시 만들었을 때 옛 기록이 따라붙지 않게)
  const mp = new ExcelJS.Workbook();
  await mp.xlsx.readFile(path.join(MASTER_DIR, `${pageId}.xlsx`));
  const { events } = parseMasterPlan(mp, `master-plan/${pageId}.xlsx`, start, end);
  parseActionPlan(wb, `action-plan/${pageId}.xlsx`, events);
  backupFile(file, `action-plan-${pageId}`);
  try {
    await wb.xlsx.writeFile(file);
  } catch (err) {
    throw busy(err);
  }
  const more = Math.max(...phases) > phase ? ' 뒤 Phase들의 번호를 하나씩 당겼습니다.' : phases.size === 1 ? ' 이제 Action Plan은 "준비 중"입니다.' : '';
  return { message: `"${initiative}"의 Phase #${phaseNo(phase)}를 지웠습니다 (${remove.length}줄${filled ? `, 적어 둔 내용 ${filled}개 포함` : ''}).${more}` };
}

// 관리자 권한의 "+ Phase" 버튼: 그 Key Initiative에 Phase 하나를 더한다 (Milestone 줄도 함께).
export async function addActionPlanPhase(pageId, input = {}) {
  if (!/^[a-z0-9-]+$/.test(pageId)) throw new Error('페이지 이름이 올바르지 않습니다.');
  const { start, end } = await readBizplanPage(pageId);
  const initiative = String(input.initiative ?? '').trim();
  const mp = new ExcelJS.Workbook();
  await mp.xlsx.readFile(path.join(MASTER_DIR, `${pageId}.xlsx`));
  const { events } = parseMasterPlan(mp, `master-plan/${pageId}.xlsx`, start, end);
  if (!events.some((e) => e.title === initiative)) throw new Error(`"${initiative}" Key Initiative를 찾지 못했습니다. 화면을 새로 고친 뒤 다시 해 주세요.`);
  const file = path.join(ACTION_DIR, `${pageId}.xlsx`);
  let wb;
  if (fs.existsSync(file)) { wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(file); }
  else wb = newActionPlanWorkbook();
  const phase = addPhaseRows(wb, initiative);
  parseActionPlan(wb, `action-plan/${pageId}.xlsx`, events);
  backupFile(file, `action-plan-${pageId}`);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await wb.xlsx.writeFile(file);
  } catch (err) {
    throw busy(err);
  }
  return { phase, message: `"${initiative}"에 Phase #${phaseNo(phase)} · Milestone #${phaseNo(phase)}를 새로 만들었습니다.` };
}

// 관리자 권한의 Milestone 설정 버튼(상자 오른쪽 아래 ⚙): 그 Key Initiative·Phase의 Milestone 줄 "내용" 칸을 고친다.
// Milestone 줄이 없으면 그 Phase의 마지막 줄 바로 아래에 새로 만든다. 비워서 저장하면 화면에 "입력 전".
export async function setActionPlanMilestone(pageId, input = {}) {
  if (!/^[a-z0-9-]+$/.test(pageId)) throw new Error('페이지 이름이 올바르지 않습니다.');
  const { start, end } = await readBizplanPage(pageId);
  const initiative = String(input.initiative ?? '').trim();
  const phase = Number(input.phase);
  const text = String(input.text ?? '').replace(/\r\n?/g, '\n').trim();
  if (text.length > 300) throw new Error('Milestone은 300자까지 적어 주세요.');
  const file = path.join(ACTION_DIR, `${pageId}.xlsx`);
  if (!fs.existsSync(file)) throw new Error(`action-plan/${pageId}.xlsx 파일이 없습니다.`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.worksheets[0];
  const heads = {};
  ws.getRow(1).eachCell((c, i) => (heads[cellText(c.value)] = i));
  const iCol = heads[nameCol(ws)], pCol = heads[phaseCol(ws)], cCol = heads['중분류'], tCol = heads['내용'];
  if (!iCol || !pCol || !cCol || !tCol) throw new Error('Action Plan 엑셀의 1행 머리글이 바뀌었습니다. 엑셀을 확인해 주세요.');
  let msRow = 0, lastRow = 0;
  ws.eachRow((row, r) => {
    if (r === 1 || cellText(row.getCell(iCol).value) !== initiative || Number(cellText(row.getCell(pCol).value)) !== phase) return;
    lastRow = r;
    if (!msRow && MILESTONE_WORDS.includes(cellText(row.getCell(cCol).value).trim().toLowerCase())) msRow = r;
  });
  if (!lastRow) throw new Error(`"${initiative}"에 Phase #${phaseNo(phase)}가 없습니다. 화면을 새로 고친 뒤 다시 해 주세요.`);
  if (msRow) ws.getRow(msRow).getCell(tCol).value = text || null;
  else {
    const vals = [];
    vals[iCol] = initiative; vals[pCol] = phase; vals[cCol] = 'Milestone'; vals[tCol] = text || null;
    ws.insertRow(lastRow + 1, vals.slice(1), 'i');
  }
  const mp = new ExcelJS.Workbook();
  await mp.xlsx.readFile(path.join(MASTER_DIR, `${pageId}.xlsx`));
  const { events } = parseMasterPlan(mp, `master-plan/${pageId}.xlsx`, start, end);
  parseActionPlan(wb, `action-plan/${pageId}.xlsx`, events);
  backupFile(file, `action-plan-${pageId}`);
  try {
    await wb.xlsx.writeFile(file);
  } catch (err) {
    throw busy(err);
  }
  return { message: `"${initiative}"의 Milestone #${phaseNo(phase)}를 ${text ? '저장했습니다' : '비웠습니다 ("입력 전")'}.` };
}

// Action Plan 피시본: 위 Product (P) 영역, 아래 Management (M) 영역.
// 백본은 Phase마다 화살표 하나씩, 각 화살표 바로 뒤에 그 Phase에서 달성할 목표(Milestone) 상자.
// 중분류 상자 왼쪽에서 가시가 나와 백본으로, 소분류는 중분류 상자 아래로 늘어뜨린다.
// meta: { pageId, title } — 관리자 모드에서 + 버튼으로 소분류를 더할 때 쓴다
// Master Plan Key Initiative 상자 상태: 비활성(Phase 없음) / 활성(진행 중) / 완료(소분류가 하나 이상 있고 모든 Phase의 소분류 상태가 모두 "완료")
function kiState(plan) {
  if (!plan?.phases) return { cls: 'is-inactive', tip: 'Action Plan 준비 중 (Phase 없음)' };
  const subs = [...plan.cats.values()].flatMap((c) => c.subs);
  const done = subs.filter((s) => s.track?.['상태'] === '완료').length;
  if (subs.length && done === subs.length) return { cls: 'is-active is-done', tip: `Action Plan 완료 (소분류 ${subs.length}개 모두 완료)` };
  let now = plan.phases;
  for (let n = 1; n <= plan.phases; n++) {
    const ss = [...plan.cats.values()].filter((c) => c.stage === n).flatMap((c) => c.subs);
    if (!ss.length || ss.some((s) => s.track?.['상태'] !== '완료')) { now = n; break; }
  }
  return { cls: 'is-active', phase: now, tip: `Action Plan Phase #${phaseNo(now)} 진행중 (소분류 완료 ${done}/${subs.length})` };
}

function renderActionFishbone(plan, meta = {}) {
  const cats = [...plan.cats.values()];
  const cell = (side, n) => {
    const items = cats.filter((c) => c.side === side && c.stage === n).sort((a, b) => a.no - b.no);
    const list = items
      .map((c) => {
        // 진행 관리 값(담당자·시작일·종료일·상태·예산)이 하나라도 있는 소분류 = 상자(제목 = 소분류 이름, 설명적 기재 = 담당자 · ~종료일,
        // 상태 그림은 상자 왼쪽 위). 나머지 소분류는 회색 글씨로 쉼표 이어 적기(중분류 오른쪽).
        // 상자는 중분류 상자 아래에서 직각으로 꺾여 나온 선(.ap-rail + 상자마다 가지)에 매달려 아래로 쌓인다
        const sorted = [...c.subs].sort((a, b) => a.no - b.no);
        const isCard = (s) => Object.keys(s.track ?? {}).length > 0;
        const subHtml = (s) => {
            // 담당자 이메일·연락처(개인정보)는 개발 서버(편집 창이 읽음)에서만 화면에 담는다. 배포용 빌드의 HTML에는 넣지 않는다
            const shown = Object.fromEntries(Object.entries(s.track ?? {}).filter(([k]) => process.env.BIZPLAN_DEV === '1' || !AP_PRIVATE.includes(k)));
            const track = Object.entries(shown).map(([k, v]) => `${k}: ${v}`).join('\n');
            const tip = [s.desc ? `${s.code} ${s.name}: ${s.desc}` : (track ? `${s.code} ${s.name}` : ''), track].filter(Boolean).join('\n');
            const text = s.text ? `<span class="ap-text">${multiline(s.text)}</span>` : '';
            const t = shown;
            const st = AP_STATUS_KEY[t['상태']];
            // 누르면 모달 창: 일반은 자세히 보기(bizplan.js ⑧, 진행 관리 상자만), 관리자는 편집 창(⑥, 회색 글씨 소분류도). 내용을 data-info(JSON)에 담는다
            const info = { code: s.code, name: s.name, cat: `${c.code} ${c.name}`, phase: phaseNo(n), desc: s.desc, text: s.text, st, ...t };
            if (!isCard(s)) return `<li class="ap-sub" data-code="${escapeHtml(s.code)}"${tip ? ` title="${escapeHtml(tip)}"` : ''} data-info="${escapeHtml(JSON.stringify(info))}"><span class="ap-sub-name">${escapeHtml(s.name)}</span>${text}</li>`;
            const cap = [t['담당자'], t['종료일'] ? `~ ${t['종료일']}` : ''].filter(Boolean).join(' · ');
            return `<li class="ap-sub ap-card" data-code="${escapeHtml(s.code)}" title="${escapeHtml(tip)}" tabindex="0" role="button" aria-haspopup="dialog" data-info="${escapeHtml(JSON.stringify(info))}"><span class="ap-card-name">${escapeHtml(s.name)}</span>${cap ? `<span class="ap-card-cap">${escapeHtml(cap)}</span>` : ''}${text}${st ? `<span class="st-ico ap-st" data-st="${st}" role="img" aria-label="상태: ${escapeHtml(t['상태'])}"></span>` : ''}</li>`;
        };
        const plain = sorted.filter((s) => !isCard(s)).map(subHtml).join('');
        const cards = sorted.filter(isCard).map(subHtml).join('');
        const label = `${c.code} ${c.name}`;
        const act = `${label}에 소분류 및 진행 관리사항 작성하기`;
        // 중분류 상자 오른쪽 = 회색 글씨 소분류, 아래 = 진행 관리 상자들, 맨 아래 = + 버튼(관리자 모드에서만 보임)
        // 진행 관리 상자가 없으면 + 버튼은 중분류 상자 바로 아래, 있으면 마지막 상자 아래 (세로선 끝)
        const add = `<button type="button" class="ap-add" data-phase="${n}" data-cat="${escapeHtml(c.code)}" data-label="${escapeHtml(label)}" title="${escapeHtml(act)}" aria-label="${escapeHtml(`${act} (Phase #${phaseNo(n)})`)}">+</button>`;
        return `<li class="ap-item${cards ? ' has-cards' : ''}"><div class="ap-head"><div class="ap-cat"><span class="ap-code">${escapeHtml(c.code)}</span><span class="ap-cat-name">${escapeHtml(c.name)}</span></div>${cards ? '' : add}</div>${plain ? `<ul class="ap-subs">${plain}</ul>` : ''}${cards ? `<span class="ap-rail" aria-hidden="true"></span><ul class="ap-cards">${cards}</ul>${add}` : ''}</li>`;
      })
      .join('');
    return `<div class="ap-cell ap-${side === 'Product' ? 'up' : 'down'}" data-phase="${n}" style="grid-column:${n + 1}">${items.length ? `<ul class="ap-items">${list}</ul>` : ''}</div>`;
  };
  const nums = Array.from({ length: Math.max(1, plan.phases) }, (_, i) => i + 1);
  const goal = (n) => {
    const text = plan.goals[n - 1];
    return `<div class="ap-goal">
                      <span class="ap-goal-label">Milestone #${phaseNo(n)}</span>
                      ${text ? `<span class="ap-goal-text">${multiline(text)}</span>` : '<span class="ap-goal-text is-empty">입력 전</span>'}
                      <button type="button" class="ap-goal-set" data-phase="${n}" title="Milestone #${phaseNo(n)} 입력" aria-label="Milestone #${phaseNo(n)} 입력"><svg viewBox="0 0 24 24" width="11" height="11" aria-hidden="true"><path fill="currentColor" d="M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3h-4l-.4 2.9a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.4 7.4 0 0 0 1.7 1L11 21h4l.4-2.9a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.5L19.4 13zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg></button>
                    </div>`;
  };
  return `<div class="ap-fish-wrap" tabindex="0" aria-label="Action Plan 피시본, 옆으로 밀어서 봅니다">
              <div class="ap-fish" style="--ap-stages:${nums.length}" data-page="${escapeHtml(meta.pageId ?? '')}" data-initiative="${escapeHtml(meta.title ?? '')}">
                ${nums.map((n) => `<div class="ap-zone ap-zone-up${n === 1 ? ' is-first' : ''}" style="grid-column:${n + 1}" aria-hidden="true"></div>
                <div class="ap-zone ap-zone-down${n === 1 ? ' is-first' : ''}" style="grid-column:${n + 1}" aria-hidden="true"></div>`).join('\n                ')}
                <div class="ap-side ap-side-up"><span>Product</span><span class="ap-side-code">(P)</span></div>
                ${nums.map((n) => cell('Product', n)).join('')}
                <div class="ap-spine">
                  ${nums.map((n) => `<div class="ap-stage${n === 1 ? ' is-first' : ''}" data-phase="${n}">
                    <div class="ap-arrow"><span class="ap-stage-no">Phase #${phaseNo(n)}</span>${plan.phases && n === plan.phases ? `<button type="button" class="ap-del-phase" data-phase="${n}" title="Phase #${phaseNo(n)} 삭제" aria-label="Phase #${phaseNo(n)} 삭제">×</button>` : ''}</div>
                    ${goal(n)}
                  </div>`).join('')}
                </div>
                <div class="ap-side ap-side-down"><span>Management</span><span class="ap-side-code">(M)</span></div>
                ${nums.map((n) => cell('Management', n)).join('')}
              </div>
            </div>`;
}

// 페이지 파일에서 Master Plan 기간을 읽는다 (bizplan 유형만)
async function readBizplanPage(pageId) {
  const file = path.join(PAGES_DATA, `${pageId}.xlsx`);
  if (!fs.existsSync(file)) throw new Error(`${pageId} 페이지 파일이 없습니다.`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const info = Object.fromEntries(readSheet(wb, '페이지', ['항목', '값'], `pages/${pageId}.xlsx`).map((r) => [r['항목'], r['값']]));
  if (info['유형'] !== 'bizplan') throw new Error(`${pageId} 페이지는 Master Plan을 쓰지 않습니다.`);
  return yearRange(info, `pages/${pageId}.xlsx`);
}

// 바꾸기 전 파일을 data/backups/에 남긴다
function backupFile(file, name) {
  if (!fs.existsSync(file)) return;
  const backups = path.join(DATA, 'backups');
  fs.mkdirSync(backups, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  fs.copyFileSync(file, path.join(backups, `${name}-${stamp}.xlsx`));
}
const busy = (err) => (/EBUSY|EPERM/.test(err.message) ? new Error('엑셀 파일이 열려 있어 저장하지 못했습니다. 엑셀에서 파일을 닫고 다시 해 주세요.') : err);

// 관리자 모드(로컬 개발 서버)에서 Master Plan의 Key Initiative를 더하고, 지우고, 옮긴다.
//   add:    { year, title }                      → 그 해의 마지막 Key Initiative 뒤에 넣는다
//   delete: { year, title }                      → 지운다. Action Plan에 그 Key Initiative 줄이 있으면 함께 지운다
//   move:   { year, title, target, after }       → target(다른 Key Initiative 이름)의 앞(after=false)이나 뒤로. 연도는 target의 연도가 된다
//           { year, title, toYear }              → toYear 연도 칸에 놓으면 그 해의 맨 뒤로
//   edit:   { year, title, newTitle, newYear }   → 이름·연도 고치기 (연도가 바뀌면 그 해의 맨 뒤로, Action Plan 이름도 함께)
// 이름은 Action Plan과 이어지는 열쇠라서 페이지 안에서 겹치면 안 된다.
// 바꾸기 전 파일은 data/backups/에 남긴다. 틀리면 아무것도 바꾸지 않고 오류를 던진다.
export async function editMasterPlan(pageId, input = {}) {
  if (!/^[a-z0-9-]+$/.test(pageId)) throw new Error('페이지 이름이 올바르지 않습니다.');
  const { start, end } = await readBizplanPage(pageId);
  const file = path.join(MASTER_DIR, `${pageId}.xlsx`);
  if (!fs.existsSync(file)) throw new Error(`master-plan/${pageId}.xlsx 파일이 없습니다.`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const events = parseMasterPlan(wb, `master-plan/${pageId}.xlsx`, start, end).events.map(({ year, title }) => ({ year, title }));

  const op = String(input.op ?? '');
  const title = String(input.title ?? '').trim();
  const year = Number(input.year);
  const checkYear = (y) => {
    if (!Number.isInteger(y) || y < start || y > end) throw new Error(`연도는 ${start}~${end} 사이에서 골라 주세요.`);
  };
  const find = (t, y) => {
    const i = events.findIndex((e) => e.title === t && (y === undefined || e.year === y));
    if (i < 0) throw new Error(`"${t}" Key Initiative를 찾지 못했습니다. 화면을 새로 고친 뒤 다시 해 주세요.`);
    return i;
  };
  // 그 해의 마지막 Key Initiative 바로 뒤 (그 해에 없으면 앞 해들의 마지막 뒤)
  const endOfYear = (y) => {
    let at = 0;
    events.forEach((e, i) => { if (e.year <= y) at = i + 1; });
    return at;
  };

  let message;
  let apRemoved = 0;
  if (op === 'add') {
    checkYear(year);
    if (!title) throw new Error('Key Initiative 이름을 적어 주세요.');
    if (/[\r\n]/.test(title) || title.length > 40) throw new Error('Key Initiative 이름은 한 줄, 40자까지 적어 주세요.');
    if (events.some((e) => e.title === title)) throw new Error(`"${title}"은(는) 이미 있습니다. Action Plan과 이름으로 이어지므로 다른 이름을 적어 주세요.`);
    events.splice(endOfYear(year), 0, { year, title });
    message = `${year}년에 "${title}"을(를) 더했습니다.`;
  } else if (op === 'delete') {
    const i = find(title, year);
    events.splice(i, 1);
    if (!events.length) throw new Error('Key Initiative가 하나는 있어야 합니다.');
    message = `"${title}"을(를) 지웠습니다.`;
  } else if (op === 'move') {
    const target = input.target == null ? null : String(input.target);
    if (target === title) throw new Error('같은 자리입니다.');
    const [moved] = events.splice(find(title, year), 1);
    let toYear, at;
    if (target !== null) {
      const t = events.findIndex((e) => e.title === target);
      if (t < 0) throw new Error(`"${target}" Key Initiative를 찾지 못했습니다. 화면을 새로 고친 뒤 다시 해 주세요.`);
      toYear = events[t].year;
      at = input.after ? t + 1 : t;
    } else {
      toYear = Number(input.toYear);
      checkYear(toYear);
      at = endOfYear(toYear);
    }
    moved.year = toYear;
    events.splice(at, 0, moved);
    message = year === toYear ? `"${title}"의 순서를 바꿨습니다.` : `"${title}"을(를) ${toYear}년으로 옮겼습니다.`;
  } else if (op === 'edit') {
    // 상자 오른쪽 아래 설정 버튼: 이름·연도 고치기. 이름이 바뀌면 Action Plan 줄의 Key Initiative 이름도 함께 바꾼다
    const newTitle = String(input.newTitle ?? '').trim();
    const newYear = Number(input.newYear);
    checkYear(newYear);
    if (!newTitle) throw new Error('Key Initiative 이름을 적어 주세요.');
    if (/[\r\n]/.test(newTitle) || newTitle.length > 40) throw new Error('Key Initiative 이름은 한 줄, 40자까지 적어 주세요.');
    const i = find(title, year);
    if (newTitle !== title && events.some((e) => e.title === newTitle)) throw new Error(`"${newTitle}"은(는) 이미 있습니다. Action Plan과 이름으로 이어지므로 다른 이름을 적어 주세요.`);
    if (newTitle === title && newYear === year) throw new Error('바뀐 내용이 없습니다.');
    const [ev] = events.splice(i, 1);
    ev.title = newTitle;
    if (newYear === year) events.splice(i, 0, ev); // 연도가 같으면 자리 그대로
    else { ev.year = newYear; events.splice(endOfYear(newYear), 0, ev); } // 연도가 바뀌면 그 해의 맨 뒤로
    const parts = [];
    if (newTitle !== title) parts.push(`이름을 "${newTitle}"(으)로`);
    if (newYear !== year) parts.push(`연도를 ${newYear}년으로`);
    message = `"${title}"의 ${parts.join(', ')} 바꿨습니다.`;
  } else throw new Error('알 수 없는 작업입니다.');

  // 지운 Key Initiative의 Action Plan 줄도 함께 지운다 (이름이 맞지 않으면 빌드가 멈추므로)
  const apFile = path.join(ACTION_DIR, `${pageId}.xlsx`);
  let ap = null;
  // 새 Key Initiative의 Action Plan은 만들지 않는다 (화면에 "준비 중", 관리자가 "+ Phase"로 Phase #01부터 만든다)
  if (op === 'delete' && fs.existsSync(apFile)) {
    ap = new ExcelJS.Workbook();
    await ap.xlsx.readFile(apFile);
    const ws = ap.worksheets[0];
    const col = nameCol(ws);
    let ci = 0;
    ws.getRow(1).eachCell((c, i) => { if (cellText(c.value) === col) ci = i; });
    const rows = [];
    ws.eachRow((row, r) => { if (r > 1 && cellText(row.getCell(ci).value) === title) rows.push(r); });
    for (const r of rows.reverse()) ws.spliceRows(r, 1);
    apRemoved = rows.length;
    purgeLog(ap, title); // 그 Key Initiative의 변경 기록도 함께
    if (apRemoved) message += ` (Action Plan ${apRemoved}줄도 함께 지움)`;
    else ap = null;
  }
  // 이름을 바꾸면 Action Plan 줄의 Key Initiative 이름도 함께 바꾼다 (이름이 열쇠)
  const newName = op === 'edit' ? String(input.newTitle ?? '').trim() : '';
  if (newName && newName !== title && fs.existsSync(apFile)) {
    ap = new ExcelJS.Workbook();
    await ap.xlsx.readFile(apFile);
    const ws = ap.worksheets[0];
    const col = nameCol(ws);
    let ci = 0;
    ws.getRow(1).eachCell((c, i) => { if (cellText(c.value) === col) ci = i; });
    let n = 0;
    ws.eachRow((row, r) => { if (r > 1 && cellText(row.getCell(ci).value) === title) { row.getCell(ci).value = newName; n++; } });
    // 변경 기록 시트의 이름도 (소분류 편집 창의 기록이 끊기지 않게)
    ap.getWorksheet(AP_LOG_SHEET)?.eachRow((row, r) => { if (r > 1 && cellText(row.getCell(2).value) === title) row.getCell(2).value = newName; });
    if (n) message += ` (Action Plan ${n}줄의 이름도 함께 바꿈)`;
    else ap = null;
  }
  // 쓰기 전에 Action Plan과 맞는지 검사
  if (ap || fs.existsSync(apFile)) {
    let check = ap;
    if (!check) { check = new ExcelJS.Workbook(); await check.xlsx.readFile(apFile); }
    parseActionPlan(check, `action-plan/${pageId}.xlsx`, events);
  }

  backupFile(file, `master-plan-${pageId}`);
  try {
    await writeMasterPlanFile(file, events);
    if (ap) {
      backupFile(apFile, `action-plan-${pageId}`);
      fs.mkdirSync(path.dirname(apFile), { recursive: true });
      await ap.xlsx.writeFile(apFile);
    }
  } catch (err) {
    throw busy(err);
  }
  return { message, count: events.length, apRemoved };
}

// 변경 기록: Action Plan 엑셀의 두 번째 시트. 화면의 "진행 사항 관리" 창에서 만들기·고치기·지우기를 할 때마다 한 줄.
// 엑셀을 직접 고친 것은 기록되지 않는다. 창 맨 아래에 읽기 전용으로 보인다 (readActionPlanSubLog)
export const AP_LOG_SHEET = '변경 기록';
const AP_LOG_COLS = [
  { header: '시각', width: 17 },
  { header: 'Key Initiative', width: 14 },
  { header: 'Phase', width: 7 },
  { header: '소분류', width: 8 },
  { header: '작업', width: 8 },
  { header: '바뀐 내용', width: 60 },
  { header: '권한', width: 8 },
];
// 화면 이름 (엑셀 "내용" 칸 = 화면 "진행 사항 기록")
const AP_FIELD_LABEL = { name: '소분류', desc: '설명', text: '진행 사항 기록' };
function nowText() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function addLog(wb, { initiative, phase, code, action, detail, role }) {
  let ws = wb.getWorksheet(AP_LOG_SHEET);
  if (!ws) {
    ws = wb.addWorksheet(AP_LOG_SHEET);
    ws.addRow(AP_LOG_COLS.map((c) => c.header));
    ws.getRow(1).font = { bold: true };
    AP_LOG_COLS.forEach((c, i) => (ws.getColumn(i + 1).width = c.width));
  }
  ws.addRow([nowText(), initiative, phase, code, action, detail, role === 'admin' ? '관리자' : '일반']);
}
// 변경 기록에서 한 Key Initiative(phase를 주면 그 Phase만)의 줄을 지운다
function purgeLog(wb, initiative, phase = null) {
  const ws = wb.getWorksheet(AP_LOG_SHEET);
  if (!ws) return 0;
  const rows = [];
  ws.eachRow((row, r) => {
    if (r === 1 || cellText(row.getCell(2).value) !== initiative) return;
    if (phase === null || Number(cellText(row.getCell(3).value)) === phase) rows.push(r);
  });
  for (const r of rows.reverse()) ws.spliceRows(r, 1);
  return rows.length;
}
const short = (v) => { const t = String(v ?? '').replace(/\s+/g, ' ').trim(); return t ? (t.length > 40 ? t.slice(0, 40) + '…' : t) : '(빈칸)'; };

// 소분류 하나의 변경 기록 (새것부터). 같은 기호가 지워진 적이 있으면 그 뒤 것만
export async function readActionPlanSubLog(pageId, input = {}) {
  if (!/^[a-z0-9-]+$/.test(pageId)) throw new Error('페이지 이름이 올바르지 않습니다.');
  const file = path.join(ACTION_DIR, `${pageId}.xlsx`);
  if (!fs.existsSync(file)) return [];
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.getWorksheet(AP_LOG_SHEET);
  if (!ws) return [];
  const initiative = String(input.initiative ?? '').trim();
  const phase = Number(input.phase);
  const code = String(input.code ?? '').trim().toUpperCase();
  let out = [];
  ws.eachRow((row, r) => {
    if (r === 1) return;
    const v = (i) => cellText(row.getCell(i).value);
    if (v(2) !== initiative || Number(v(3)) !== phase || v(4).toUpperCase() !== code) return;
    if (v(5) === '삭제') { out = []; return; }
    out.push({ time: v(1), action: v(5), detail: v(6), role: v(7) });
  });
  return out.reverse();
}

// 소분류 하나를 Action Plan 엑셀에 더한다 (관리자 모드의 + 버튼, 로컬 개발 서버에서만).
// 같은 Key Initiative·Phase·중분류의 마지막 줄 바로 아래에 "P1-5 이름"처럼 다음 번호로 넣는다.
// 넣은 뒤 전체를 다시 검사하고, 통과하면 이전 파일은 data/backups/에 두고 저장한다. 틀리면 아무것도 바꾸지 않는다.
export async function addActionPlanSub(pageId, input = {}) {
  if (!/^[a-z0-9-]+$/.test(pageId)) throw new Error('페이지 이름이 올바르지 않습니다.');
  const { start, end } = await readBizplanPage(pageId);
  const initiative = String(input.initiative ?? '').trim();
  const phase = Number(input.phase);
  const cat = String(input.cat ?? '').trim().toUpperCase();
  const name = String(input.name ?? '').trim();
  const desc = String(input.desc ?? '').trim();
  const text = String(input.text ?? '').trim();
  if (!name) throw new Error('소분류를 적어 주세요 (필수).');
  if (/[\r\n]/.test(name) || name.length > 30) throw new Error('소분류 이름은 한 줄, 30자까지 적어 주세요.');
  if (/^[PM]\s*\d/i.test(name)) throw new Error('소분류 이름에는 기호(P1-5 같은)를 빼고 이름만 적어 주세요. 기호는 자동으로 붙습니다.');
  if (desc.length > 300) throw new Error('설명은 300자까지 적어 주세요.');
  if (text.length > 1000) throw new Error('진행 사항 기록은 1000자까지 적어 주세요.');
  const track = readTrack(input);
  if (!/^[PM]\d+$/.test(cat) || !Number.isInteger(phase) || phase < 1 || phase > AP_MAX_PHASES) throw new Error('어느 중분류에 더할지 알 수 없습니다. 화면을 새로 고친 뒤 다시 해 주세요.');

  const file = path.join(ACTION_DIR, `${pageId}.xlsx`);
  if (!fs.existsSync(file)) throw new Error(`action-plan/${pageId}.xlsx 파일이 없습니다.`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.worksheets[0];
  const heads = ensureTrackCols(ws);
  const iCol = heads[nameCol(ws)], pCol = heads[phaseCol(ws)], cCol = heads['중분류'], sCol = heads['소분류'], dCol = heads['설명'], tCol = heads['내용'];
  if (!iCol || !pCol || !cCol || !sCol) throw new Error('Action Plan 엑셀의 1행 머리글이 바뀌었습니다. 엑셀을 확인해 주세요.');
  if (text && !tCol) throw new Error('Action Plan 엑셀에 "내용" 칸이 없습니다.');

  let lastRow = 0, maxNo = 0, catLabel = '';
  ws.eachRow((row, r) => {
    if (r === 1) return;
    const m = /^([PM])\s*(\d+)\s+(.+)$/i.exec(cellText(row.getCell(cCol).value));
    if (cellText(row.getCell(iCol).value) !== initiative || Number(cellText(row.getCell(pCol).value)) !== phase) return;
    if (!m || `${m[1].toUpperCase()}${Number(m[2])}` !== cat) return;
    lastRow = r;
    catLabel = cellText(row.getCell(cCol).value);
    const sm = /^[PM]\s*\d+-(\d+)\s+(.+)$/i.exec(cellText(row.getCell(sCol).value));
    if (sm) {
      maxNo = Math.max(maxNo, Number(sm[1]));
      if (sm[2].trim() === name) throw new Error(`"${name}"은(는) 이미 ${catLabel}에 있습니다.`);
    }
  });
  if (!lastRow) throw new Error(`엑셀에서 "${initiative}" Phase #${phaseNo(phase)}의 ${cat} 줄을 찾지 못했습니다.`);

  const code = `${cat}-${maxNo + 1}`;
  const values = [];
  values[iCol] = initiative;
  values[pCol] = phase;
  values[cCol] = catLabel;
  values[sCol] = `${code} ${name}`;
  if (dCol && desc) values[dCol] = desc;
  if (tCol && text) values[tCol] = text;
  for (const k of AP_TRACK) if (track[k]) values[heads[k]] = track[k];
  ws.insertRow(lastRow + 1, values, 'i');
  const filled = [`소분류: ${short(name)}`, ...AP_TRACK.filter((k) => track[k]).map((k) => `${k}: ${short(track[k])}`)];
  if (desc) filled.push('설명 적음');
  if (text) filled.push('진행 사항 기록 적음');
  addLog(wb, { initiative, phase, code, action: '만들기', detail: filled.join('\n'), role: input.role });

  // 더한 뒤 전체 검사 (Master Plan의 Key Initiative 이름과도 맞는지)
  const mp = new ExcelJS.Workbook();
  await mp.xlsx.readFile(path.join(MASTER_DIR, `${pageId}.xlsx`));
  const { events } = parseMasterPlan(mp, `master-plan/${pageId}.xlsx`, start, end);
  parseActionPlan(wb, `action-plan/${pageId}.xlsx`, events);

  backupFile(file, `action-plan-${pageId}`);
  try {
    await wb.xlsx.writeFile(file);
  } catch (err) {
    throw busy(err);
  }
  return { code, name, catLabel, phase };
}

// 소분류 하나를 고친다 ("진행 사항 관리" 창, 일반·관리자 모두, 로컬 개발 서버에서만). 바뀐 칸은 변경 기록 시트에 남긴다.
// Key Initiative·Phase·기호(P1-5)로 줄을 찾아 이름(기호는 그대로)·설명·내용·진행 관리 칸을 바꾼다. 빈 칸은 지운다.
export async function editActionPlanSub(pageId, input = {}) {
  if (!/^[a-z0-9-]+$/.test(pageId)) throw new Error('페이지 이름이 올바르지 않습니다.');
  const { start, end } = await readBizplanPage(pageId);
  const initiative = String(input.initiative ?? '').trim();
  const phase = Number(input.phase);
  const code = String(input.code ?? '').trim().toUpperCase();
  const name = String(input.name ?? '').trim();
  const desc = String(input.desc ?? '').trim();
  const text = String(input.text ?? '').trim();
  if (!name) throw new Error('소분류를 적어 주세요 (필수).');
  if (/[\r\n]/.test(name) || name.length > 30) throw new Error('소분류 이름은 한 줄, 30자까지 적어 주세요.');
  if (/^[PM]\s*\d/i.test(name)) throw new Error('소분류 이름에는 기호(P1-5 같은)를 빼고 이름만 적어 주세요.');
  if (desc.length > 300) throw new Error('설명은 300자까지 적어 주세요.');
  if (text.length > 1000) throw new Error('진행 사항 기록은 1000자까지 적어 주세요.');
  const track = readTrack(input);
  if (!/^[PM]\d+-\d+$/.test(code) || !Number.isInteger(phase) || phase < 1 || phase > AP_MAX_PHASES) throw new Error('어느 소분류를 고칠지 알 수 없습니다. 화면을 새로 고친 뒤 다시 해 주세요.');

  const file = path.join(ACTION_DIR, `${pageId}.xlsx`);
  if (!fs.existsSync(file)) throw new Error(`action-plan/${pageId}.xlsx 파일이 없습니다.`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.worksheets[0];
  const heads = ensureTrackCols(ws);
  const iCol = heads[nameCol(ws)], pCol = heads[phaseCol(ws)], sCol = heads['소분류'], dCol = heads['설명'], tCol = heads['내용'];
  if (!iCol || !pCol || !sCol) throw new Error('Action Plan 엑셀의 1행 머리글이 바뀌었습니다. 엑셀을 확인해 주세요.');
  if (desc && !dCol) throw new Error('Action Plan 엑셀에 "설명" 칸이 없습니다.');
  if (text && !tCol) throw new Error('Action Plan 엑셀에 "내용" 칸이 없습니다.');

  const cat = code.split('-')[0];
  let row = null;
  ws.eachRow((r, n) => {
    if (n === 1) return;
    if (cellText(r.getCell(iCol).value) !== initiative || Number(cellText(r.getCell(pCol).value)) !== phase) return;
    const sm = /^([PM])\s*(\d+)-(\d+)\s+(.+)$/i.exec(cellText(r.getCell(sCol).value));
    if (!sm) return;
    const c = `${sm[1].toUpperCase()}${Number(sm[2])}`;
    if (`${c}-${Number(sm[3])}` === code) row = r;
    else if (c === cat && sm[4].trim() === name) throw new Error(`"${name}"은(는) 이미 ${cat}에 있습니다 (${c}-${Number(sm[3])}).`);
  });
  if (!row) throw new Error(`엑셀에서 "${initiative}" Phase #${phaseNo(phase)}의 ${code}를 찾지 못했습니다. 화면을 새로 고친 뒤 다시 해 주세요.`);

  // 바뀐 칸 (기록용). 엑셀 "내용" 칸 = 화면 "진행 사항 기록"
  const old = (col) => (col ? dayText(cellText(row.getCell(col).value)) : '');
  const before = { name: cellText(row.getCell(sCol).value).replace(/^[PM]\s*\d+-\d+\s+/i, ''), desc: old(dCol), text: old(tCol) };
  const after = { name, desc, text };
  const changes = [];
  for (const k of ['name', 'desc', 'text']) {
    if (before[k] === after[k]) continue;
    changes.push(k === 'name' ? `${AP_FIELD_LABEL[k]}: ${short(before[k])} → ${short(after[k])}` : `${AP_FIELD_LABEL[k]} 고침`);
  }
  for (const k of AP_TRACK) {
    const was = old(heads[k]);
    if (was !== track[k]) changes.push(`${k}: ${short(was)} → ${short(track[k])}`);
  }
  if (!changes.length) throw new Error('바뀐 내용이 없습니다.');
  addLog(wb, { initiative, phase, code, action: '고치기', detail: changes.join('\n'), role: input.role });

  row.getCell(sCol).value = `${code} ${name}`;
  if (dCol) row.getCell(dCol).value = desc || null;
  if (tCol) row.getCell(tCol).value = text || null;
  for (const k of AP_TRACK) row.getCell(heads[k]).value = track[k] || null;

  // 고친 뒤 전체 검사
  const mp = new ExcelJS.Workbook();
  await mp.xlsx.readFile(path.join(MASTER_DIR, `${pageId}.xlsx`));
  const { events } = parseMasterPlan(mp, `master-plan/${pageId}.xlsx`, start, end);
  parseActionPlan(wb, `action-plan/${pageId}.xlsx`, events);

  backupFile(file, `action-plan-${pageId}`);
  try {
    await wb.xlsx.writeFile(file);
  } catch (err) {
    throw busy(err);
  }
  return { code, name, phase };
}

// 소분류 하나를 지운다 (관리자 모드의 편집 창 "삭제", 로컬 개발 서버에서만). 다른 소분류의 기호는 그대로 둔다.
// 그 중분류의 마지막 줄이면 줄은 남기고 소분류·설명·내용·진행 관리 칸만 비운다 (중분류가 사라지지 않게).
export async function deleteActionPlanSub(pageId, input = {}) {
  if (!/^[a-z0-9-]+$/.test(pageId)) throw new Error('페이지 이름이 올바르지 않습니다.');
  const { start, end } = await readBizplanPage(pageId);
  const initiative = String(input.initiative ?? '').trim();
  const phase = Number(input.phase);
  const code = String(input.code ?? '').trim().toUpperCase();
  if (!/^[PM]\d+-\d+$/.test(code) || !Number.isInteger(phase) || phase < 1 || phase > AP_MAX_PHASES) throw new Error('어느 소분류를 지울지 알 수 없습니다. 화면을 새로 고친 뒤 다시 해 주세요.');

  const file = path.join(ACTION_DIR, `${pageId}.xlsx`);
  if (!fs.existsSync(file)) throw new Error(`action-plan/${pageId}.xlsx 파일이 없습니다.`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.worksheets[0];
  const heads = ensureTrackCols(ws);
  const iCol = heads[nameCol(ws)], pCol = heads[phaseCol(ws)], cCol = heads['중분류'], sCol = heads['소분류'];
  if (!iCol || !pCol || !cCol || !sCol) throw new Error('Action Plan 엑셀의 1행 머리글이 바뀌었습니다. 엑셀을 확인해 주세요.');

  const cat = code.split('-')[0];
  let rowNo = 0, name = '', catRows = 0;
  ws.eachRow((r, n) => {
    if (n === 1) return;
    if (cellText(r.getCell(iCol).value) !== initiative || Number(cellText(r.getCell(pCol).value)) !== phase) return;
    const cm = /^([PM])\s*(\d+)\s+/i.exec(cellText(r.getCell(cCol).value));
    if (!cm || `${cm[1].toUpperCase()}${Number(cm[2])}` !== cat) return;
    catRows++;
    const sm = /^([PM])\s*(\d+)-(\d+)\s+(.+)$/i.exec(cellText(r.getCell(sCol).value));
    if (sm && `${sm[1].toUpperCase()}${Number(sm[2])}-${Number(sm[3])}` === code) { rowNo = n; name = sm[4].trim(); }
  });
  if (!rowNo) throw new Error(`엑셀에서 "${initiative}" Phase #${phaseNo(phase)}의 ${code}를 찾지 못했습니다. 화면을 새로 고친 뒤 다시 해 주세요.`);
  addLog(wb, { initiative, phase, code, action: '삭제', detail: `소분류: ${short(name)}`, role: input.role });
  if (catRows > 1) ws.spliceRows(rowNo, 1);
  else {
    const row = ws.getRow(rowNo);
    for (const k of ['소분류', '설명', '내용', ...AP_TRACK]) if (heads[k]) row.getCell(heads[k]).value = null;
  }

  const mp = new ExcelJS.Workbook();
  await mp.xlsx.readFile(path.join(MASTER_DIR, `${pageId}.xlsx`));
  const { events } = parseMasterPlan(mp, `master-plan/${pageId}.xlsx`, start, end);
  parseActionPlan(wb, `action-plan/${pageId}.xlsx`, events);

  backupFile(file, `action-plan-${pageId}`);
  try {
    await wb.xlsx.writeFile(file);
  } catch (err) {
    throw busy(err);
  }
  return { code, name };
}

function yearRange(info, label) {
  const start = Number(info['시작연도'] || 2027);
  const end = Number(info['종료연도'] || 2036);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start > end) {
    throw new Error(`${label} "페이지" 시트: 시작연도·종료연도를 숫자로 바르게 적어 주세요 (예: 2027, 2036).`);
  }
  return { start, end };
}

// 페이지 파일의 "Goal" 시트(없어도 됨, 예전 이름 "목표"도 읽음): 연도 | Goal. 그 해와 다음 해 사이의 원 위에 Goal 상자가 붙는다
// (예: 2027 | 150억원 → 2027년 뒤 원). 시작연도~종료연도. 마지막 해(종료연도) Goal이면 마지막 해 끝(화살촉 바로 앞)에 원을 하나 더 그린다
function readTargets(wb, label, start, end) {
  const sheet = ['Goal', '목표'].find((n) => wb.getWorksheet(n));
  if (!sheet) return [];
  const ws = wb.getWorksheet(sheet);
  const heads = [];
  ws.getRow(1).eachCell((c) => heads.push(cellText(c.value)));
  const col = heads.includes('Goal') ? 'Goal' : '목표';
  const rows = readSheet(wb, sheet, ['연도', col], label);
  const errors = [];
  const seen = new Set();
  const targets = [];
  for (const r of rows) {
    const where = `${label} "${sheet}" 시트 ${r._row}번째 줄`;
    const year = Number(r['연도']);
    if (!Number.isInteger(year) || year < start || year > end) { errors.push(`${where}: 연도는 ${start}~${end} 사이 숫자여야 합니다 (그 해 뒤의 원에 붙음).`); continue; }
    if (!r[col]) { errors.push(`${where}: Goal이 비어 있습니다.`); continue; }
    if (seen.has(year)) { errors.push(`${where}: ${year}년 Goal이 이미 위에 있습니다.`); continue; }
    seen.add(year);
    targets.push({ year, text: r[col] });
  }
  if (errors.length) throw new Error('엑셀 내용에 문제가 있습니다.\n  - ' + errors.join('\n  - '));
  return targets;
}

async function renderBizplan(wb, info, label, ctx) {
  const { start, end } = yearRange(info, label);
  const pageId = ctx.id;
  const mpFile = path.join(MASTER_DIR, `${pageId}.xlsx`);
  const mpLabel = `master-plan/${pageId}.xlsx`;
  if (!fs.existsSync(mpFile)) throw new Error(`${mpLabel} 파일이 없습니다. Master Plan 엑셀을 넣어 주세요.`);
  const mp = new ExcelJS.Workbook();
  await mp.xlsx.readFile(mpFile);
  const { events } = parseMasterPlan(mp, mpLabel, start, end);
  // Action Plan: data/action-plan/<id>.xlsx (없으면 모두 준비 중)
  const apFile = path.join(ACTION_DIR, `${pageId}.xlsx`);
  let plans = new Map();
  if (fs.existsSync(apFile)) {
    const ap = new ExcelJS.Workbook();
    await ap.xlsx.readFile(apFile);
    plans = parseActionPlan(ap, `action-plan/${pageId}.xlsx`, events);
    for (const w of plans.warnings ?? []) console.warn(`⚠ ${w}`);
  }
  // ① 연도 폭: Key Initiative가 많은 해일수록 넓게 (가로로 길어지면 옆으로 밀어서 본다)
  const years = end - start + 1;
  const count = {};
  for (const e of events) count[e.year] = (count[e.year] ?? 0) + 1;
  const yearX = [0]; // yearX[i] = i번째 해가 시작하는 위치(px)
  for (let i = 0; i < years; i++) {
    const n = count[start + i] ?? 0;
    yearX.push(yearX[i] + Math.max(FB.MIN_YEAR, n * FB.PER_EVENT + FB.YEAR_PAD));
  }

  // ② 가로 위치: 월이 있으면 그 달, 없으면 같은 해 안에서 고르게 나눈다
  const byYear = {};
  for (const e of events) if (e.month === null) (byYear[e.year] ??= []).push(e);
  for (const list of Object.values(byYear)) list.forEach((e, i) => (e.frac = (i + 0.5) / list.length));
  for (const e of events) {
    const i = e.year - start;
    const frac = e.month !== null ? (e.month - 0.5) / 12 : e.frac;
    e.x = Math.round(yearX[i] + frac * (yearX[i + 1] - yearX[i]));
  }
  // 글상자는 이음점 왼쪽에 놓이므로, 첫 글상자가 잘리지 않게 전체를 오른쪽으로 민다
  const minLeft = Math.min(0, ...events.map((e) => e.x - FB.GAP - FB.BOX_W));
  const shift = Math.max(24, 16 - minLeft);
  yearX.forEach((x, i) => (yearX[i] = x + shift));
  for (const e of events) e.x += shift;
  // Goal(백본 위 상자). 마지막 해 Goal이 있으면 그 원이 화살촉에 겹치지 않게 오른쪽을 조금 더 둔다
  const targets = readTargets(wb, label, start, end);
  // 마지막 해 끝에도 원을 두고(모든 사업 페이지 같은 모양), 그 원이 화살촉에 붙지 않게 오른쪽을 더 둔다
  const W = yearX[years] + FB.RIGHT + 60;

  // ③ Key Initiative는 모두 백본 아래에 붙인다. 왼쪽부터 차례로, 백본에 가장 가까운 줄부터 놓을 수 있는 자리를 찾는다:
  //    - 같은 줄의 글상자와 겹치지 않고
  //    - 앞에서 더 깊은 줄에 놓인 글상자의 가시(세로선)가 이 글상자를 지나가지 않는 줄
  //    (이 글상자의 가시는 오른쪽으로 나가 위로 올라가므로, 이미 놓인 왼쪽 글상자들을 지나지 않는다)
  const sorted = [...events].sort((a, b) => a.x - b.x);
  const placed = [];
  for (const e of sorted) {
    e.side = 'down';
    e.boxRight = e.x - FB.GAP;
    const left = e.boxRight - FB.BOX_W;
    let lv = 0;
    const blocked = (L) =>
      placed.some((p) => (p.level === L && p.boxRight + 10 > left) || (p.level > L && p.x >= left - 6 && p.x <= e.boxRight + 6));
    while (blocked(lv)) lv++;
    e.level = lv;
    placed.push(e);
  }
  // 그림 높이: 백본 위는 백본만큼, 아래는 실제로 쓰인 가장 깊은 줄만큼
  const deepest = Math.max(0, ...sorted.map((e) => e.level));
  // Goal이 있으면 백본 위에 그 상자 자리를 둔다
  const SPINE = FB.BAR + 14 + (targets.length ? FB.TARGET_ROOM : 0);
  const H = SPINE + fbLevel(deepest) + FB.BOX_HALF + 8;
  for (const e of sorted) {
    e.boxY = SPINE + fbLevel(e.level); // 글상자 세로 가운데
    e.jointY = SPINE + FB.BAR; // 백본 아래 가장자리의 이음점
  }

  const when = (e) => (e.month ? `${e.year}.${String(e.month).padStart(2, '0')}` : `${e.year}`);

  // 백본 안, 연도와 연도 사이의 빈 원 (처음 제외, 마지막 해 끝 포함). Goal이 걸린 원은 옅은 붉은색으로 채운다
  const targetAt = new Map(targets.map((t) => [yearX[t.year - start + 1], t]));
  const yearTicks = yearX
    .slice(1)
    .map((x) => `<circle cx="${x}" cy="${SPINE}" r="${targetAt.has(x) ? FB.TARGET_R : FB.SEP_R}" class="fb-sep${targetAt.has(x) ? ' is-target' : ''}"/>`)
    .join('');
  // Goal 상자: 그 해 뒤의 원 바로 위, 세로선으로 원과 잇는다
  const targetTop = 6;
  const targetLines = [...targetAt.keys()]
    .map((x) => `<line x1="${x}" y1="${targetTop + 30}" x2="${x}" y2="${SPINE - FB.TARGET_R}" class="fb-target-line"/>`)
    .join('');
  const targetBoxes = [...targetAt]
    .map(([x, t]) => `<div class="fb-target" style="left:${x}px; top:${targetTop}px" title="${t.year}년 뒤 Goal">${escapeHtml(t.text)}</div>`)
    .join('');  // 가시: 글상자 오른쪽 가운데에서 가로로 나와 직각으로 꺾여 백본 가장자리로
  const bones = sorted
    .map((e) => `<polyline points="${e.boxRight},${e.boxY} ${e.x},${e.boxY} ${e.x},${e.jointY}" class="fb-bone" data-bone="${escapeHtml(e.id)}"/>`)
    .join('\n                ');
  const yearLabels = Array.from({ length: years }, (_, i) => start + i)
    .map((y, i) => `<span class="fb-year" style="left:${(yearX[i] + yearX[i + 1]) / 2}px; top:${SPINE}px">${y}</span>`)
    .join('');
  // 관리자 모드에서 Key Initiative를 끌어 놓을 수 있는 연도 칸 (백본 위 그 해 구간)
  const yearZones = Array.from({ length: years }, (_, i) => start + i)
    .map((y, i) => `<span class="fb-year-zone" data-year="${y}" style="left:${yearX[i]}px; width:${yearX[i + 1] - yearX[i]}px; top:${SPINE - FB.BAR - 6}px; height:${FB.BAR * 2 + 12}px" aria-hidden="true"></span>`)
    .join('');
  const labels = sorted
    // Phase가 하나라도 있으면 활성(is-active), 없으면 비활성(is-inactive, Action Plan 준비 중)
    // 활성 중 모든 소분류의 상태가 "완료"이면 완료(is-done: 노란 물음표 대신 연두색 체크)
    .map((e) => ({ e, st: kiState(plans.get(e.title)) }))
    .map(({ e, st }) => `<button type="button" class="fb-event ${st.cls}" title="${escapeHtml(st.tip)}" data-event="${escapeHtml(e.id)}" data-title="${escapeHtml(e.title)}" data-year="${e.year}" aria-controls="plan-${escapeHtml(e.id)}" aria-pressed="false"
                style="right:${W - e.boxRight}px; top:${e.boxY}px"><span class="fb-event-kind">Key Initiative</span><span class="fb-event-title">${escapeHtml(e.title)}</span>${st.phase ? `<span class="fb-event-phase">Phase #${phaseNo(st.phase)} 진행중</span>` : ''}</button>`)
    .join('\n              ');

  const panels = events
    .map((e) => {
      const plan = plans.get(e.title);
      const body = plan
        ? renderActionFishbone(plan, { pageId, title: e.title })
        : `<p class="plan-empty">Action Plan은 준비 중입니다.</p>`;
      return `
          <section class="plan-panel" id="plan-${escapeHtml(e.id)}" data-plan="${escapeHtml(e.id)}" hidden>
            <header class="plan-head">
              <span class="plan-when">${when(e)}</span>
              <h3 class="plan-title">${escapeHtml(e.title)}</h3>
              ${e.summary ? `<p class="plan-summary">${multiline(e.summary)}</p>` : ''}
              <button type="button" class="ap-add-phase" data-initiative="${escapeHtml(e.title)}" data-next="${(plan?.phases ?? 0) + 1}">+ Phase</button>
            </header>
            ${body}
          </section>`;
    })
    .join('');

  // 맨 위에 페이지 제목(예: Deuterium), 그 아래 Master Plan과 Action Plan 두 영역
  return `      <article class="bizplan">
        <header class="page-head">
          <h1 class="page-title">${escapeHtml(info['제목'] || pageId)}</h1>
        </header>

        <section class="bp-section bp-timeline" aria-labelledby="bp-timeline-title">
          <header class="bp-section-head">
            <h2 class="bp-section-title" id="bp-timeline-title">Master Plan</h2>
            <!-- 관리자 권한일 때만 보인다 (권한 전환은 왼쪽 메뉴 맨 아래, 로컬 개발 서버에서만) -->
            <div class="bp-admin" data-page="${escapeHtml(pageId)}" data-start="${start}" data-end="${end}">
              <button type="button" class="bp-add-initiative">+ Key Initiative</button>
            </div>
          </header>
          <p class="bp-msg" role="status" hidden></p>
          <p class="bp-admin-hint">관리자: Key Initiative를 끌면 놓일 자리가 붉은 선으로 보입니다 (다른 Key Initiative의 앞·뒤, 또는 백본의 연도). 놓으면 그 자리로 옮겨집니다. 상자 오른쪽 위 × 는 삭제, 오른쪽 아래 ⚙ 는 이름·연도 수정.</p>
          <div class="fishbone-wrap" tabindex="0" aria-label="Master Plan ${start}~${end}, 옆으로 밀어서 봅니다">
            <div class="fishbone" style="width:${W}px; height:${H}px">
              <svg class="fishbone-lines" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">
                <rect x="${yearX[0] - 12}" y="${SPINE - FB.BAR}" width="${W - 60 - (yearX[0] - 12)}" height="${FB.BAR * 2}" rx="3" class="fb-spine"/>
                <polygon points="${W - 66},${SPINE - FB.BAR - 12} ${W - 12},${SPINE} ${W - 66},${SPINE + FB.BAR + 12}" class="fb-head"/>
                ${yearTicks}
                ${targetLines}
                ${bones}
              </svg>
              ${targetBoxes}
              ${yearLabels}
              ${yearZones}
              ${labels}
            </div>
          </div>
        </section>

        <section class="bp-section bp-plans" aria-labelledby="bp-plans-title">
          <header class="bp-section-head">
            <h2 class="bp-section-title" id="bp-plans-title">Action Plan</h2>
          </header>
          <div class="plan-area" aria-live="polite">
            <p class="plan-hint">위 Master Plan에서 Key Initiative를 누르면 Action Plan이 여기에 보입니다.</p>${panels}
          </div>
        </section>
      </article>
      <script src="assets/js/bizplan.js" defer></script>`;
}

// 준비 중 영역: 제목 + Coming Soon 그림
const pendingSection = (title, key) => `
        <section class="home-section" aria-labelledby="home-${key}">
          <h2 class="section-title" id="home-${key}">${escapeHtml(title)}</h2>
          <div class="pending-box">
            <img src="assets/images/coming-soon.svg" alt="Coming Soon — Content is being prepared. In progress.">
          </div>
        </section>`;

// ───── Framework 유형: 사업계획 틀(트리) ─────
// 내용은 docs/plan-structure.html 한 곳에만 둔다 (그 파일은 브라우저로 바로 열어도 보인다).
// 빌드 때 그 파일의 fw-style · fw:start~fw:end · fw-script 세 부분만 가져와 사이트 화면 안에 넣는다
export const FRAMEWORK_FILE = path.resolve(import.meta.dirname, '..', 'docs', 'plan-structure.html');
function renderFramework(wb, info, label, ctx = {}) {
  if (!fs.existsSync(FRAMEWORK_FILE)) throw new Error(`${label}: Framework 원본 docs/plan-structure.html 이 없습니다.`);
  const src = fs.readFileSync(FRAMEWORK_FILE, 'utf8');
  const pick = (re, what) => {
    const m = src.match(re);
    if (!m) throw new Error(`docs/plan-structure.html: ${what} 부분을 찾지 못했습니다.`);
    return m[1].trim();
  };
  const style = pick(/<style id="fw-style">([\s\S]*?)<\/style>/, 'fw-style');
  const body = pick(/<!-- fw:start -->([\s\S]*?)<!-- fw:end -->/, 'fw:start ~ fw:end');
  const script = pick(/<script id="fw-script">([\s\S]*?)<\/script>/, 'fw-script');
  // 첫 화면 안에 들어갈 때는 제목을 h2로 (페이지 제목 h1은 하나만)
  const H = ctx.nested ? 'h2' : 'h1';
  return `      <article class="framework">
        <header class="page-head">
          <${H} class="page-title">${escapeHtml(info['제목'] || 'Framework')}</${H}>
          ${info['부제'] ? `<p class="page-lead">${multiline(info['부제'])}</p>` : ''}
        </header>
        <style>
${style}
  .framework .fw { --fw-bg: var(--page, #f5f7fb); } /* 위 도구 줄 바탕 = 사이트 바탕색 */
        </style>
        ${body}
        <script>
${script}
        </script>
      </article>`;
}

const RENDERERS = {
  bizplan: renderBizplan,
  framework: renderFramework,

  // 첫 화면: "구성" 시트에 적은 영역을 위에서부터 차례로 쌓는다.
  //   페이지ID를 적으면 그 페이지 내용을 그대로 넣고, 비어 있거나 그 페이지 파일이 없으면 "준비 중" 영역
  async home(wb, info, label, ctx) {
    if (ctx.nested) throw new Error(`${label}: 첫 화면(home) 유형은 다른 페이지 안에 넣을 수 없습니다.`);
    const rows = readSheet(wb, '구성', ['순서', '제목'], label)
      .map((r) => ({ ...r, order: Number(r['순서']) }))
      .sort((a, b) => a.order - b.order);
    const errors = [];
    for (const r of rows) {
      const where = `${label} "구성" 시트 ${r._row}번째 줄`;
      if (!Number.isFinite(r.order)) errors.push(`${where}: 순서는 숫자여야 합니다.`);
      if (!r['제목']) errors.push(`${where}: 제목이 비어 있습니다.`);
      const pid = r['페이지ID'] ?? '';
      if (pid && !/^[a-z0-9-]+$/.test(pid)) errors.push(`${where}: 페이지ID "${pid}"는 영어 소문자·숫자·하이픈(-)만 쓸 수 있습니다.`);
      if (pid === ctx.id) errors.push(`${where}: 첫 화면 안에 첫 화면을 넣을 수 없습니다.`);
    }
    if (!rows.length) errors.push(`${label} "구성" 시트에 영역이 하나도 없습니다.`);
    if (errors.length) throw new Error('엑셀 내용에 문제가 있습니다.\n  - ' + errors.join('\n  - '));

    const parts = [];
    for (const [i, r] of rows.entries()) {
      const pid = r['페이지ID'] ?? '';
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
      const where = `${label} "단계" 시트 ${r._row}번째 줄`;
      const start = Number(r['시작연도']);
      const end = Number(r['종료연도']);
      if (!Number.isInteger(start) || !Number.isInteger(end)) errors.push(`${where}: 시작연도·종료연도는 숫자(예: 2027)여야 합니다.`);
      else if (start > end) errors.push(`${where}: 시작연도가 종료연도보다 늦습니다.`);
      if (!r['이름']) errors.push(`${where}: 이름이 비어 있습니다.`);
      return { label: r['단계'], start, end, name: r['이름'], desc: r['설명'] };
    }).sort((a, b) => a.start - b.start);

    for (let i = 1; i < stages.length; i++) {
      if (stages[i].start <= stages[i - 1].end) {
        errors.push(`${label} "단계" 시트: "${stages[i - 1].label}"과 "${stages[i].label}"의 연도가 겹칩니다.`);
      }
    }
    const image = info['그림'];
    if (image && !fs.existsSync(path.join(ASSETS, 'images', image))) {
      errors.push(`${label} "페이지" 시트: 그림 파일 assets/images/${image}이(가) 없습니다.`);
    }
    if (!stages.length) errors.push(`${label} "단계" 시트에 단계가 하나도 없습니다.`);
    if (errors.length) throw new Error('엑셀 내용에 문제가 있습니다.\n  - ' + errors.join('\n  - '));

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
