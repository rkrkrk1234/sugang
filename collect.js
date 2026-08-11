// sugang_click_captcha_collect_v3.js (클릭 후 3초 대기 버전)
const puppeteer = require('puppeteer');
const readline = require('readline');
const fs = require('fs').promises; 
const path = require('path');     

/** ===== 설정 ===== **/
const TARGET_ORIGIN = 'https://sugang.korea.ac.kr';
const TARGET_URL    = `${TARGET_ORIGIN}/`;
const BUTTON_SEL    = '#btnFast';   // 1. 클릭 대상 메인 버튼 셀렉터 (신청 버튼)

// 2. '마감' 알림창 '확인' 버튼
const MODAL_CONFIRM_SEL = '.jconfirm-buttons .btn-main'; 

// 3. CAPTCHA(매크로 방지) 관련 설정
const CAPTCHA_IMG_SEL = '#temp'; // 3-1. CAPTCHA 이미지 선택자
const CAPTCHA_CLOSE_SEL = '.jconfirm-closeIcon'; // 3-2. CAPTCHA 팝업 '닫기(X)' 버튼

// 3-3. CAPTCHA 이미지 저장 설정
const CAPTCHA_SAVE_DIR = 'C:\\Users\\juno\\Downloads\\수강신청\\문자'; 
const MAX_CAPTCHA_COUNT = 150; // 3-4. 최대 저장 개수

// 클릭 시도 간격 (밀리초)
const CLICK_INTERVAL_MS = 100;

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
  try {
    await frame.evaluate(el => el.click(), handle);
  } catch (e) {
    return false;
  }
  return true;
}
/** ===== 정밀 대기 (사용 안 함) ===== **/
// ... (생략) ...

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

  // 저장 폴더가 없으면 생성
  try {
    await fs.mkdir(CAPTCHA_SAVE_DIR, { recursive: true });
    console.log(`\n저장 폴더 확인/생성 완료: ${CAPTCHA_SAVE_DIR}`);
  } catch (e) {
    console.error(`저장 폴더 생성 실패. 스크립트를 종료합니다. (오류: ${e.message})`);
    process.exit(1);
  }

  console.log(`\n=== 무한 클릭 시작 (간격: ${CLICK_INTERVAL_MS}ms) ===`);
  console.log(`CAPTCHA ${MAX_CAPTCHA_COUNT}개 수집 시 자동 종료됩니다.`);
  console.log('중지하려면 터미널에서 (Ctrl + C) 를 누르세요.');

  let clickCount = 0;
  let failCount = 0;
  let lastFailLogTime = 0;
  let captchaSaveCount = 0; // CAPTCHA 저장 카운터

  // (NEW) 캡차 처리 로직을 별도 함수로 분리
  async function handleCaptcha(page) {
    try {
      const foundCaptchaImg = await queryAllFrames(page, CAPTCHA_IMG_SEL);
      // '보이고' '클릭 가능한지' (실제로는 크기가 있는지) 확인
      if (foundCaptchaImg && (await canClickHandle(foundCaptchaImg.frame, foundCaptchaImg.handle))) {
        
        if (captchaSaveCount >= MAX_CAPTCHA_COUNT) {
          return true; // 100개 완료
        }
        captchaSaveCount++;

        const filename = `captcha_${String(captchaSaveCount).padStart(3, '0')}.png`;
        const savePath = path.join(CAPTCHA_SAVE_DIR, filename);
        
        // 1-1. 이미지 저장
        await foundCaptchaImg.handle.screenshot({ path: savePath });
        console.log(`[${nowStr()}] CAPTCHA 저장 (${captchaSaveCount}/${MAX_CAPTCHA_COUNT}): ${savePath}`);
        
        // 1-2. '닫기(X)' 버튼 클릭
        const captchaClosed = await clickOnce(page, CAPTCHA_CLOSE_SEL);
        if (captchaClosed) {
          console.log(`[${nowStr()}] CAPTCHA 팝업 닫기 클릭됨.`);
        } else {
          console.log(`[${nowStr()}] CAPTCHA 팝업 닫기 버튼을 찾지 못함.`);
        }
        
        await sleep(100); 
        return true; // 캡차 처리 성공
      }
    } catch (e) {
      console.error(`[${nowStr()}] CAPTCHA 처리 중 오류: ${e.message}`);
    }
    return false; // 캡차를 찾지 못했거나 처리 실패
  }

  // --- (MODIFIED) 메인 루프 ---
  mainLoop: while (true) {
    let modalClicked = false;
    let mainClicked = false;
    let captchaHandled = false;
    const now = Date.now();

    // 1. (MODIFIED) 메인 '신청' 버튼을 먼저 시도
    try {
      mainClicked = await clickOnce(page, BUTTON_SEL);
      if (mainClicked) {
        clickCount++;
        console.log(`[${nowStr()}] 메인 버튼 클릭 성공 (총 ${clickCount}회)`);
        
        // (NEW) 사용자가 요청한 3초 대기
        console.log(`[${nowStr()}] CAPTCHA 로딩 대기 (3초)...`);
        await sleep(3000);

        // (NEW) 3초 대기 후 CAPTCHA가 떴는지 확인
        captchaHandled = await handleCaptcha(page);
        if (captchaHandled) {
          if (captchaSaveCount >= MAX_CAPTCHA_COUNT) {
            console.log(`[${nowStr()}] ${MAX_CAPTCHA_COUNT}개 CAPTCHA 저장 완료. 종료합니다.`);
            break mainLoop; // mainLoop 자체를 탈출
          }
          continue; // 캡차 처리했으면 다음 루프로
        }
      }
    } catch(e) { console.error(`[${nowStr()}] 메인 버튼 클릭 중 오류: ${e.message}`); }

    // 2. '마감' 알림창 '확인' 버튼이 있는지 확인
    // (메인 버튼 클릭 실패 시, 또는 3초 대기 후 캡차가 없었을 때)
    try {
      modalClicked = await clickOnce(page, MODAL_CONFIRM_SEL);
      if (modalClicked) {
        console.log(`[${nowStr()}] '확인' 버튼 클릭됨`);
        await sleep(50); 
        continue; 
      }
    } catch {}

    // 3. 팝업형 캡차 확인 (메인 버튼이 안 눌렸을 경우)
    // (메인 버튼이 안보였고, '확인' 버튼도 안보였을 때 -> 캡차가 화면을 가리고 있을 수 있음)
    if (!mainClicked && !modalClicked) {
        captchaHandled = await handleCaptcha(page);
        if (captchaHandled) {
          if (captchaSaveCount >= MAX_CAPTCHA_COUNT) {
            console.log(`[${nowStr()}] ${MAX_CAPTCHA_COUNT}개 CAPTCHA 저장 완료. 종료합니다.`);
            break mainLoop; 
          }
          continue;
        }
    }

    // 4. 로그 및 대기
    if (!mainClicked && !modalClicked && !captchaHandled) {
      failCount++;
      if (now - lastFailLogTime > 5000) {
        console.log(`[${nowStr()}] 활성 버튼 없음 (실패 ${failCount}회)`);
        lastFailLogTime = now;
      }
    }
    
    await sleep(CLICK_INTERVAL_MS);
  } // --- while(true) 루프 종료 ---

  console.log('스크립트 종료. 브라우저를 닫습니다.');
  await browser.close();
})();