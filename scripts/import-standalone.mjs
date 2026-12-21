// 파일 하나짜리 HTML의 "데이터 내보내기"로 받은 JSON을 사이트 데이터(data/pages/<id>.json)에 옮긴다.
// 사용: node scripts/import-standalone.mjs "C:/경로/year-strategy-data.json"   (바꾸기 전 파일은 data/backups/에 남긴다)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const input = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const NAMES = { red: '붉은색', blue: '파란색', gray: '회색' };
const file = path.join(ROOT, 'data', 'pages', `${input.page}.json`);
const db = JSON.parse(fs.readFileSync(file, 'utf8'));
fs.mkdirSync(path.join(ROOT, 'data', 'backups'), { recursive: true });
const t = new Date(), p2 = (n) => String(n).padStart(2, '0');
fs.copyFileSync(file, path.join(ROOT, 'data', 'backups', `page-${input.page}-${t.getFullYear()}${p2(t.getMonth() + 1)}${p2(t.getDate())}-${p2(t.getHours())}${p2(t.getMinutes())}${p2(t.getSeconds())}.json`));
db['제품'] = input.products.map((p) => ({ 열: p.col, 제품: p.name, ...(p.detail ? { 설명: p.detail } : {}), ...(p.border ? { 테두리: p.border.split(' ').map((v) => NAMES[v]).join(',') } : {}), ...(p.important ? { 중요: '예' } : {}) }));
db['칸반'] = input.cards.map((c) => ({ 열: c.col, 카드: c.text, ...(c.product ? { 제품: c.product } : {}), ...(c.detail ? { 설명: c.detail } : {}) }));
fs.writeFileSync(file, JSON.stringify(db, null, 2) + '\n');
console.log(`✔ ${input.page}: Mission ${db['제품'].length}개, Action ${db['칸반'].length}개를 옮겼습니다.`);
