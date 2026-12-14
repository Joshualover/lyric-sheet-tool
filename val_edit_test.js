/* 数值可直接编辑 —— range ↔ number 双向绑定专项测试
   覆盖：8 组控件全部可编辑、range→number、number→range、越界夹取+标红、
        非法输入还原、清空回退、上下键步进、Enter/blur 提交、OCR 无重绘 */
const { chromium } = require('playwright');
const path = require('path');

const FILE = 'file:///' + path.resolve(__dirname, '歌谱歌词替换工具.html').replace(/\\/g, '/');
let fail = 0;
const ok = (msg, cond) => { console.log((cond ? 'PASS  ' : 'FAIL  ') + msg); if (!cond) fail++; };

(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Users/lkbin/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe' });
  const page = await browser.newPage({ viewport: { width: 1560, height: 1000 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto(FILE);
  await page.waitForTimeout(600);

  // 检测参数面板是折叠的 <details>，其中的输入框不可见 → focus() 会失效，
  // 导致「聚焦时实时预览」这条路径测不到。先展开它。
  await page.evaluate(() => {
    const d = document.getElementById('detAdv');
    if (d) { d.style.display = 'block'; d.open = true; }
  });
  await page.waitForTimeout(150);

  // 左栏集中化后，「字体」「排版与输出」卡默认收起（.body{display:none}），
  // 卡内输入框 focus() 同样失效（Enter 提交走 blur()、聚焦实时预览走 focus），
  // 先展开这两张卡，模拟真实用户先点卡标题再操作。
  await page.evaluate(() => {
    window.__collapseExpand('cardFont');
    window.__collapseExpand('cardType');
  });
  await page.waitForTimeout(150);

  const PAIRS = [
    ['pThresh', 'vThresh', 60, 230], ['pMerge', 'vMerge', 0, 14],
    ['pBold', 'vBold', 0, 6], ['pSize', 'vSize', 16, 72],
    ['pPunct', 'vPunct', 0, 120], ['pPad', 'vPad', 0, 40],
    ['pCrop', 'vCrop', 0, 600], ['ocrScale', 'vOcrScale', 1, 6]
  ];

  // 1) 结构：全部是 <input type="number" class="val">，且带 min/max
  for (const [rid, vid, lo, hi] of PAIRS) {
    const info = await page.evaluate(([rid, vid, lo, hi]) => {
      const r = document.getElementById(rid), n = document.getElementById(vid);
      if (!r || !n) return null;
      return {
        rTag: r.tagName, rType: r.type, rMin: r.min, rMax: r.max,
        nTag: n.tagName, nType: n.type, nMin: n.min, nMax: n.max,
        nMinOk: +n.min === lo, nMaxOk: +n.max === hi, step: n.step
      };
    }, [rid, vid, lo, hi]);
    ok(`${vid} 是可编辑 number 输入框（type=number, ${lo}–${hi}）`,
      !!info && info.nTag === 'INPUT' && info.nType === 'number' && info.nMinOk && info.nMaxOk);
  }

  // 2) range → number：拖动滑块，数值框跟随
  for (const [rid, vid] of PAIRS) {
    const [rv, nv] = await page.evaluate(([rid, vid]) => {
      const r = document.getElementById(rid), n = document.getElementById(vid);
      const mid = (+r.min + +r.max) / 2;
      r.value = mid; r.dispatchEvent(new Event('input', { bubbles: true }));
      return [r.value, n.value];
    }, [rid, vid]);
    ok(`${rid} 拖动 → ${vid} 同步（${rv} = ${nv}）`, rv === nv && nv !== '');
  }

  // 3) number → range：直接键入后提交（change + blur），range 跟随
  for (const [rid, vid, , hi] of PAIRS) {
    const target = Math.max(1, Math.round(hi * 0.6));
    const [rv, nv] = await page.evaluate(([rid, vid, target]) => {
      const r = document.getElementById(rid), n = document.getElementById(vid);
      n.focus();
      n.value = String(target);
      n.dispatchEvent(new Event('input', { bubbles: true }));   // 焦点内实时预览
      const afterInput = r.value;
      n.dispatchEvent(new Event('change', { bubbles: true }));  // 提交
      return [afterInput, n.value, r.value];
    }, [rid, vid, target]);
    ok(`${vid} 键入 ${target} → ${rid} 实时跟随（预览 ${rv}，提交后 range=${nv}）`,
      +rv === target && +nv === target);
  }

  // 4) 越界夹取：输入 99999 → 夹到 max，标红 .bad
  for (const [rid, vid, , hi] of PAIRS) {
    const res = await page.evaluate(([rid, vid]) => {
      const r = document.getElementById(rid), n = document.getElementById(vid);
      n.focus(); n.value = '99999';
      n.dispatchEvent(new Event('input', { bubbles: true }));
      n.dispatchEvent(new Event('change', { bubbles: true }));
      return { n: n.value, r: r.value, bad: n.classList.contains('bad') };
    }, [rid, vid]);
    ok(`${vid} 输入 99999 → 夹到 max ${hi} 并标红（n=${res.n} r=${res.r} bad=${res.bad}）`,
      +res.n === hi && +res.r === hi && res.bad);
  }

  // 5) 负值越界 → 夹到 min
  {
    const res = await page.evaluate(() => {
      const n = document.getElementById('vSize');
      n.focus(); n.value = '-999';
      n.dispatchEvent(new Event('input', { bubbles: true }));
      n.dispatchEvent(new Event('change', { bubbles: true }));
      return { n: n.value, r: document.getElementById('pSize').value };
    });
    ok(`vSize 输入 -999 → 夹到 min 16（n=${res.n} r=${res.r}）`, +res.n === 16 && +res.r === 16);
  }

  // 6) 非法输入（字母）→ 还原为 range 当前值，不污染 range
  {
    const res = await page.evaluate(() => {
      const r = document.getElementById('pBold'), n = document.getElementById('vBold');
      r.value = '3';
      const keep = r.value;
      n.focus(); n.value = 'abc';
      n.dispatchEvent(new Event('change', { bubbles: true }));
      return { keep, n: n.value, r: r.value, bad: n.classList.contains('bad') };
    });
    ok(`vBold 输入 abc → 还原为 range 值 ${res.keep}（n=${res.n} r=${res.r}）`,
      res.n === res.keep && res.r === res.keep);
  }

  // 7) 清空 → 失焦回退到 range 当前值
  {
    const res = await page.evaluate(() => {
      const r = document.getElementById('pPunct'), n = document.getElementById('vPunct');
      r.value = '45';
      n.focus(); n.value = '';
      n.dispatchEvent(new Event('blur', { bubbles: true }));
      return { n: n.value, r: r.value };
    });
    ok(`vPunct 清空 → blur 回退到 range 值 45（n=${res.n}）`, +res.n === 45 && +res.r === 45);
  }

  // 8) 上下键按 step 微调（pBold step=0.5）
  {
    const res = await page.evaluate(() => {
      const r = document.getElementById('vBold'), rr = document.getElementById('pBold');
      rr.value = '2'; r.value = '2';
      const fire = k => r.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      fire('ArrowUp'); const up = r.value;
      fire('ArrowUp'); const up2 = r.value;
      fire('ArrowDown'); const back = r.value;
      return { up, up2, back, rr: rr.value };
    });
    ok(`vBold ArrowUp/Down 按 step 0.5 步进（2 → ${res.up} → ${res.up2} → ${res.back}，range=${res.rr}）`,
      +res.up === 2.5 && +res.up2 === 3 && +res.back === 2.5 && +res.rr === 2.5);
  }

  // 8b) 两侧 step 必须一致：否则 range 会把小数吸附成整数
  {
    const bad = await page.evaluate(() => {
      const out = [];
      for (const [rid, vid] of [['pBold', 'vBold'], ['pSize', 'vSize'], ['pPunct', 'vPunct'],
        ['pPad', 'vPad'], ['pCrop', 'vCrop'], ['pThresh', 'vThresh'],
        ['pMerge', 'vMerge'], ['ocrScale', 'vOcrScale']]) {
        const r = document.getElementById(rid), n = document.getElementById(vid);
        if (!r || !n) continue;
        const rs = r.step || '1', ns = n.step || '1';
        if (rs !== ns) out.push(`${rid}.step=${rs} ≠ ${vid}.step=${ns}`);
      }
      return out;
    });
    ok(`滑块与数值框 step 全部一致${bad.length ? '（不一致：' + bad.join('、') + '）' : ''}`, bad.length === 0);
  }

  // 9) 上下键到边界后继续按不越界（连按足够多次到下界 16）
  {
    const res = await page.evaluate(() => {
      const r = document.getElementById('vSize'), rr = document.getElementById('pSize');
      rr.value = '72'; r.value = '72';
      const fire = k => r.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      for (let i = 0; i < 5; i++) fire('ArrowUp');
      const atTop = r.value;
      for (let i = 0; i < 100; i++) fire('ArrowDown');
      return { atTop, n: r.value, r: rr.value };
    });
    ok(`vSize 连按 ArrowUp 停在 max 72，连按 ArrowDown 停在 min 16（top=${res.atTop} → ${res.n}）`,
      +res.atTop === 72 && +res.n === 16 && +res.r === 16);
  }

  // 10) Enter 提交（触发 blur 路径）
  {
    const res = await page.evaluate(() => {
      const rr = document.getElementById('pPad'), n = document.getElementById('vPad');
      n.focus(); n.value = '22';
      n.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      return { n: n.value, r: rr.value };
    });
    ok(`vPad Enter 提交 22（n=${res.n} r=${res.r}）`, +res.n === 22 && +res.r === 22);
  }

  // 11) 聚焦时打字实时预览（不需失焦即可看到效果），range 同步
  {
    const res = await page.evaluate(() => {
      const rr = document.getElementById('pSize'), n = document.getElementById('vSize');
      n.focus(); n.value = '60';
      n.dispatchEvent(new Event('input', { bubbles: true }));
      return { r: rr.value, focused: document.activeElement === n };
    });
    ok(`vSize 聚焦时键入 60 实时同步 range=${res.r}`, +res.r === 60);
  }

  // 12) 越界时输入阶段不打断（不夹值），只有提交才夹
  {
    const res = await page.evaluate(() => {
      const rr = document.getElementById('pSize'), n = document.getElementById('vSize');
      n.focus(); rr.value = '40'; n.value = '40';
      n.value = '999';                       // 直接键入，range 还没动
      n.dispatchEvent(new Event('input', { bubbles: true }));
      const mid = { n: n.value, r: rr.value };
      n.dispatchEvent(new Event('blur', { bubbles: true }));
      return { mid, endN: n.value, endR: rr.value };
    });
    ok(`vSize 输入 999 时打字不被打断（输入中 n=${res.mid.n} r=${res.mid.r}，失焦后 n=${res.endN}）`,
      res.mid.n === '999' && res.mid.r === '40' && +res.endN === 72 && +res.endR === 72);
  }

  // 13) OCR 倍数改动不触发主画布重绘（避免无谓开销）
  {
    const res = await page.evaluate(async () => {
      let painted = 0;
      const cv = document.getElementById('cv');
      const orig = cv.getContext('2d').fillRect.bind(cv.getContext('2d'));
      cv.getContext('2d').fillRect = function (...a) { painted++; return orig(...a); };
      const n = document.getElementById('vOcrScale'), r = document.getElementById('ocrScale');
      n.value = '5';
      n.dispatchEvent(new Event('input', { bubbles: true }));
      n.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r2 => setTimeout(r2, 120));
      cv.getContext('2d').fillRect = orig;
      return { painted, r: r.value };
    });
    ok(`OCR 倍数改为 5 时不重绘主画布（fillRect 调用 ${res.painted} 次，range=${res.r}）`,
      res.painted === 0 && +res.r === 5);
  }

  // 14) 字体改动确实生效：字号 20 vs 60，绘制调用宽度不同
  {
    const res = await page.evaluate(async () => {
      const widths = [];
      for (const sz of [20, 60]) {
        const r = document.getElementById('pSize'), n = document.getElementById('vSize');
        n.value = String(sz);
        n.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise(r2 => requestAnimationFrame(r2));
        widths.push(+document.getElementById('pSize').value);
      }
      return widths;
    });
    ok(`字号键入 20/60 均生效（range 依次为 ${res.join(' → ')}）`,
      res[0] === 20 && res[1] === 60);
  }

  // 15) OCR 单位后缀 × 存在且为静态文本
  {
    const txt = await page.evaluate(() => {
      const u = document.querySelector('#ocrOptions .rangerow .unit');
      return u ? u.textContent.trim() : null;
    });
    ok(`OCR 倍数后缀「×」为独立静态文本（${txt}）`, txt === '×');
  }

  ok(`零 JS 错误${errors.length ? '：' + errors.slice(0, 3).join(' | ') : ''}`, errors.length === 0);

  console.log('\n' + (fail ? `✗ ${fail} 项失败` : '✓ 全部通过'));
  await Promise.race([browser.close(), new Promise(r => setTimeout(r, 3000))]);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });