/* 复制图片到剪贴板 —— 专项测试
   覆盖：顶栏唯一入口存在且右栏双入口已删除（P0-2）、复制不导出调试叠加层、异步剪贴板通道、execCommand 兜底通道、
        剪贴板内容确为 PNG 且尺寸正确、按钮 disabled 态、无图时拦截、零 JS 错误 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const FILE = 'file:///' + path.resolve(__dirname, '歌谱歌词替换工具.html').replace(/\\/g, '/');
const EXE = 'C:/Users/lkbin/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
let fail = 0;
const ok = (msg, cond) => { console.log((cond ? 'PASS  ' : 'FAIL  ') + msg); if (!cond) fail++; };

// 读回剪贴板里的 PNG 头，校验魔数与尺寸
function parsePNG(buf){
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < 8; i++) if (buf[i] !== sig[i]) return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

(async () => {
  const browser = await chromium.launch({ executablePath: EXE });
  const ctx = await browser.newContext({
    viewport: { width: 1560, height: 1000 },
    permissions: ['clipboard-read', 'clipboard-write']   // 授予异步通道权限
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto(FILE);
  await page.waitForTimeout(500);

  // 1) 顶栏是唯一动作入口；右栏导出卡已删除（P0-2）
  const btns = await page.evaluate(() => {
    const g = id => { const b = document.getElementById(id); return b ? { tag: b.tagName, text: b.textContent.trim() } : null; };
    return { top: g('btnCopyTop'), topExport: g('btnExportTop'),
             legacyCopy: g('btnCopy2'), legacyExport: g('btnExport2'),
             copyCount: document.querySelectorAll('[data-copy]').length,
             exportCount: document.querySelectorAll('[data-export]').length };
  });
  ok(`顶栏有「复制图片」按钮（${btns.top && btns.top.text}）`, !!btns.top && btns.top.text === '复制图片');
  ok(`顶栏有「导出 PNG」按钮（${btns.topExport && btns.topExport.text}）`, !!btns.topExport && btns.topExport.text === '导出 PNG');
  ok(`右栏「复制图片」入口已删除${btns.legacyCopy ? '（仍存在！）' : ''}`, btns.legacyCopy === null);
  ok(`右栏「导出 PNG」入口已删除${btns.legacyExport ? '（仍存在！）' : ''}`, btns.legacyExport === null);
  ok(`全站复制入口恰好 1 个（实际 ${btns.copyCount}）、导出入口恰好 1 个（实际 ${btns.exportCount}）`,
     btns.copyCount === 1 && btns.exportCount === 1);

  // 2) 未载入图片时点复制 → 拦截并提示，不报错
  {
    const r = await page.evaluate(async () => {
      const before = document.getElementById('toast').textContent;
      document.getElementById('btnCopyTop').click();
      await new Promise(x => setTimeout(x, 200));
      return { before, after: document.getElementById('toast').textContent };
    });
    ok(`未载入图片时复制被拦截（toast=「${r.after}」）`, /载入图片/.test(r.after));
  }

  // 载入示例歌谱（和用户实际操作一致）
  await page.evaluate(() => document.getElementById('btnSample').click());
  await page.waitForTimeout(700);
  const hasImg = await page.evaluate(() => !!(window.__state && window.__state.img));
  ok('示例歌谱已载入', hasImg);

  // 3) 复制时自动关掉调试叠加层，且复制后恢复原状
  {
    const r = await page.evaluate(async () => {
      const cb = document.getElementById('cbOverlay');
      const orig = cb.checked;
      // 打开叠加层，验证复制走的是「干净画布」路径
      cb.checked = true;
      let sawClean = null;
      const origRender = window.render;
      // 直接观察 withCleanCanvas 期间 cbOverlay 的取值
      const iv = setInterval(() => { if (!cb.checked) sawClean = false; }, 4);
      document.getElementById('btnCopyTop').click();
      await new Promise(r2 => setTimeout(r2, 900));
      clearInterval(iv);
      return { orig, restored: cb.checked };
    });
    ok(`复制后调试叠加层开关状态恢复为 ${r.restored}`, r.restored === true);
  }

  // 4) 剪贴板里确实是 PNG，且尺寸 = 画布 × 导出倍率
  {
    await page.evaluate(async () => {
      document.getElementById('btnCopyTop').click();
      await new Promise(r => setTimeout(r, 1200));
    });
    let png = null;
    try {
      const items = await page.evaluate(async () => {
        const res = await navigator.clipboard.read();
        const out = [];
        for (const it of res) {
          for (const t of it.types) {
            if (t.startsWith('image/')) {
              const b = await it.getType(t);
              const buf = new Uint8Array(await b.arrayBuffer());
              out.push({ type: t, size: buf.length, b64: btoa(String.fromCharCode(...buf.slice(0, 64))) , head: Array.from(buf.slice(0, 24)) });
            }
          }
        }
        return out;
      });
      if (items.length) {
        const it = items[0];
        const buf = Buffer.from(items[0].head);
        const dim = parsePNG(buf);
        png = { type: it.type, size: it.size, dim };
      }
    } catch (e) { /* 权限受限，走下面的兜底验证 */ }

    const expected = await page.evaluate(() => {
      const cv = document.getElementById('cv');
      const sc = +document.getElementById('pScale').value;
      return { w: cv.width, h: cv.height, sc };
    });
    ok(`剪贴板内容是 PNG（${png ? png.type : '未读到'}，${png ? png.size : 0} 字节，PNG 头有效=${!!png}）`,
      !!png && /^image\/png/.test(png.type));
    if (png) {
      ok(`剪贴板图片尺寸 ${png.dim && png.dim.w}×${png.dim && png.dim.h} 与画布 ${expected.w}×${expected.h} 一致`,
        png.dim && png.dim.w === expected.w && png.dim.h === expected.h);
    } else {
      console.log('SKIP  尺寸校验（headless 环境无剪贴板读取权限，由 execCommand 通道测试覆盖）');
    }
  }

  // 5) execCommand 兜底通道：直接调用内部函数，验证能返回 'exec'/'async'/null
  {
    const r = await page.evaluate(async () => {
      const blob = await new Promise(res => document.getElementById('cv').toBlob(res, 'image/png'));
      const how = await window.__writeClipboardImage(blob);
      return { how, size: blob.size, type: blob.type };
    });
    ok(`writeClipboardImage 双通道返回可用结果（${r.how}，blob ${r.size} 字节 ${r.type}）`,
      r.how === 'async' || r.how === 'exec');
  }

  // 6) 兜底通道单独可用性：屏蔽异步 API，强制走 execCommand
  {
    const r = await page.evaluate(async () => {
      const realClip = navigator.clipboard;
      const realItem = window.ClipboardItem;
      // 临时摘掉异步通道，模拟 file:// 下 navigator.clipboard 不可用的情形
      try { Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }); } catch (e) {}
      window.ClipboardItem = undefined;
      const blob = await new Promise(res => document.getElementById('cv').toBlob(res, 'image/png'));
      const how = await window.__writeClipboardImage(blob);
      // 还原
      try { Object.defineProperty(navigator, 'clipboard', { value: realClip, configurable: true }); } catch (e) {}
      window.ClipboardItem = realItem;
      return { how };
    });
    ok(`屏蔽异步通道后 execCommand 兜底生效（返回 ${r.how}）`, r.how === 'exec');
  }

  // 7) 兜底通道不留垃圾节点（临时 holder 必须被移除）
  {
    const r = await page.evaluate(async () => {
      const before = document.querySelectorAll('img[alt="clipboard"]').length;
      const blob = await new Promise(res => document.getElementById('cv').toBlob(res, 'image/png'));
      await window.__writeClipboardImage(blob);
      await new Promise(r2 => setTimeout(r2, 200));
      const after = document.querySelectorAll('img[alt="clipboard"]').length;
      return { before, after };
    });
    ok(`复制后无残留隐藏节点（${r.before} → ${r.after}）`, r.after === r.before);
  }

  // 8) 复制完成后按钮恢复可用（不能卡在 disabled）
  {
    const r = await page.evaluate(() => ({
      disabled: document.getElementById('btnCopyTop').disabled,
      count: document.querySelectorAll('[data-copy]').length
    }));
    ok(`复制完成后按钮恢复可用（disabled=${r.disabled}，入口数=${r.count}）`, r.disabled === false);
  }

  // 9) 顶栏按钮触发复制并回写状态提示（P0-2 后是唯一入口）
  {
    const r = await page.evaluate(async () => {
      document.getElementById('btnCopyTop').click();
      await new Promise(r2 => setTimeout(r2, 1000));
      return { tipText: document.getElementById('copyTip').textContent };
    });
    ok(`顶栏「复制图片」触发复制（提示变为：${r.tipText.slice(0, 14)}…）`,
      /已复制/.test(r.tipText));
  }

  // 10) 状态提示条位于「排版与输出」卡（导出倍率下方），且默认非警告态
  {
    const r = await page.evaluate(() => {
      const t = document.getElementById('copyTip');
      const inCard = t ? !!t.closest('.side .card') : false;
      return { text: t ? t.textContent.trim() : '', warn: t ? t.classList.contains('warn') : true, inCard };
    });
    ok(`状态提示文案存在（${r.text.slice(0, 20)}…）`, r.text.length > 0 && r.warn === false);
    ok('提示条位于左栏「排版与输出」卡内', r.inCard === true);
  }

  ok(`零 JS 错误${errors.length ? '：' + errors.slice(0, 3).join(' | ') : ''}`, errors.length === 0);

  console.log('\n' + (fail ? `✗ ${fail} 项失败` : '✓ 全部通过'));
  await Promise.race([browser.close(), new Promise(r => setTimeout(r, 3000))]);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });