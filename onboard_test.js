/**
 * 首次使用引导 + 空状态大引导（P2-2 清单中的 P2-1）
 * 覆盖：
 *   [1] 空状态大引导（中栏）：三步主路径 + 快捷按钮 + 载入后让位
 *   [2] 3 步引导弹层：默认不自动弹（webdriver）/ 打开后焦点与锁定 / 翻页 / 三种关闭途径
 *   [3] localStorage 记忆：标记后不再自动弹（用 addInitScript 模拟"第二次打开"）
 *   [4] 快捷按钮真实生效：弹层内「载入示例」直接进流程
 *   [5] 引导不影响已有功能：示例载入 + 当前行卡联动
 */
const { chromium } = require('playwright');
const path = require('path');
const DIR = 'C:/Users/lkbin/WorkBuddy/2026-10-05-17-41-33';
const FILE = 'file:///' + path.resolve(DIR + '/歌谱歌词替换工具.html').replace(/\\/g, '/');
const EXE = 'C:/Users/lkbin/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FAIL ' + msg); } };
const eq = (a, b, msg) => ok(a === b, `${msg}（期望 ${b}，实际 ${a}）`);

(async () => {
  const browser = await chromium.launch({ executablePath: EXE });
  const page = await browser.newPage({ viewport: { width: 1680, height: 1060 } });
  const errs = [];
  page.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text()); });
  await page.goto(FILE);
  await page.waitForFunction(() => !!window.__state);

  console.log('\n=== 1. 空状态大引导 ===');
  {
    const g = await page.evaluate(() => ({
      guideShown: document.getElementById('emptyGuide').style.display !== 'none',
      steps: document.querySelectorAll('#emptyGuide .step').length,
      btnSample: !!document.getElementById('btnGuideSample'),
      btnUpload: !!document.getElementById('btnGuideUpload'),
      cvHidden: document.getElementById('cv').style.display === 'none',
    }));
    ok(g.guideShown, '未载入时中栏显示大引导');
    eq(g.steps, 3, '主路径三步齐全');
    ok(g.btnSample && g.btnUpload, '两个快捷按钮存在');
    ok(g.cvHidden, '画布隐藏（未载入）');
  }

  console.log('\n=== 2. 引导弹层：默认不自动弹（自动化环境） ===');
  await page.waitForTimeout(300); // 等过 60ms 的自动弹出窗口
  ok(await page.evaluate(() => document.getElementById('obModal').hidden), '自动化环境下不自动弹出引导');
  ok(await page.evaluate(() => document.body.style.overflow === ''), '未锁背景滚动');

  console.log('\n=== 3. 手动打开引导：焦点 / 锁定 / 翻页 ===');
  {
    await page.click('#btnGuideSample');
    await page.waitForFunction(() => window.__state.rows.length >= 2, null, { timeout: 8000 });
    ok(await page.evaluate(() => document.getElementById('emptyGuide').style.display === 'none'),
       '载入示例后大引导让位给预览');
    ok(await page.evaluate(() => document.getElementById('cv').style.display === 'block'), '画布显示');

    // 打开引导
    await page.evaluate(() => window.__openOb());
    await page.waitForTimeout(200);
    ok(await page.evaluate(() => !document.getElementById('obModal').hidden), '弹层打开');
    ok(await page.evaluate(() => document.body.style.overflow === 'hidden'), '背景滚动已锁定');
    ok(await page.evaluate(() => {
      const box = document.querySelector('#obModal .box');
      return box.getAttribute('role') === 'dialog'
        && box.getAttribute('aria-modal') === 'true'
        && !!document.getElementById('obModalTitle');
    }), '语义标注 role=dialog + aria-modal + aria-labelledby');

    const s1 = await page.evaluate(() => {
      const vis = [...document.querySelectorAll('.obpage')].filter(el => !el.hidden);
      return { step: vis.length ? +vis[0].dataset.step : -1, next: document.getElementById('obNext').textContent, prev: document.getElementById('obPrev').hidden };
    });
    eq(s1.step, 1, '初始停在第 1 步');
    ok(s1.next === '下一步', '第 1 步按钮为「下一步」');
    ok(s1.prev === true, '第 1 步无「上一步」');

    await page.click('#obNext');
    await page.waitForTimeout(150);
    const s2 = await page.evaluate(() => ({
      step: +[...document.querySelectorAll('.obpage')].find(el => !el.hidden).dataset.step,
      prev: document.getElementById('obPrev').hidden,
      dot: document.querySelectorAll('#obDots i.on').length,
    }));
    eq(s2.step, 2, '下一步进到第 2 步');
    ok(s2.prev === false, '第 2 步显示「上一步」');
    eq(s2.dot, 1, '进度点跟随当前步');

    await page.click('#obNext');
    await page.waitForTimeout(150);
    const s3 = await page.evaluate(() => ({
      step: +[...document.querySelectorAll('.obpage')].find(el => !el.hidden).dataset.step,
      next: document.getElementById('obNext').textContent,
    }));
    eq(s3.step, 3, '再下一步进到第 3 步');
    ok(s3.next === '开始使用', '末步按钮变为「开始使用」');

    await page.click('#obPrev');
    await page.waitForTimeout(150);
    eq(await page.evaluate(() => +[...document.querySelectorAll('.obpage')].find(el => !el.hidden).dataset.step),
       2, '上一步回到第 2 步');

    // 三种关闭途径
    await page.click('#obNext'); await page.waitForTimeout(120);
    await page.click('#obClose');
    ok(await page.evaluate(() => document.getElementById('obModal').hidden), '× 按钮关闭');
    ok(await page.evaluate(() => document.body.style.overflow === ''), '关闭后恢复背景滚动');

    await page.evaluate(() => window.__openOb());
    await page.waitForTimeout(150);
    await page.keyboard.press('Escape');
    ok(await page.evaluate(() => document.getElementById('obModal').hidden), 'Esc 关闭');

    await page.evaluate(() => window.__openOb());
    await page.waitForTimeout(150);
    await page.click('#obMask', { position: { x: 5, y: 5 } });
    ok(await page.evaluate(() => document.getElementById('obModal').hidden), '点遮罩关闭');

    // 跳过
    await page.evaluate(() => window.__openOb());
    await page.waitForTimeout(150);
    await page.click('#obSkip');
    ok(await page.evaluate(() => document.getElementById('obModal').hidden), '「跳过引导」关闭');

    // 幂等
    await page.evaluate(() => { window.__openOb(); window.__openOb(); });
    await page.waitForTimeout(150);
    ok(await page.evaluate(() => !document.getElementById('obModal').hidden), '重复打开幂等');
    // 翻到末步，「开始使用」收尾
    await page.evaluate(() => window.__openOb());
    await page.waitForTimeout(120);
    await page.click('#obNext'); await page.waitForTimeout(100);
    await page.click('#obNext'); await page.waitForTimeout(100);
    eq(await page.evaluate(() => +[...document.querySelectorAll('.obpage')].find(el => !el.hidden).dataset.step),
       3, '翻到第 3 步');
    await page.click('#obNext');
    ok(await page.evaluate(() => document.getElementById('obModal').hidden), '第 3 步「开始使用」关闭');
  }

  console.log('\n=== 4. localStorage 记忆：第二次打开不再自动弹 ===');
  {
    const p2 = await browser.newPage({ viewport: { width: 1680, height: 1060 } });
    await p2.addInitScript(() => { try { localStorage.setItem('lsw.onboard.v1', '1'); } catch (e) {} });
    await p2.goto(FILE);
    await p2.waitForFunction(() => !!window.__state);
    await p2.waitForTimeout(300);
    ok(await p2.evaluate(() => document.getElementById('obModal').hidden), '已标记后不自动弹出');
    ok(await p2.evaluate(() => window.__obSeen()), '__obSeen() 读到标记');
    await p2.close();
  }

  console.log('\n=== 5. 快捷按钮真实生效 ===');
  {
    const p3 = await browser.newPage({ viewport: { width: 1680, height: 1060 } });
    await p3.goto(FILE);
    await p3.waitForFunction(() => !!window.__state);
    await p3.evaluate(() => window.__openOb());
    await p3.waitForTimeout(150);
    await p3.click('#obBtnSample');
    await p3.waitForFunction(() => window.__state.rows.length >= 2, null, { timeout: 8000 });
    ok(await p3.evaluate(() => document.getElementById('obModal').hidden), '弹层内「载入示例」后引导关闭');
    ok(await p3.evaluate(() => window.__state.rows.length >= 2), '示例歌谱已载入');
    ok(await p3.evaluate(() => document.getElementById('emptyGuide').style.display === 'none'), '大引导已让位');
    await p3.close();
  }

  console.log('\n=== 6. 引导不破坏既有联动 ===');
  {
    const p4 = await browser.newPage({ viewport: { width: 1680, height: 1060 } });
    await p4.goto(FILE);
    await p4.waitForFunction(() => !!window.__state);
    await p4.click('#btnSample');
    await p4.waitForFunction(() => window.__state.rows.length === 2);
    await p4.waitForTimeout(200);
    // 大引导已让位 → 按钮不可见（用 evaluate 触发，验证隐藏时点击无副作用）
    await p4.evaluate(() => document.getElementById('btnGuideSample').click());
    await p4.waitForTimeout(200);
    ok(await p4.evaluate(() => document.getElementById('obModal').hidden), 'guide 隐藏时不会触发引导弹层');
    const cur = await p4.evaluate(() => {
      window.__state.sel = 0; window.__renderRowList();
      return document.getElementById('curRowName').textContent;
    });
    ok(/当前行 · 行 1/.test(cur), '当前行卡联动正常：' + cur);
    await p4.close();
  }

  console.log('\n=== 7. JS 错误检查 ===');
  ok(errs.length === 0, errs.length ? errs.join(' | ') : '全程零 JS 错误');

  await browser.close();
  console.log(`\n========== 通过 ${pass} / 失败 ${fail} ==========`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
