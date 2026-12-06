// npm run build — 배포용 HTML을 dist/ 에 한 번 만든다
import { buildAll } from './lib.mjs';

try {
  await buildAll();
} catch (err) {
  console.error('✖ 빌드 실패: ' + err.message);
  process.exit(1);
}
