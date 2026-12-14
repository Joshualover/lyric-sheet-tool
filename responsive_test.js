/**
 * 响应式（三档断点 + 手机底部 Tab）—— 模块集中左栏版
 *   [1] 桌面 ≥1200px：左栏（全部 6 卡）+ 中栏预览两栏并列，tabbar 隐藏
 *   [2] 平板 768–1199px：画布满宽置顶，集中侧栏在下方全宽
 *   [3] 手机 <768px：tabbar 显示，默认停在「预览」
 *   [4] Tab 切换：左栏 6 卡分组显隐（歌词行组 / 工具组）+ 选中态 + 滚动记忆
 *   [5] Tab 徽标：行数跟随
 *   [6] 手机上弹层可用（OCR / 引导）
 *   [7] 桌面下 tabbar 完全不影响布局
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

  // ---------- 桌面 ----------
  {
    const p = await browser.newPage({ viewport: { width: 1680, height: 1000 } });
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    await p.goto(FILE);
    await p.waitForFunction(() => !!window.__state);
    console.log('\n=== 1. 桌面 ≥1200px：集中左栏 + 中栏预览两栏 ===');
    const d = await p.evaluate(() => {
      const r = s => { const b = document.querySelector(s).getBoundingClientRect(); return { l: Math.round(b.left), w: Math.round(b.width), t: Math.round(b.top), rr: Math.round(b.right) }; };
      return {
        side: r('.side'), stage: r('.stage'),
        sideR: !!document.querySelector('.side-r'),
        tabbar: getComputedStyle(document.getElementById('tabbar')).display,
        bodyCls: document.body.className,
        // 左栏 6 卡默认开合态：主路径三张开、参数三张收
        cards: [...document.querySelectorAll('.side > .card')].map(c => ({ id: c.id, open: !c.classList.contains('collapsed') })),
      };
    });
    ok(Math.abs(d.stage.t - d.side.t) < 5, `两栏顶部对齐（side ${d.side.t} / stage ${d.stage.t}）`);
    ok(d.side.rr <= d.stage.l + 1, `预览在左栏右侧（side 右缘 ${d.side.rr} → stage 左缘 ${d.stage.l}）`);
    ok(d.sideR === false, '右栏容器已移除（.side-r 不存在）');
    eq(d.tabbar, 'none', 'tabbar 桌面隐藏');
    ok(d.bodyCls === 'tab-preview', 'body 初始 class 为 tab-preview（桌面无副作用）');
    eq(d.cards.length, 6, '左栏共 6 张卡');
    ok(d.cards.filter(c => c.open).map(c => c.id).join(',') === 'cardImg,cardRows,cardCur',
       '默认展开：歌谱图片 / 歌词行 / 当前行');
    ok(d.cards.filter(c => !c.open).map(c => c.id).join(',') === 'cardFont,cardType,cardBg',
       '默认收起：字体 / 排版与输出 / 画布背景');
    ok(errs.length === 0, '零 JS 错误');
    await p.close();
  }

  // ---------- 平板 ----------
  {
    const p = await browser.newPage({ viewport: { width: 1000, height: 1000 } });
    await p.goto(FILE);
    await p.waitForFunction(() => !!window.__state);
    console.log('\n=== 2. 平板 768–1199px：画布满宽置顶 + 侧栏下方全宽 ===');
    const t = await p.evaluate(() => {
      const r = s => { const b = document.querySelector(s).getBoundingClientRect(); return { l: Math.round(b.left), w: Math.round(b.width), t: Math.round(b.top) }; };
      return { stage: r('.stage'), side: r('.side'), tabbar: getComputedStyle(document.getElementById('tabbar')).display };
    });
    ok(t.stage.t < t.side.t, '画布置顶（stage 顶部在 side 之上）');
    ok(t.stage.w > 900, `画布接近满宽（${t.stage.w}px）`);
    ok(t.side.w > 900, `侧栏全宽（${t.side.w}px）`);
    eq(t.tabbar, 'none', '平板不显示 tabbar');
    await p.close();
  }

  // ---------- 手机 ----------
  {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await p.goto(FILE);
    await p.waitForFunction(() => !!window.__state);
    await p.click('#btnSample');
    await p.waitForFunction(() => window.__state.rows.length >= 2, null, { timeout: 8000 });
    await p.waitForTimeout(300);

    console.log('\n=== 3. 手机 <768px：单栏 + 底部 Tab ===');
    const m = await p.evaluate(() => ({
      tabbar: getComputedStyle(document.getElementById('tabbar')).display,
      vis: { stage: getComputedStyle(document.querySelector('.stage')).display, side: getComputedStyle(document.querySelector('.side')).display },
      onBtn: document.querySelector('.tabbar button.on').dataset.tab,
      btns: [...document.querySelectorAll('.tabbar button')].map(b => b.dataset.tab),
    }));
    eq(m.tabbar, 'flex', 'tabbar 显示');
    ok(m.vis.stage !== 'none' && m.vis.side === 'none', '默认只显示预览：' + JSON.stringify(m.vis));
    eq(m.onBtn, 'preview', '默认选中「预览」');
    eq(m.btns.join(','), 'preview,rows,tools', '三个 Tab 齐全');

    console.log('\n=== 4. Tab 切换：左栏 6 卡分组显隐 + 滚动位置记忆 ===');
    // 切到歌词行：显示歌词行组（歌谱图片/歌词行/当前行），隐藏工具组
    await p.click('.tabbar button[data-tab="rows"]');
    await p.waitForTimeout(200);
    const r1 = await p.evaluate(() => ({
      vis: Object.fromEntries([...document.querySelectorAll('.side > .card')].map(c => [c.id, getComputedStyle(c).display])),
      stage: getComputedStyle(document.querySelector('.stage')).display,
      on: document.querySelector('.tabbar button.on').dataset.tab,
      bodyCls: document.body.className,
    }));
    ok(r1.vis.cardImg !== 'none' && r1.vis.cardRows !== 'none' && r1.vis.cardCur !== 'none',
       '「歌词行」Tab 显示歌谱图片/歌词行/当前行');
    ok(r1.vis.cardFont === 'none' && r1.vis.cardType === 'none' && r1.vis.cardBg === 'none',
       '「歌词行」Tab 隐藏工具组（字体/排版与输出/画布背景）');
    ok(r1.stage === 'none', '「歌词行」Tab 隐藏预览');
    eq(r1.on, 'rows', '选中态跟随');
    ok(r1.bodyCls === 'tab-rows', 'body class 切换为 tab-rows');
    // 在歌词行页往下滚一段（把视口压矮，确保内容超过一屏才测得出来）
    await p.setViewportSize({ width: 390, height: 430 });
    await p.waitForTimeout(200);
    await p.evaluate(() => window.scrollTo(0, 400));
    await p.waitForTimeout(120);
    const scrolled = await p.evaluate(() => window.scrollY);
    ok(scrolled > 200, '歌词行页可滚动（scrollY=' + scrolled + '）');
    // 切到工具：显示工具组，隐藏歌词行组
    await p.click('.tabbar button[data-tab="tools"]');
    await p.waitForTimeout(200);
    const r2 = await p.evaluate(() => ({
      vis: Object.fromEntries([...document.querySelectorAll('.side > .card')].map(c => [c.id, getComputedStyle(c).display])),
      stage: getComputedStyle(document.querySelector('.stage')).display,
    }));
    ok(r2.vis.cardFont !== 'none' && r2.vis.cardType !== 'none' && r2.vis.cardBg !== 'none',
       '「工具」Tab 显示字体/排版与输出/画布背景');
    ok(r2.vis.cardImg === 'none' && r2.vis.cardRows === 'none' && r2.vis.cardCur === 'none',
       '「工具」Tab 隐藏歌词行组');
    ok(r2.stage === 'none', '「工具」Tab 隐藏预览');
    // 切回歌词行，滚动位置应恢复
    await p.click('.tabbar button[data-tab="rows"]');
    await p.waitForTimeout(250);
    const restored = await p.evaluate(() => window.scrollY);
    ok(Math.abs(restored - scrolled) < 30, `切回「歌词行」滚动位置恢复（${scrolled} → ${restored}）`);
    // 重复点同一个 Tab 不应有副作用
    await p.click('.tabbar button[data-tab="rows"]');
    await p.waitForTimeout(150);
    eq(await p.evaluate(() => document.body.className), 'tab-rows', '重复点同一 Tab 无副作用');
    // 切到预览
    await p.click('.tabbar button[data-tab="preview"]');
    await p.waitForTimeout(200);
    const r3 = await p.evaluate(() => ({ stage: getComputedStyle(document.querySelector('.stage')).display, side: getComputedStyle(document.querySelector('.side')).display, on: document.querySelector('.tabbar button.on').dataset.tab }));
    ok(r3.stage !== 'none' && r3.side === 'none' && r3.on === 'preview', '切回「预览」：只显示画布');

    console.log('\n=== 5. Tab 徽标跟随行数 ===');
    const n = await p.evaluate(() => {
      const el = document.getElementById('tabRowN');
      return { hidden: el.hidden, text: el.textContent, disp: getComputedStyle(el).display };
    });
    ok(n.hidden === false && n.text === '2', '徽标显示 2 行：' + JSON.stringify(n));
    // 手机上弹层仍可用（OCR 入口在左栏歌谱卡里，先切到「歌词行」Tab）
    console.log('\n=== 6. 手机上弹层 ===');
    await p.click('.tabbar button[data-tab="rows"]');
    await p.waitForTimeout(200);
    await p.click('#btnOcrOpen');
    await p.waitForTimeout(250);
    const ob = await p.evaluate(() => {
      const b = document.querySelector('#ocrModal .box').getBoundingClientRect();
      return { open: !document.getElementById('ocrModal').hidden, w: Math.round(b.width), vw: window.innerWidth };
    });
    ok(ob.open, 'OCR 弹层可打开');
    ok(ob.w <= ob.vw, `弹层不超出屏幕（${ob.w} ≤ ${ob.vw}）`);
    await p.keyboard.press('Escape');
    await p.waitForTimeout(150);
    ok(await p.evaluate(() => document.getElementById('ocrModal').hidden), 'Esc 关闭');
    // 手机上空状态大引导的步骤竖排
    console.log('\n=== 7. 手机上空状态引导竖排 ===');
    const p2 = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await p2.goto(FILE);
    await p2.waitForFunction(() => !!window.__state);
    await p2.waitForTimeout(200);
    const st = await p2.evaluate(() => {
      const steps = [...document.querySelectorAll('#emptyGuide .step')].map(s => Math.round(s.getBoundingClientRect().top));
      return { dir: getComputedStyle(document.querySelector('#emptyGuide .steps')).flexDirection, steps, tabbar: getComputedStyle(document.getElementById('tabbar')).display };
    });
    eq(st.dir, 'column', '手机上三步卡片竖排');
    ok(st.steps[0] < st.steps[1] && st.steps[1] < st.steps[2], '三步按 1→2→3 纵向排列');
    eq(st.tabbar, 'flex', '空状态页也显示 tabbar');
    await p2.close();

    console.log('\n=== 8. JS 错误检查 ===');
    ok(errs.length === 0, errs.length ? errs.join(' | ') : '全程零 JS 错误');
    await p.close();
  }

  await browser.close();
  console.log(`\n========== 通过 ${pass} / 失败 ${fail} ==========`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
