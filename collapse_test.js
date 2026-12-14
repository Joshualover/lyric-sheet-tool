/**
 * 左栏卡片下拉折叠测试（模块集中左栏 + 下拉显示）
 *   1. 默认开合态：主路径三张开、参数三张收
 *   2. 点击标题行切换展开 / 收起（class + body 显隐 + chevron 旋转）
 *   3. 键盘可达：Enter / 空格切换，aria-expanded 同步
 *   4. 选中行 → 「当前行」卡自动展开
 *   5. localStorage 持久化：刷新后保持
 *   6. localStorage 不可用时静默降级（不报错、仅本次会话生效）
 *   7. 折叠不影响功能：收起「字体」卡后字号滑块仍驱动重绘
 *   8. 手机上折叠态与 Tab 分组互不干扰
 */
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const DIR = 'C:/Users/lkbin/WorkBuddy/2026-10-05-17-41-33';
const FILE = 'file:///' + path.resolve(DIR + '/歌谱歌词替换工具.html').replace(/\\/g, '/');
const IMG = 'C:/Users/lkbin/.workbuddy/clipboard-images/clipboard-2026-10-05T09-41-44-763Z-0b9e337f.png';
const EXE = 'C:/Users/lkbin/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok   ' + msg); } else { fail++; console.log('  FAIL ' + msg); } };
const eq = (a, b, msg) => ok(a === b, `${msg}（期望 ${b}，实际 ${a}）`);

(async () => {
  const browser = await chromium.launch({ executablePath: EXE });

  // ---------- 桌面：默认态 / 点击 / 键盘 / 联动 / 持久化 ----------
  {
    const p = await browser.newPage({ viewport: { width: 1680, height: 1100 } });
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await p.goto(FILE);
    await p.waitForFunction(() => !!window.__state);

    console.log('\n=== 1. 默认开合态 ===');
    const d = await p.evaluate(() => {
      const cards = [...document.querySelectorAll('.side > .card[data-card]')];
      return {
        open: cards.filter(c => !c.classList.contains('collapsed')).map(c => c.dataset.card),
        closed: cards.filter(c => c.classList.contains('collapsed')).map(c => c.dataset.card),
        bodyDisp: Object.fromEntries(cards.map(c => [c.dataset.card, getComputedStyle(c.querySelector('.body')).display])),
        chevAll: cards.every(c => !!c.querySelector('h2 .chev')),
        h2Role: cards.every(c => c.querySelector('h2').getAttribute('role') === 'button'),
      };
    });
    eq(d.open.join(','), 'cardImg,cardRows,cardCur', '默认展开：歌谱图片 / 歌词行 / 当前行');
    eq(d.closed.join(','), 'cardFont,cardType,cardBg', '默认收起：字体 / 排版与输出 / 画布背景');
    ok(d.bodyDisp.cardFont === 'none' && d.bodyDisp.cardType === 'none' && d.bodyDisp.cardBg === 'none',
       '收起的卡 body 不占位（display:none）');
    ok(d.bodyDisp.cardImg === 'block' && d.bodyDisp.cardRows === 'block' && d.bodyDisp.cardCur === 'block',
       '展开的卡 body 正常显示');
    ok(d.chevAll, '每张卡标题都带 chevron 指示');
    ok(d.h2Role, '标题行带 role=button（可点击语义）');

    console.log('\n=== 2. 点击标题切换 ===');
    const chevState = () => p.evaluate(() => ({
      collapsed: document.getElementById('cardFont').classList.contains('collapsed'),
      body: getComputedStyle(document.querySelector('#cardFont .body')).display,
      chevT: getComputedStyle(document.querySelector('#cardFont > h2 .chev')).transform,
    }));
    await p.click('#cardFont > h2');
    await p.waitForTimeout(300);   // 等 .18s 旋转动画结束再读 computed transform
    let t = await chevState();
    ok(!t.collapsed && t.body === 'block', '点「字体」标题 → 展开');
    ok(t.chevT === 'none' || t.chevT === 'matrix(1, 0, 0, 1, 0, 0)', '展开时 chevron 不旋转');
    await p.click('#cardFont > h2');
    await p.waitForTimeout(300);
    t = await chevState();
    ok(t.collapsed && t.body === 'none', '再点一次 → 收起');
    ok(/^matrix\(0, -1, 1, 0, 0, 0\)$/.test(t.chevT), `收起时 chevron 旋转 -90°（transform=${t.chevT}）`);

    console.log('\n=== 3. 键盘可达 ===');
    await p.focus('#cardType > h2');
    await p.keyboard.press('Enter');
    t = await p.evaluate(() => ({
      collapsed: document.getElementById('cardType').classList.contains('collapsed'),
      aria: document.querySelector('#cardType > h2').getAttribute('aria-expanded'),
    }));
    ok(!t.collapsed && t.aria === 'true', 'Enter 展开「排版与输出」+ aria-expanded=true');
    await p.keyboard.press(' ');
    t = await p.evaluate(() => ({
      collapsed: document.getElementById('cardType').classList.contains('collapsed'),
      aria: document.querySelector('#cardType > h2').getAttribute('aria-expanded'),
    }));
    ok(t.collapsed && t.aria === 'false', '空格收起 + aria-expanded=false');

    console.log('\n=== 4. 选中行 → 当前行卡自动展开 ===');
    await p.evaluate(() => { window.__collapseApplyAll(); });   // 复位默认态
    await p.evaluate(() => { document.getElementById('cardCur').classList.add('collapsed'); });  // 手动收起
    const beforeSel = await p.evaluate(() => document.getElementById('cardCur').classList.contains('collapsed'));
    const b64 = fs.readFileSync(IMG).toString('base64');
    await p.evaluate(async (u) => { const i = new Image(); i.onload = () => window.__setImage(i); i.src = u; return new Promise(r => setTimeout(r, 3500)); }, 'data:image/png;base64,' + b64);
    const afterSel = await p.evaluate(() => {
      window.__state.sel = 0;
      window.__renderRowList();
      return {
        collapsed: document.getElementById('cardCur').classList.contains('collapsed'),
        name: document.getElementById('curRowName').textContent,
        ls: localStorage.getItem('cardCollapse.v1'),
      };
    });
    ok(beforeSel === true, '前置：当前行卡已手动收起');
    ok(afterSel.collapsed === false, '选中行后自动展开（不用先去点标题）');
    ok(/当前行 · 行 1/.test(afterSel.name), '标题联动为「当前行 · 行 1」');
    ok(/"cardCur":true/.test(afterSel.ls || ''), '自动展开结果写入 localStorage');

    console.log('\n=== 5. localStorage 持久化 ===');
    await p.click('#cardBg > h2');   // 展开背景卡
    await p.reload();
    await p.waitForFunction(() => !!window.__state);
    const pers = await p.evaluate(() => ({
      bgOpen: !document.getElementById('cardBg').classList.contains('collapsed'),
      curOpen: !document.getElementById('cardCur').classList.contains('collapsed'),
      fontClosed: document.getElementById('cardFont').classList.contains('collapsed'),
    }));
    ok(pers.bgOpen, '刷新后「画布背景」保持展开');
    ok(pers.curOpen, '刷新后「当前行」保持展开（自动展开的也记住）');
    ok(pers.fontClosed, '刷新后「字体」保持收起');

    console.log('\n=== 6. localStorage 不可用 → 静默降级 ===');
    const p2 = await browser.newPage({ viewport: { width: 1680, height: 1100 } });
    const errs2 = [];
    p2.on('pageerror', e => errs2.push(e.message));
    p2.on('console', m => { if (m.type() === 'error') errs2.push(m.text()); });
    await p2.addInitScript(() => {
      // 模拟隐私模式：一写就抛
      const store = {};
      Object.defineProperty(window, 'localStorage', { value: {
        getItem: k => (k in store ? store[k] : null),
        setItem: k => { throw new Error('QuotaExceededError'); },
        removeItem: k => { delete store[k]; },
      } });
    });
    await p2.goto(FILE);
    await p2.waitForFunction(() => !!window.__state);
    const deg = await p2.evaluate(() => {
      const h = document.querySelector('#cardFont > h2');
      h.click();
      const h2 = document.querySelector('#cardType > h2');
      h2.click();
      return {
        fontOpen: !document.getElementById('cardFont').classList.contains('collapsed'),
        typeOpen: !document.getElementById('cardType').classList.contains('collapsed'),
      };
    });
    ok(deg.fontOpen && deg.typeOpen, 'localStorage 写入失败时切换仍生效（仅不持久化）');
    ok(errs2.length === 0, '降级过程零 JS 错误');
    await p2.close();

    console.log('\n=== 7. 折叠不影响功能 ===');
    // 刷新后画布是空的，先重新载入测试图
    await p.evaluate(async (u) => { const i = new Image(); i.onload = () => window.__setImage(i); i.src = u; return new Promise(r => setTimeout(r, 3500)); }, 'data:image/png;base64,' + b64);
    // 「字体」卡收起状态下，字号滑块仍驱动重绘（墨迹量测）
    await p.evaluate(() => {
      window.__collapseApplyAll();
      document.getElementById('cardFont').classList.add('collapsed');
      const S = window.__state;
      S.rows[0].mode = 'replace'; S.rows[0].text = '你当藉主说你必定胜过魔鬼一切能力！'; S.rows[0].prefix = '二';
      S.rows[1].mode = 'replace'; S.rows[1].text = '应当从主支取权柄，践踏地上蛇头龙体。';
      window.__render();
    });
    const ink = await p.evaluate(() => {
      const cv = document.querySelector('#cv'), g = cv.getContext('2d');
      const measure = () => {
        const d = g.getImageData(0, Math.round(cv.height * 0.28), cv.width, Math.round(cv.height * 0.2)).data;
        let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) dark++;
        return dark;
      };
      const s = document.querySelector('#pSize');
      const out = {};
      s.value = 40; s.dispatchEvent(new Event('input')); out.a = measure();
      s.value = 56; s.dispatchEvent(new Event('input')); out.b = measure();
      s.value = 40; s.dispatchEvent(new Event('input')); out.c = measure();
      return out;
    });
    const changed = Math.abs(ink.b - ink.a) / ink.a;
    ok(changed > 0.03, `收起「字体」卡后字号滑块仍生效（墨迹 ${ink.a} → ${ink.b}，变化 ${(changed * 100).toFixed(1)}%）`);
    ok(Math.abs(ink.a - ink.c) / ink.a < 0.02, `滑块回位一致（${ink.a} ≈ ${ink.c}）`);

    console.log('\n=== 8. 手机上折叠态与 Tab 分组互不干扰 ===');
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(300);
    const m = await p.evaluate(() => ({
      curOpen: !document.getElementById('cardCur').classList.contains('collapsed'),
      fontClosed: document.getElementById('cardFont').classList.contains('collapsed'),
    }));
    ok(m.curOpen && m.fontClosed, '手机上保持桌面端设好的开合态');
    await p.click('.tabbar button[data-tab="tools"]');
    await p.waitForTimeout(150);
    const mt = await p.evaluate(() => ({
      font: getComputedStyle(document.getElementById('cardFont')).display,
      fontOpen: !document.getElementById('cardFont').classList.contains('collapsed'),
      img: getComputedStyle(document.getElementById('cardImg')).display,
    }));
    ok(mt.font !== 'none' && mt.fontOpen === false, '「工具」Tab 显示收起的「字体」卡（折叠态保留，body 仍不占位）');
    ok(mt.img === 'none', '「工具」Tab 隐藏歌谱图片卡');

    ok(errs.length === 0, '全程零 JS 错误');
    await p.close();
  }

  await browser.close();
  console.log(`\n========== 通过 ${pass} / 失败 ${fail} ==========`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
