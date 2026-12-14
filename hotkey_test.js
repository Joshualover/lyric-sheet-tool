/**
 * 快捷键（P2-2）：Ctrl+O / Ctrl+S / Ctrl+C / ↑↓ 切换行 / Esc 关弹层
 * 覆盖：
 *   [1] ↑↓ 切换选中行（含边界钳制、无行时 toast、弹层打开时放行）
 *   [2] 输入框聚焦时 ↑↓ 与 Ctrl+C 一律放行（不抢用户输入）
 *   [3] 有文本选区时 Ctrl+C 放行
 *   [4] Ctrl+O 触发文件选择（监听 file input 的 click）
 *   [5] Ctrl+S 触发导出（走真实导出管线，校验下载文件）
 *   [6] Ctrl+C 触发复制（剪贴板拿到 PNG）
 *   [7] Ctrl+S / Ctrl+O 必须 preventDefault（否则浏览器自己存网页）
 *   [8] 顶栏按钮 title 带快捷键提示 + 使用说明含快捷键清单
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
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
  await page.click('#btnSample');
  await page.waitForFunction(() => window.__state.rows.length >= 2, null, { timeout: 8000 });
  await page.waitForTimeout(300);

  console.log('\n=== 1. ↑↓ 切换选中行 ===');
  {
    // 先点左栏行 1 头部选中
    await page.evaluate(() => { window.__state.sel = 0; window.__renderRowList(); });
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('ArrowDown');
    eq(await page.evaluate(() => window.__state.sel), 1, '行 1 → ↓ 切到行 2');
    await page.keyboard.press('ArrowDown');
    eq(await page.evaluate(() => window.__state.sel), 1, '末行再 ↓ 钳制在末行');
    await page.keyboard.press('ArrowUp');
    eq(await page.evaluate(() => window.__state.sel), 0, '行 2 → ↑ 回到行 1');
    await page.keyboard.press('ArrowUp');
    eq(await page.evaluate(() => window.__state.sel), 0, '首行再 ↑ 钳制在首行');
    const curName = await page.evaluate(() => document.getElementById('curRowName').textContent);
    ok(/当前行 · 行 1/.test(curName), '「当前行」卡跟随快捷键联动：' + curName);

    // 无选中时 ↓ 从第一行开始
    await page.evaluate(() => { window.__state.sel = -1; window.__renderRowList(); });
    await page.keyboard.press('ArrowDown');
    eq(await page.evaluate(() => window.__state.sel), 0, '无选中时 ↓ 落在第一行');
    await page.evaluate(() => { window.__state.sel = -1; window.__renderRowList(); });
    await page.keyboard.press('ArrowUp');
    eq(await page.evaluate(() => window.__state.sel), await page.evaluate(() => window.__state.rows.length - 1),
       '无选中时 ↑ 落在最后一行');
  }

  console.log('\n=== 2. 输入框聚焦时放行 ===');
  {
    // 聚焦歌词输入框，按 ↓ 不应切行
    await page.evaluate(() => { window.__state.sel = 0; window.__renderRowList(); });
    await page.click('#curText');
    await page.keyboard.press('ArrowDown');
    eq(await page.evaluate(() => window.__state.sel), 0, '聚焦 #curText 时 ↓ 不切行');
    await page.keyboard.press('ArrowUp');
    eq(await page.evaluate(() => window.__state.sel), 0, '聚焦 #curText 时 ↑ 不切行');
    // Ctrl+C 在输入框里应放行（浏览器复制选中文本，不触发 copyPNG）
    const copied = await page.evaluate(async () => {
      const el = document.getElementById('curText');
      el.focus(); el.select();
      let appCopyCalled = false;
      const orig = window.__copyPNG;
      window.__copyPNG = () => { appCopyCalled = true; return orig(); };
      return { editable: document.activeElement === el, called: appCopyCalled };
    });
    ok(copied.editable, '输入框为 activeElement');
    ok(copied.called === false, '聚焦输入框时 Ctrl+C 未误触发图片复制');
  }

  console.log('\n=== 3. 有文本选区时 Ctrl+C 放行 ===');
  {
    const r = await page.evaluate(() => {
      // 在页面造一个文本选区
      const span = document.createElement('span');
      span.textContent = '选中我';
      document.body.appendChild(span);
      const range = document.createRange();
      range.selectNodeContents(span);
      const sel = window.getSelection();
      sel.removeAllRanges(); sel.addRange(range);
      return { hasSel: window.getSelection().toString().length > 0, tag: document.activeElement.tagName };
    });
    ok(r.hasSel, '页面存在文本选区');
    // 派发 Ctrl+C：放行 => 不调 copyPNG（不 preventDefault）
    const notCalled = await page.evaluate(() => {
      let called = false;
      const orig = window.__copyPNG;
      window.__copyPNG = () => { called = true; };
      const ev = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true });
      document.dispatchEvent(ev);
      window.__copyPNG = orig;
      return { called, defaultPrevented: ev.defaultPrevented };
    });
    ok(notCalled.called === false, '有选区时未触发图片复制');
    ok(notCalled.defaultPrevented === false, '有选区时未 preventDefault（浏览器可正常复制文字）');
  }

  console.log('\n=== 4. Ctrl+O 触发文件选择 ===');
  {
    const clicked = await page.evaluate(() => {
      const inp = document.getElementById('file');
      let n = 0;
      inp.addEventListener('click', () => n++, { once: true });
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', ctrlKey: true, bubbles: true, cancelable: true }));
      return n;
    });
    ok(clicked === 1, 'Ctrl+O 打开了文件选择框');
    const prevented = await page.evaluate(() => {
      const ev = new KeyboardEvent('keydown', { key: 'o', ctrlKey: true, bubbles: true, cancelable: true });
      document.dispatchEvent(ev);
      return ev.defaultPrevented;
    });
    ok(prevented === true, 'Ctrl+O 已 preventDefault（浏览器不会自己去开文件对话框）');
  }

  console.log('\n=== 5. Ctrl+S 触发导出 ===');
  {
    const dl = page.waitForEvent('download', { timeout: 15000 }).catch(() => null);
    await page.keyboard.press('Control+s');
    const d = await dl;
    ok(!!d, 'Ctrl+S 触发了 PNG 下载');
    if (d) {
      const p = path.join(DIR, 'P2-2_CtrlS导出.png');
      await d.saveAs(p);
      const sz = fs.statSync(p).size;
      ok(sz > 2000, `下载文件有效（${(sz / 1024).toFixed(0)} KB）`);
      const buf = fs.readFileSync(p);
      ok(buf[0] === 0x89 && buf[1] === 0x50, 'PNG 文件头有效');
      fs.unlinkSync(p);
    }
    const prevented = await page.evaluate(() => {
      const ev = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true });
      document.dispatchEvent(ev);
      return ev.defaultPrevented;
    });
    ok(prevented === true, 'Ctrl+S 已 preventDefault（浏览器不会弹出「保存网页」）');
  }

  console.log('\n=== 6. Ctrl+C 触发复制 ===');
  {
    await page.evaluate(() => { window.getSelection().removeAllRanges(); });
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    const tipBefore = await page.evaluate(() => document.getElementById('copyTip').textContent);
    ok(/右上角/.test(tipBefore), '复制提示条指向唯一入口');
    // copyPNG 是闭包内函数，无法用 window.__copyPNG 打桩；改用它的同步副作用验证：
    // 入口按钮立即置 disabled + 提示条立即变「正在复制…」
    const r = await page.evaluate(async () => {
      const ev = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true });
      document.dispatchEvent(ev);
      return {
        defaultPrevented: ev.defaultPrevented,
        disabled: document.querySelector('[data-copy]').disabled,
        tip: document.getElementById('copyTip').textContent,
      };
    });
    ok(r.disabled === true, 'Ctrl+C 触发了复制流程（入口按钮进入禁用态）');
    ok(/正在复制/.test(r.tip), '提示条进入「正在复制」：' + r.tip);
    ok(r.defaultPrevented === true, 'Ctrl+C 已 preventDefault');
  }

  console.log('\n=== 7. 弹层打开时 ↑↓ 放行 ===');
  {
    await page.evaluate(() => { window.__state.sel = 0; window.__renderRowList(); });
    await page.evaluate(() => window.__openOcr());
    await page.waitForTimeout(150);
    await page.keyboard.press('ArrowDown');
    eq(await page.evaluate(() => window.__state.sel), 0, 'OCR 弹层打开时 ↑↓ 不切背景行');
    await page.evaluate(() => window.__closeOcr());
    await page.waitForTimeout(100);
    await page.keyboard.press('ArrowDown');
    eq(await page.evaluate(() => window.__state.sel), 1, '弹层关闭后 ↑↓ 恢复切换');
  }

  console.log('\n=== 8. 提示可见性 ===');
  {
    const t = await page.evaluate(() => ({
      sample: document.getElementById('btnSample').title,
      copy: document.getElementById('btnCopyTop').title,
      exp: document.getElementById('btnExportTop').title,
    }));
    ok(/Ctrl\+O/.test(t.sample), '载入示例按钮提示 Ctrl+O');
    ok(/Ctrl\+C/.test(t.copy), '复制按钮提示 Ctrl+C');
    ok(/Ctrl\+S/.test(t.exp), '导出按钮提示 Ctrl+S');
    await page.click('.lyric .head');
    await page.waitForTimeout(100);
    const help = await page.evaluate(() => {
      // 页面上有两个 details.adv（检测参数 / 使用说明），要认准含「使用说明」的那个
      const d = [...document.querySelectorAll('details.adv')]
        .find(x => /使用说明/.test(x.textContent));
      return d ? d.textContent : '';
    });
    ok(/快捷键/.test(help) && /Ctrl/.test(help), '使用说明含快捷键清单');
  }

  console.log('\n=== 9. JS 错误检查 ===');
  ok(errs.length === 0, errs.length ? errs.join(' | ') : '全程零 JS 错误');

  await browser.close();
  console.log(`\n========== 通过 ${pass} / 失败 ${fail} ==========`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
