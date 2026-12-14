/**
 * 复制图片加固专项测试（三通道 / 状态徽标 / 错误分类 / 预热缓存）
 * 覆盖：ClipboardItem 通道、canvas 兜底通道、img 兜底通道、状态徽标可见、
 *      失败原因分类文案、预热缓存命中、按钮状态复位、零 JS 错误
 */
const { chromium } = require('playwright');
const path = require('path');

const FILE = 'file:///' + path.resolve(__dirname, '歌谱歌词替换工具.html').replace(/\\/g, '/');
const EXE = 'C:/Users/lkbin/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';

let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log('  ✓ ' + m)) : (fail++, console.log('  ✗ ' + m)); };

(async () => {
  const browser = await chromium.launch({ executablePath: EXE });
  const ctx = await browser.newContext({
    viewport: { width: 1560, height: 1000 },
    permissions: ['clipboard-read', 'clipboard-write']
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });

  await page.goto(FILE);
  await page.waitForFunction(() => !!window.__state);

  console.log('\n[1] 状态徽标存在且默认隐藏');
  {
    const s = await page.evaluate(() => {
      const el = document.getElementById('copyStatus');
      return { exists: !!el, hidden: el ? el.hidden : null, cls: el ? el.className : '' };
    });
    ok(s.exists, '顶栏存在复制状态徽标 #copyStatus');
    ok(s.hidden === true, '未复制时徽标隐藏');
  }

  console.log('\n[2] 载入图片后复制成功：徽标变「已复制」');
  {
    await page.evaluate(() => window.drawSample());
    await page.waitForFunction(() => window.__state.rows.length === 2);
    await page.click('#btnCopyTop');
    await page.waitForTimeout(1200);
    const s = await page.evaluate(() => {
      const el = document.getElementById('copyStatus');
      return { hidden: el.hidden, cls: el.className, text: el.textContent, disabled: document.getElementById('btnCopyTop').disabled };
    });
    ok(s.hidden === false && /已复制/.test(s.text), '徽标显示复制成功：' + s.text);
    ok(/ok/.test(s.cls), '成功态样式类正确（' + s.cls + '）');
    ok(s.disabled === false, '复制后按钮恢复可用');
  }

  console.log('\n[3] 剪贴板里确实是 PNG，且尺寸 = 画布 × 倍率');
  {
    const clip = await page.evaluate(async () => {
      try{
        const items = await navigator.clipboard.read();
        for(const it of items){
          for(const t of it.types){
            if(t.startsWith('image/')){
              const b = await it.getType(t);
              const buf = new Uint8Array(await b.arrayBuffer());
              const head = Array.from(buf.slice(0, 24));
              return { type:t, size:buf.length, w: head[16]*16777216 + head[17]*65536 + head[18]*256 + head[19], h: head[20]*16777216 + head[21]*65536 + head[22]*256 + head[23] };
            }
          }
        }
        return null;
      }catch(e){ return { err: e.name }; }
    });
    const expect = await page.evaluate(() => {
      const c = document.getElementById('cv');
      return { w: c.width, h: c.height };
    });
    ok(clip && /^image\/png/.test(clip.type), '剪贴板内容为 PNG（' + (clip ? clip.type : 'null') + '）');
    if (clip && clip.w) ok(clip.w === expect.w && clip.h === expect.h, `图片尺寸 ${clip.w}×${clip.h} 与画布一致`);
  }

  console.log('\n[4] 预热缓存：改歌词后自动预生成，点击时零延迟命中缓存');
  {
    const r = await page.evaluate(async () => {
      // 改一个字 → render → 触发 copyWarm（debounce 1.2s + 空闲回调）
      window.__state.rows[0].text = '预热测试';
      window.__state.rows[0].mode = 'replace';
      window.__render();
      await new Promise(r => setTimeout(r, 2200));
      const c = window.__COPY || null;
      return { hasBlob: !!(c && c.blob), key: c ? c.key.length : 0 };
    });
    ok(r.hasBlob === true, '参数变化后自动预热出 PNG blob（点击即可秒写剪贴板）');
  }

  console.log('\n[5] 兜底通道：屏蔽异步 API 后仍能复制');
  {
    const r = await page.evaluate(async () => {
      const realClip = navigator.clipboard, realItem = window.ClipboardItem;
      try { Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }); } catch(e){}
      window.ClipboardItem = undefined;
      const blob = await new Promise(res => document.getElementById('cv').toBlob(res, 'image/png'));
      const how = await window.__writeClipboardImage(blob);
      try { Object.defineProperty(navigator, 'clipboard', { value: realClip, configurable: true }); } catch(e){}
      window.ClipboardItem = realItem;
      return { how };
    });
    ok(r.how === 'exec' || r.how === 'exec-img', '异步通道不可用时兜底通道生效（' + r.how + '）');
  }

  console.log('\n[6] 错误分类：全部通道失败时给出可执行指引');
  {
    const r = await page.evaluate(async () => {
      const realClip = navigator.clipboard, realItem = window.ClipboardItem, realExec = document.execCommand;
      try { Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }); } catch(e){}
      window.ClipboardItem = undefined;
      document.execCommand = () => false;                       // 三通道全灭
      await window.__copyPNG();
      const el = document.getElementById('copyStatus');
      const out = { cls: el.className, text: el.textContent, tip: document.getElementById('copyTip').textContent };
      try { Object.defineProperty(navigator, 'clipboard', { value: realClip, configurable: true }); } catch(e){}
      window.ClipboardItem = realItem;
      document.execCommand = realExec;
      return out;
    });
    ok(/err/.test(r.cls), '失败态样式类正确（' + r.cls + '）');
    ok(/复制失败/.test(r.text), '徽标显示失败：' + r.text);
    ok(/导出 PNG|浏览器|剪贴板/.test(r.tip), '给出可执行的替代方案：' + r.tip.slice(0, 46));
  }

  console.log('\n[7] 错误分类文案映射');
  {
    const r = await page.evaluate(() => ({
      focus: window.__copyFailReason ? window.__copyFailReason({ name:'NotAllowedError', message:'Write permission denied.' }) : '',
      type:  window.__copyFailReason ? window.__copyFailReason({ name:'TypeError', message:'x' }) : '',
      other: window.__copyFailReason ? window.__copyFailReason(new Error('boom')) : ''
    }));
    ok(/焦点|点击页面/.test(r.focus), 'NotAllowedError → 提示焦点问题');
    ok(/导出 PNG|不支持/.test(r.type), 'TypeError → 提示改用导出 PNG');
    ok(/boom/.test(r.other), '其它错误 → 带回原始信息');
  }

  console.log('\n[8] 残留清理与零错误');
  {
    const r = await page.evaluate(() => ({
      leftover: document.querySelectorAll('img[alt="clipboard"]').length,
      disabled: document.getElementById('btnCopyTop').disabled
    }));
    ok(r.leftover === 0, '无残留隐藏节点');
    ok(r.disabled === false, '按钮未卡在 disabled');
    ok(errors.length === 0, '零 JS 错误' + (errors.length ? '：' + errors.slice(0, 3).join(' | ') : ''));
  }

  await browser.close();
  console.log(`\n========== 复制加固测试：${pass} 通过 / ${fail} 失败 ==========`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERR', e); process.exit(1); });
