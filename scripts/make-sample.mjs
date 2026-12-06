// npm run sample — 처음 시작할 때 엑셀 견본을 만든다 (이미 있는 파일은 건드리지 않음)
//   data/site.xlsx            사이트 설정·메뉴
//   data/pages/index.xlsx       첫 화면 (유형 home: Dashboard 준비 중 / Vision / Overview)
//   data/pages/vision.xlsx      Vision 2036 메뉴 (LORDIN Vision 2036)
//   data/pages/deuterium.xlsx   Biz Plan > Deuterium (Master Plan + 세부계획)
// node scripts/make-sample.mjs --force  → 기존 파일을 덮어쓴다 (먼저 백업할 것)
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { DATA, SITE_XLSX, PAGES_DATA } from './lib.mjs';
import { MASTER_DIR, writeMasterPlanFile } from './pages.mjs';

const force = process.argv.includes('--force');
async function save(wb, file) {
  const rel = path.relative(path.dirname(DATA), file).split(path.sep).join('/');
  if (fs.existsSync(file) && !force) return console.log(`${rel}가 이미 있어서 그대로 둡니다.`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await wb.xlsx.writeFile(file);
  console.log(`✔ ${rel} 견본을 만들었습니다.`);
}

const header = (ws) => {
  const row = ws.getRow(1);
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3864' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
};

// ───────── data/site.xlsx ─────────
const wb = new ExcelJS.Workbook();
const guide = wb.addWorksheet('작성안내');
guide.columns = [{ width: 90 }];
[
  '사업계획 사이트 메뉴 파일 작성 안내',
  '',
  '· "설정" 시트: 사이트 제목 등 기본 정보를 적습니다.',
  '· "메뉴" 시트: 한 줄이 메뉴 하나입니다. 1행(머리글)은 고치지 마세요.',
  '  - 순서: 숫자가 작을수록 위에 보입니다.',
  '  - 페이지ID: 웹 주소에 쓰입니다. 영어 소문자·숫자·하이픈(-)만 (예: market, finance-2027).',
  '  - 메뉴이름: 왼쪽 메뉴에 보이는 이름입니다.',
  '  - 표시: Y면 보이고, N이면 숨깁니다.',
  '  - 상위ID: 하위 메뉴로 넣을 때, 위에 올 메뉴의 페이지ID를 적습니다. 맨 위 단계 메뉴는 비워 둡니다.',
  '    하위 메뉴가 생긴 메뉴(예: bizplan)는 페이지 없이 펼치고 접는 제목이 됩니다. 메뉴는 두 단계까지만 됩니다.',
  '  - 첫 화면(index.html)은 메뉴에 없어도 항상 만들어지고, 왼쪽 위 로고·사이트 제목을 누르면 갑니다. 내용은 data/pages/index.xlsx.',
  '  - 구분선: 메뉴이름에 --- 를 적고 페이지ID는 비워 두면, 그 자리에 가로 구분선이 생깁니다 (맨 위 단계에만).',
  '· 셀 병합, 색칠로 의미 표시는 하지 마세요. 시트 이름도 바꾸지 마세요.',
].forEach((t, i) => (guide.getCell(i + 1, 1).value = t));
guide.getCell(1, 1).font = { bold: true, size: 14 };

const settings = wb.addWorksheet('설정');
settings.columns = [{ header: '항목', width: 16 }, { header: '값', width: 40 }];
settings.addRow(['사이트제목', 'Business Plan']);
header(settings);

const menu = wb.addWorksheet('메뉴');
menu.columns = [
  { header: '순서', width: 8 },
  { header: '페이지ID', width: 18 },
  { header: '메뉴이름', width: 28 },
  { header: '표시', width: 8 },
  { header: '상위ID', width: 14 },
];
[
  [1, 'vision', 'Vision 2036', 'Y', ''],
  [2, '', '---', 'Y', ''],
  [3, 'bizplan', 'Biz Plan', 'Y', ''],
  [4, 'deuterium', 'Deuterium', 'Y', 'bizplan'],
  [5, 'pt-dopant', 'Pt-Dopant', 'Y', 'bizplan'],
  [6, 'new', 'New', 'Y', 'bizplan'],
  [7, '', '---', 'Y', ''],
  [8, 'overview', 'Overview', 'Y', ''],
].forEach((r) => menu.addRow(r));
header(menu);
for (let r = 2; r <= 200; r++) {
  menu.getCell(r, 4).dataValidation = {
    type: 'list', allowBlank: true, formulae: ['"Y,N"'],
    showErrorMessage: true, errorTitle: '표시', error: 'Y 또는 N만 고를 수 있습니다.',
  };
}

await save(wb, SITE_XLSX);

// ───────── data/pages/vision.xlsx — Vision 2036 메뉴 (LORDIN_Vision2036_KR_ver_05.pptx 내용) ─────────
const ov = new ExcelJS.Workbook();
const ovGuide = ov.addWorksheet('작성안내');
ovGuide.columns = [{ width: 100 }];
[
  'Vision 페이지 작성 안내 (유형: vision)',
  '',
  '· "페이지" 시트: 페이지 제목과 그림 등 기본 정보입니다.',
  '  - 유형: vision 그대로 두세요. 화면 양식을 정합니다.',
  '  - 그림: assets/images 폴더에 있는 그림 파일 이름입니다.',
  '· "단계" 시트: 한 줄이 단계 하나입니다. 시작연도·종료연도는 숫자로 적고, 단계끼리 연도가 겹치면 안 됩니다.',
  '  - 설명 칸에서 Alt+Enter로 줄을 바꾸면 화면에서도 줄이 바뀝니다.',
  '  - 화면에는 가장 늦은 단계가 맨 위에 보입니다 (피라미드 순서).',
  '  - 하단영역: 적은 이름으로 비전 아래에 "준비 중" 영역을 둡니다. 비워 두면 영역이 없습니다.',
  '· 셀 병합, 색칠로 의미 표시는 하지 마세요. 시트 이름과 1행 머리글은 바꾸지 마세요.',
].forEach((t, i) => (ovGuide.getCell(i + 1, 1).value = t));
ovGuide.getCell(1, 1).font = { bold: true, size: 14 };

const ovPage = ov.addWorksheet('페이지');
ovPage.columns = [{ header: '항목', width: 14 }, { header: '값', width: 60 }];
[
  ['유형', 'vision'],
  ['머리말', ''],
  ['제목', 'LORDIN Vision 2036'],
  ['부제', '해마다 한 층씩 쌓아 올리는 LORDIN의 10년'],
  ['그림', 'vision-2036-pyramid.png'],
  ['그림설명', '2027년부터 2036년까지 해마다 한 층씩 쌓아 올린 피라미드'],
  ['하단영역', ''],
].forEach((r) => ovPage.addRow(r));
header(ovPage);

const ovStages = ov.addWorksheet('단계');
ovStages.columns = [
  { header: '단계', width: 8 },
  { header: '시작연도', width: 10 },
  { header: '종료연도', width: 10 },
  { header: '이름', width: 16 },
  { header: '설명', width: 60 },
];
[
  ['1단계', 2027, 2029, '성장의 시기', '계획한 사업을 성공적으로 실행해 성장 기반을 다진다'],
  ['2단계', 2030, 2033, '확장의 시기', '제품을 고도화·다각화하고,\n신규 사업을 발굴해 새로운 성장 동력을 확보한다'],
  ['3단계', 2034, 2036, '결실의 시기', '글로벌 선도 지위와 매출 1조원을 완성한다\n그리고 10년의 결실을 맺는다'],
].forEach((r) => ovStages.addRow(r));
ovStages.getColumn(5).alignment = { wrapText: true, vertical: 'top' };
header(ovStages);

await save(ov, path.join(PAGES_DATA, 'vision.xlsx'));

// ───────── data/pages/index.xlsx — 첫 화면 (유형: home): Dashboard / Vision / Overview ─────────
const home = new ExcelJS.Workbook();
const homeGuide = home.addWorksheet('작성안내');
homeGuide.columns = [{ width: 100 }];
[
  '첫 화면(index) 작성 안내 (유형: home)',
  '',
  '· "페이지" 시트: 유형은 home 그대로 두세요. 제목은 화면에 보이지 않고 화면 읽기 프로그램이 읽습니다.',
  '· "구성" 시트: 한 줄이 첫 화면의 영역 하나입니다. 순서가 작은 영역이 위에 보입니다.',
  '  - 제목: 영역 이름입니다.',
  '  - 페이지ID: 적으면 그 페이지 내용(data/pages/<페이지ID>.xlsx)을 그대로 넣습니다.',
  '    비워 두거나 그 페이지 파일이 아직 없으면 "준비 중" 영역이 보입니다.',
  '· 셀 병합, 색칠로 의미 표시는 하지 마세요. 시트 이름과 1행 머리글은 바꾸지 마세요.',
].forEach((t, i) => (homeGuide.getCell(i + 1, 1).value = t));
homeGuide.getCell(1, 1).font = { bold: true, size: 14 };
const homePage = home.addWorksheet('페이지');
homePage.columns = [{ header: '항목', width: 14 }, { header: '값', width: 40 }];
[['유형', 'home'], ['제목', 'Dashboard']].forEach((r) => homePage.addRow(r));
header(homePage);
const homeParts = home.addWorksheet('구성');
homeParts.columns = [{ header: '순서', width: 8 }, { header: '제목', width: 20 }, { header: '페이지ID', width: 16 }];
[[1, 'Dashboard', ''], [2, 'Vision', 'vision'], [3, 'Overview', 'overview']].forEach((r) => homeParts.addRow(r));
header(homeParts);
await save(home, path.join(PAGES_DATA, 'index.xlsx'));

// ───────── data/pages/<사업>.xlsx + data/master-plan/<사업>.xlsx (유형: bizplan) ─────────
//   페이지 파일: 유형·기간만.  Master Plan 파일: 시트 1개 (연도 | Key Initiative)
// "(예시)"가 붙은 줄은 자리만 잡아 둔 견본입니다. 실제 계획으로 바꿔 적어 주세요.
async function makeBizplan(id, title, rows) {
  const b = new ExcelJS.Workbook();
  const g = b.addWorksheet('작성안내');
  g.columns = [{ width: 100 }];
  [
    `${title} 사업계획 페이지 작성 안내 (유형: bizplan)`,
    '',
    '· "페이지" 시트: Master Plan 기간입니다.',
    '  - 유형: bizplan 그대로 두세요. 화면 양식을 정합니다.',
    '  - 제목: 화면에는 보이지 않고, 화면 읽기 프로그램이 읽는 페이지 이름입니다.',
    '  - 시작연도·종료연도: Master Plan에 보이는 기간입니다 (예: 2027, 2036).',
    `· Master Plan 내용은 data/master-plan/${id}.xlsx (시트 1개)에 따로 있습니다.`,
    '  사이트의 Master Plan 옆 ⬇ 버튼으로 받아 고친 뒤 ⬆ 버튼으로 올리면 됩니다.',
  ].forEach((t, i) => (g.getCell(i + 1, 1).value = t));
  g.getCell(1, 1).font = { bold: true, size: 14 };

  const p = b.addWorksheet('페이지');
  p.columns = [{ header: '항목', width: 14 }, { header: '값', width: 60 }];
  [['유형', 'bizplan'], ['제목', title], ['시작연도', 2027], ['종료연도', 2036]]
    .forEach((r) => p.addRow(r));
  header(p);
  await save(b, path.join(PAGES_DATA, `${id}.xlsx`));

  // Master Plan: [연도, Key Initiative] 한 줄이 Key Initiative 하나
  const mpFile = path.join(MASTER_DIR, `${id}.xlsx`);
  if (fs.existsSync(mpFile) && !force) return console.log(`data/master-plan/${id}.xlsx가 이미 있어서 그대로 둡니다.`);
  const events = rows.map(([year, t], i) => ({ id: `M${i + 1}`, year, title: t }));
  await writeMasterPlanFile(mpFile, events);
  console.log(`✔ data/master-plan/${id}.xlsx 견본을 만들었습니다.`);
}

// Deuterium: LORDIN·ZEOCHEM 협업 자료에 있던 내용만 사용. 나머지는 (예시)
await makeBizplan('deuterium', 'Deuterium', [
  [2027, 'ZEOCHEM 협업 공동 검토'],
  [2027, 'OLED 중수소화 중간체 사업 추진'],
  [2027, 'SI 파트너 유치 (2027 하반기)'],
  [2030, '(예시) 제품 고도화·다각화'],
  [2034, '(예시) 글로벌 선도 지위 확보'],
]);
