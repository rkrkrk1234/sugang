// sugang_click_auto_close.js (알림창 자동 닫기 버전)
const puppeteer = require('puppeteer');
const readline = require('readline');

/** ===== 설정 ===== **/
const TARGET_ORIGIN = 'https://sugang.korea.ac.kr';
const TARGET_URL    = `${TARGET_ORIGIN}/`;
const BUTTON_SEL    = '#btnFast';   // 1. 클릭 대상 메인 버튼 셀렉터

// (NEW) 알림창 '확인' 버튼의 CSS 셀렉터
// <<!=== 중요 ===!>>
// F12 개발자 도구로 직접 찾아서 실제 값으로 변경해야 합니다.
// (예시일 뿐, 이 값은 동작하지 않을 수 있습니다)
const MODAL_CONFIRM_SEL = '.jconfirm-buttons .btn-main';

// 클릭 시도 간격 (밀리초)
const CLICK_INTERVAL_MS = 10000;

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

/** ===== 정밀 대기 (사용 안 함) ===== **/
// ... (이전과 동일) ...

/** ===== 메인 (MODIFIED) ===== **/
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

  // ── (NEW) 무한 클릭 + 자동 닫기 루프 ────────────────────────
  console.log(`\n=== 무한 클릭 시작 (간격: ${CLICK_INTERVAL_MS}ms) ===`);
  console.log(`메인 버튼(${BUTTON_SEL})과 확인 버튼(${MODAL_CONFIRM_SEL})을 계속 클릭합니다.`);
  console.log('중지하려면 터미널에서 (Ctrl + C) 를 누르세요.');

  let clickCount = 0;
  let failCount = 0;
  let lastFailLogTime = 0;

  while (true) {
    let modalClicked = false;
    let mainClicked = false;
    const now = Date.now();

    // 1. (NEW) 알림창 '확인' 버튼이 보이면 먼저 클릭
    try {
      modalClicked = await clickOnce(page, MODAL_CONFIRM_SEL);
      if (modalClicked) {
        console.log(`[${nowStr()}] '확인' 버튼 클릭됨`);
        // 확인 버튼을 눌렀으면, 메인 버튼을 바로 다시 시도하기 위해
        // CLICK_INTERVAL_MS 대기 없이 루프 처음으로 돌아감
        // (단, 너무 빠른 연속 클릭 방지를 위해 짧은 딜레이 추가)
        await sleep(50); // 50ms 대기
        continue; // while 루프의 처음으로 이동
      }
    } catch {}

    // 2. (Original) '확인' 버튼이 없었을 경우, 메인 버튼 클릭 시도
    try {
      mainClicked = await clickOnce(page, BUTTON_SEL);
      if (mainClicked) {
        clickCount++;
        console.log(`[${nowStr()}] 메인 버튼 클릭 성공 (총 ${clickCount}회)`);
      }
    } catch {}

    // 3. (Original) 로그 및 대기
    // 두 버튼 모두 클릭되지 않았을 때 (아무것도 없거나, 로딩 중)
    if (!mainClicked && !modalClicked) {
      failCount++;
      if (now - lastFailLogTime > 5000) {
        console.log(`[${nowStr()}] 버튼 없음/비활성 (실패 ${failCount}회)`);
        lastFailLogTime = now;
      }
    }
    
    // 설정한 간격만큼 대기
    await sleep(CLICK_INTERVAL_MS);
  }
})();