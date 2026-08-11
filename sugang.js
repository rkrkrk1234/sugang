// sugang_click_manual_offset.js
const puppeteer = require('puppeteer');
const readline = require('readline');
//-1700
/** ===== 설정 ===== **/
const TARGET_ORIGIN = 'https://sugang.korea.ac.kr';
const TARGET_URL    = `${TARGET_ORIGIN}/`;
const BUTTON_SEL    = '#btnFast';   // 클릭 대상 버튼 셀렉터

// 서버 기준 목표 시각 (시/분/초/밀리초)
// 예: 정각 00ms   → { h:10, m:0,  s:0,  ms:0 }
//     59.5초 클릭 → CLICK_AT_OFFSET_MS = -500 (목표 시각에서 -500ms)
const SERVER_TARGET      = { h:9, m:59, s:59, ms:500 };
const CLICK_AT_OFFSET_MS = 0; // 서버 목표 시각에서 추가로 당기거나(+)/미루기(-)

/** ===== 유틸 ===== **/
const sleep = (ms)=>new Promise(r=>setTimeout(r, ms));
async function ask(q){
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(res => rl.question(q, a => { rl.close(); res(a.trim()); }));
}
function nowStr(d=new Date()){ return `${d.toLocaleTimeString()} ${d.getMilliseconds()}ms`; }

/** ===== 요소 탐색/클릭 (프레임 포함) ===== **/
async function queryAllFrames(page, selector) {
  const frames = page.frames();
  for (const f of frames) {
    try { const h = await f.$(selector); if (h) return { frame:f, handle:h }; } catch {}
  }
  return null;
}
async function canClickHandle(frame, handle) {
  try {
    return await frame.evaluate((el) => {
      const cs = window.getComputedStyle(el);
      if (!cs || cs.visibility === 'hidden' || cs.display === 'none') return false;
      if (el.disabled) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }, handle);
  } catch { return false; }
}
async function clickOnce(page, selector){
  const found = await queryAllFrames(page, selector);
  if (!found) return false;
  const { frame, handle } = found;
  try { await frame.evaluate(el => el.scrollIntoView({block:'center', inline:'center'}), handle); } catch {}
  if (!(await canClickHandle(frame, handle))) return false;
  await handle.click({ delay:0 });
  return true;
}

/** ===== 정밀 대기 (busy-wait로 ms 정렬) ===== **/
async function waitUntilPrecise(targetEpochMs, busyMs=60){
  const coarseLead = 200;
  while (true) {
    const diff = targetEpochMs - Date.now();
    if (diff <= busyMs) break;
    await sleep(Math.max(1, diff - coarseLead));
  }
  while (Date.now() < targetEpochMs) {} // 마지막 수십 ms를 바쁜대기
}

/** ===== 메인 ===== **/
(async () => {
  const browser = await puppeteer.launch({
    headless:false,
    protocolTimeout: 0,
    args:[
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ],
    defaultViewport:{ width:1280, height:900 },
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(120_000);
  page.setDefaultNavigationTimeout(120_000);

  await page.goto(TARGET_URL, { waitUntil:'domcontentloaded' });
  console.log('페이지 열림. 로그인 후 대상 화면(버튼 보이는 곳)으로 이동하세요.');
  await ask('이동이 끝났다면 Enter...');

  // ── 오프셋 수동 입력 ─────────────────────────────────────────────
  console.log('\n=== 오프셋 입력 ===');
  console.log('규칙: offset = server - local  (내 PC가 빠르면 음수, 서버가 빠르면 양수)');
  console.log('예) 서버가 300ms 빠름 → 300   /  내 PC가 420ms 빠름 → -420');
  const ans = await ask('오프셋(ms)을 입력하세요: ');
  const userOffset = Math.round(Number(ans));
  if (!Number.isFinite(userOffset)) {
    console.error('숫자가 아닙니다. 종료합니다.');
    process.exit(1);
  }

  // 서버 목표/클릭 목표 시각 계산
  const tServerTarget = new Date();
  tServerTarget.setHours(SERVER_TARGET.h, SERVER_TARGET.m, SERVER_TARGET.s, SERVER_TARGET.ms);
  const serverTargetMs = tServerTarget.getTime();

  const tServerClick = new Date(serverTargetMs + CLICK_AT_OFFSET_MS);
  const serverClickMs = tServerClick.getTime();

  // 로컬 클릭 예정 시각 = 서버 클릭 시각 - 오프셋
  const localClickAt = serverClickMs - userOffset;

  console.log('\n=== 타임라인 ===');
  console.log(`서버 목표:     ${tServerTarget.toLocaleTimeString()} ${tServerTarget.getMilliseconds()}ms`);
  console.log(`서버 클릭목표: ${tServerClick.toLocaleTimeString()} ${tServerClick.getMilliseconds()}ms (CLICK_AT_OFFSET_MS=${CLICK_AT_OFFSET_MS})`);
  console.log(`오프셋(ms):    ${userOffset}ms  (server - local)`);
  console.log(`로컬 클릭예정: ${new Date(localClickAt).toLocaleTimeString()} ${new Date(localClickAt).getMilliseconds()}ms`);
  console.log('');

  // 버튼 미리 탐색(안 보여도 일단 시도는 함)
  let foundBtn = await queryAllFrames(page, BUTTON_SEL);
  const lookupStart = Date.now();
  while (!foundBtn && Date.now() < localClickAt) {
    await sleep(300);
    foundBtn = await queryAllFrames(page, BUTTON_SEL);
    if (Date.now() - lookupStart > 5*60*1000) break;
  }

  // 정밀 대기 후 클릭
  await waitUntilPrecise(localClickAt, 60);
  const ok = await clickOnce(page, BUTTON_SEL);
  const tLocal = new Date();
  console.log(`클릭 ${ok ? '성공' : '스킵'} @ 로컬 ${nowStr(tLocal)}`);

  // 필요하면 닫기
  // await browser.close();
})();
