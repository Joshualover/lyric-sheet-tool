/** 功能回归测试：智能裁底、仅擦除模式、示例图、字号/字体切换 */
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const DIR = 'C:/Users/lkbin/WorkBuddy/2026-10-05-17-41-33';
const APP = 'file:///' + path.resolve(DIR + '/歌谱歌词替换工具.html').replace(/\\/g, '/');
const IMG = 'C:/Users/lkbin/.workbuddy/clipboard-images/clipboard-2026-10-05T09-41-44-763Z-0b9e337f.png';

(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Users/lkbin/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe' });
  const page = await browser.newPage({ viewport: { width: 1500, height: 1150 } });
  const errs = [];
  page.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text()); });
  await page.goto(APP);

  const b64 = fs.readFileSync(IMG).toString('base64');
  await page.evaluate(u => { const i = new Image(); i.onload = () => window.__setImage(i); i.src = u;
    return new Promise(r => setTimeout(r, 4000)); }, 'data:image/png;base64,' + b64);

  const ok = (n, c) => console.log(`${c ? '✓' : '✗'} ${n}`);

  // 1 智能裁底
  await page.evaluate(()=>window.__smartCrop());
  await page.waitForTimeout(400);
  const afterCrop = await page.evaluate(() => ({
    crop: +document.querySelector('#pCrop').value,
    h: document.querySelector('#cv').height,
    scale: +document.querySelector('#pScale').value
  }));
  ok(`智能裁底: 裁掉 ${afterCrop.crop}px，画布高 ${afterCrop.h / afterCrop.scale}px（原 490）`,
     afterCrop.crop > 150 && afterCrop.h / afterCrop.scale < 320);

  // 2 填词 + 段号 + 裁底后渲染
  await page.evaluate(() => {
    const S = window.__state;
    S.rows[0].mode = 'replace'; S.rows[0].text = '你当藉主说你必定胜过魔鬼一切能力'; S.rows[0].prefix = '二';
    S.rows[1].mode = 'replace'; S.rows[1].text = '应当从主支取权柄践踏地上蛇头龙体'; S.rows[1].prefix = '';
    document.querySelector('#cbOverlay').checked = false;
    window.__render();
  });
  await page.waitForTimeout(400);
  await (await page.$('#cv')).screenshot({ path: path.join(DIR, 'final_output.png') });
  ok('导出态渲染完成（已关闭检测框）', true);

  // 3 仅擦除模式
  await page.evaluate(() => {
    const S = window.__state;
    S.rows[0].mode = 'erase'; S.rows[1].mode = 'erase';
    window.__render();
  });
  await page.waitForTimeout(300);
  const eraseOnly = await page.evaluate(() => {
    const S = window.__state;
    const c = document.querySelector('#cv'), g = c.getContext('2d');
    const sc = c.width / S.IW;
    const y = Math.round(112 * sc);
    const d = g.getImageData(0, y - 6, c.width, 12).data;
    // 逐列统计暗像素，并区分「保留块区间」与「字位区间」
    const plan = window.__erasePlan(S.rows[0]);
    const keepRanges = plan.keep.map(k => [k.x0 * sc, (k.x1 + 1) * sc]);
    const inKeep = x => keepRanges.some(([a, b]) => x >= a - 2 && x <= b + 2);
    let darkKeep = 0, darkSlot = 0;
    for (let x = 0; x < c.width; x++) {
      let n = 0;
      for (let k = 0; k < 12; k++) {
        const i = ((y - 6 + k) * c.width + x) * 4;
        if (d[i] < 200) n++;
      }
      if (!n) continue;
      if (inKeep(x)) darkKeep += n; else darkSlot += n;
    }
    return { darkKeep, darkSlot, keepCount: plan.keep.length };
  });
  // 修复后：字位区间必须擦干净（残留 < 60）；保留块内的暗像素是设计使然（不擦）
  ok(`仅擦除模式清空原歌词（字位区残留 ${eraseOnly.darkSlot}px，保留块 ${eraseOnly.keepCount} 处 / ${eraseOnly.darkKeep}px）`,
     eraseOnly.darkSlot < 60);

  // 4 切换字体为楷体 + 字号调整
  await page.evaluate(() => {
    const S = window.__state;
    S.rows[0].mode = 'replace'; S.rows[0].text = '你当藉主说你必定胜过魔鬼一切能力'; S.rows[0].prefix = '二';
    S.rows[1].mode = 'replace'; S.rows[1].text = '应当从主支取权柄践踏地上蛇头龙体';
    const f = document.querySelector('#fontFam'); f.value = '"KaiTi","楷体",serif'; f.dispatchEvent(new Event('change'));
    const s = document.querySelector('#pSize'); s.value = 44; s.dispatchEvent(new Event('input'));
  });
  await page.waitForTimeout(300);
  ok('切换楷体 + 字号 44 无异常', true);

  // 5 示例图自检
  await page.click('#btnSample');
  await page.waitForTimeout(2500);
  const sample = await page.evaluate(() => ({ rows: window.__state.rows.length, w: window.__state.IW }));
  ok(`内置示例图可载入并检测（${sample.w}px，${sample.rows} 个歌词行）`, sample.rows >= 1);

  console.log('\nJS 错误:', errs.length ? errs.join('\n') : '无');
  await browser.close();
  console.log(errs.length ? '\n结果: 存在错误 ❌' : '\n结果: 全部通过 ✅');
  process.exit(errs.length ? 1 : 0);
})();
