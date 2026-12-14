/* 验证：导入图片后画布在预览区水平居中（左右边距相等） */
const { chromium } = require('playwright');
const path = require('path');

const FILE = 'file:///' + path.resolve(__dirname, '歌谱歌词替换工具.html').replace(/\\/g, '/');

(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Users/lkbin/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe' });
  const page = await browser.newPage({ viewport: { width: 1560, height: 1000 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(FILE);
  await page.waitForTimeout(700);

  // 载入内置示例图（996px 宽 < 预览区宽 1068px，之前会贴左）
  await page.evaluate(() => window.drawSample());
  await page.waitForTimeout(1200);

  const m = await page.evaluate(() => {
    const sc = document.getElementById('scroll');
    const cv = document.getElementById('cv');
    const sr = sc.getBoundingClientRect(), cr = cv.getBoundingClientRect();
    return {
      scrollW: sc.clientWidth, scrollH: sc.clientHeight,
      cvDisplayW: cv.style.width, cvRectW: Math.round(cr.width), cvRectH: Math.round(cr.height),
      leftGap: Math.round(cr.left - sr.left),
      rightGap: Math.round(sr.right - cr.right),
      cvW: cv.width, cvH: cv.height
    };
  });
  console.log('预览区:', m.scrollW, 'x', m.scrollH, '| 画布内部:', m.cvW, 'x', m.cvH, '| 显示宽度:', m.cvDisplayW, '| 实际渲染:', m.cvRectW, 'x', m.cvRectH);
  console.log('左边距:', m.leftGap, 'px  右边距:', m.rightGap, 'px');
  const centered = Math.abs(m.leftGap - m.rightGap) <= 2;
  console.log(centered ? '✅ 画布已水平居中（左右边距差 ≤2px）' : '❌ 未居中');
  console.log('JS 错误:', errors.length === 0 ? '无' : errors.join(' | '));

  await page.screenshot({ path: '居中_示例图.png' });
  await browser.close();
  console.log(centered && errors.length === 0 ? 'RESULT: PASS' : 'RESULT: FAIL');
})().catch(e => { console.error('ERR', e); process.exit(1); });
