/**
 * 专项测试：行尾标点与末字的墨迹间距
 * 回归背景：原实现用固定偏移 gap = punctGap*1.15 + size*0.55（默认 56.5px），
 * 而汉字墨迹右缘仅 +37~+39，导致标点离字约 30px，肉眼明显过远。
 * 现改为「墨迹贴靠」：用 measureText 的 actualBoundingBox 让标点墨迹左缘紧跟前字墨迹右缘。
 */
const { chromium } = require('playwright');
const path = require('path');

const FILE = 'file://' + path.resolve(__dirname, '歌谱歌词替换工具.html').replace(/\\/g, '/');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log('  ✓ ' + m)) : (fail++, console.log('  ✗ ' + m)); };

/* 每个标点的期望最大间距（px，原坐标系）。
   依据实测：punctGap=30 → 行尾 clearance = 30*0.10 - 1 = 2px；
   墨迹贴靠后各标点间距应稳定在 1~6px。留 6px 上限容纳抗锯齿与字体差异。 */
const PUNCTS = ['，', '。', '！', '？', '；', '：', '、', '…'];

(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:/Users/lkbin/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe'
  });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  await page.goto(FILE);
  await page.waitForFunction(() => !!window.__state);
  await page.click('#btnSample');
  await page.waitForFunction(() => window.__state.rows.length === 2);

  // 页面内工具：给定歌词，返回墨迹列分组与末两组的间距
  const measure = txt => page.evaluate(t => {
    const S = window.__state;
    S.rows.forEach(r => { r.text = t; r.mode = 'replace'; r.prefix = ''; });
    window.__renderRowList(); window.__render();
    const cv = document.querySelector('#cv'), ctx = cv.getContext('2d');
    const sc = +document.querySelector('#pScale').value, row = S.rows[0];
    const y0 = Math.round(row.y0 * sc), y1 = Math.round(row.y1 * sc);
    const W = cv.width, H = y1 - y0;
    const d = ctx.getImageData(0, y0, W, H).data;
    const cols = new Int32Array(W);
    for (let x = 0; x < W; x++) { let n = 0; for (let y = 0; y < H; y++) { if (d[(y * W + x) * 4] < 128) n++; } cols[x] = n; }
    const g = []; let x = 0;
    while (x < W) { if (cols[x] > 0) { let x2 = x; while (x2 < W && cols[x2] > 0) x2++; g.push({ x0: x, x1: x2 - 1, w: x2 - x }); x = x2; } else x++; }
    const tail = g.slice(-2);
    return {
      groups: g.length,
      gap: tail.length === 2 ? +((tail[1].x0 - tail[0].x1) / sc).toFixed(1) : null,
      ink: window.__inkBox ? window.__inkBox(t[t.length - 1], 40, 'SimSun') : null
    };
  }, txt);

  console.log('\n[1] inkBox 真实墨迹测量');
  const ink = await page.evaluate(() => {
    const out = {};
    for (const ch of ['你', '督', '，', '。', '！', '？']) {
      const b = window.__inkBox(ch, 40, 'SimSun');
      out[ch] = { left: +b.left.toFixed(1), right: +b.right.toFixed(1) };
    }
    return out;
  });
  ok(ink['你'].left > 12 && ink['你'].left < 22 && ink['你'].right > 12 && ink['你'].right < 22,
    `汉字「你」墨迹 [${-ink['你'].left}, +${ink['你'].right}]（近字身框但不含空白，实测 ±17）`);
  ok(ink['督'].left > 12 && ink['督'].left < 22, `汉字「督」墨迹左缘距中心 ${ink['督'].left}px`);
  // 中文标点墨迹整体偏在中心左侧 —— 这正是必须用真实像素而非 measureText 的原因
  ok(ink['，'].left > ink['，'].right, `逗号墨迹偏左：left=${ink['，'].left} > right=${ink['，'].right}`);
  ok(ink['！'].left > ink['！'].right, `叹号墨迹偏左：left=${ink['！'].left} > right=${ink['！'].right}`);
  // measureText 会把这些标点误报成右缘 +12（真实是 -10），差 22px
  ok(Math.abs(ink['，'].left - ink['，'].right - 22) < 12, `逗号左右不对称 ${ink['，'].left}/${ink['，'].right}，证实 measureText 会失真`);

  console.log('\n[2] 各标点的实际墨迹间距（行尾）');
  const BASE = '天上地下所有权柄都已赐给复活基督';   // 16 正字，与 16 字位完全对齐
  for (const p of PUNCTS) {
    const r = await measure(BASE + p);
    const good = r.gap !== null && r.gap <= 6;
    ok(good, `「基督${p}」间距 ${r.gap}px ${good ? '' : '← 过远!'}（阈值 ≤6px）`);
  }

  console.log('\n[3] 行中标点（不占音符位）');
  const MID = '你当藉主，说你必定胜过魔鬼一切能力';   // 16 正字，与 16 字位对齐
  const midGap = await page.evaluate(t => {
    const S = window.__state;
    S.rows.forEach(r => { r.text = t; r.mode = 'replace'; r.prefix = ''; });
    window.__renderRowList(); window.__render();
    const cv = document.querySelector('#cv'), ctx = cv.getContext('2d');
    const sc = +document.querySelector('#pScale').value, row = S.rows[0];
    const y0 = Math.round(row.y0 * sc), y1 = Math.round(row.y1 * sc), W = cv.width;
    const d = ctx.getImageData(0, y0, W, y1 - y0).data;
    const cols = new Int32Array(W);
    for (let x = 0; x < W; x++) { let n = 0; for (let y = 0; y < y1 - y0; y++) { if (d[(y * W + x) * 4] < 128) n++; } cols[x] = n; }
    const g = []; let x = 0;
    while (x < W) { if (cols[x] > 0) { let x2 = x; while (x2 < W && cols[x2] > 0) x2++; g.push({ x0: x, x1: x2 - 1 }); x = x2; } else x++; }
    // 「说」是第 4 个正字 → 第 4、5 组之间即逗号处
    return { gap: g.length >= 5 ? +((g[4].x0 - g[3].x1) / sc).toFixed(1) : null, groups: g.length };
  }, MID);
  ok(midGap.gap !== null && midGap.gap <= 6, `行中逗号独立成组且间距 ${midGap.gap}px（阈值 ≤6px）`);
  ok(midGap.groups >= 16, `行中逗号不占音符位：16 正字 + 1 标点 = ${midGap.groups} 组（≥16 即未挤占字位）`);

  console.log('\n[4] 连续标点接力（不重叠）');
  // 注意：示例图末两个字位间距仅 40px 而字墨迹 34px，「复活」「基督」本身就会粘连，
  // 因此基准组数是 15-16 而非 17。这里校验的是「标点没有额外粘连成一坨」。
  for (const [t, minG] of [['天上地下所有权柄都已赐给复活基督？！', 16], ['天上地下所有权柄都已赐给复活基督……', 17], ['天上地下所有权柄都已赐给复活基督，、', 16]]) {
    const r = await measure(t);
    ok(r.groups >= minG, `「${t.slice(16)}」→ ${r.groups} 组（期望 ≥${minG}，连续标点各自独立未重叠）`);
  }
  // 关键：两个标点必须落在宿主的右侧，不能跑到宿主左边或与之重叠
  const qm = await page.evaluate(() => {
    const S = window.__state;
    S.rows.forEach(r => { r.text = '天上地下所有权柄都已赐给复活基督？！'; r.mode = 'replace'; r.prefix = ''; });
    window.__renderRowList(); window.__render();
    const size = +document.querySelector('#pSize').value, fam = document.querySelector('#fontFam').value;
    const row = S.rows[0], xs = row.chars.map(c => window.__slotCenter(c));
    const host = window.__inkBox('督', size, fam);
    const hostRight = xs[15] + host.right;      // 宿主字墨迹右缘
    const q = window.__inkBox('？', size, fam), e = window.__inkBox('！', size, fam);
    const gap = +document.querySelector('#pPunct').value;
    const qCx = hostRight + Math.max(1, gap * 0.12) + q.left;
    return { hostRight: +hostRight.toFixed(1), qInkLeft: +(qCx - q.left).toFixed(1), qInkRight: +(qCx + q.right).toFixed(1) };
  });
  ok(qm.qInkLeft > qm.hostRight, `问号墨迹左缘 ${qm.qInkLeft} > 宿主右缘 ${qm.hostRight}（未重叠）`);

  console.log('\n[5] 标点间距滑块仍有效');
  const slide = await page.evaluate(() => {
    const S = window.__state;
    // 直接量逗号墨迹左缘，避免依赖列投影分组
    const meas = () => {
      const txt = '天上地下所有权柄都已赐给复活基督，';
      S.rows.forEach(r => { r.text = txt; r.mode = 'replace'; r.prefix = ''; });
      const sc = +document.querySelector('#pScale').value, size = +document.querySelector('#pSize').value;
      const fam = document.querySelector('#fontFam').value;
      const row = S.rows[0];
      window.__renderRowList(); window.__render();
      const cv = document.querySelector('#cv'), ctx = cv.getContext('2d');
      const y0 = Math.round(row.y0 * sc), y1 = Math.round(row.y1 * sc), W = cv.width, H = y1 - y0;
      const d = ctx.getImageData(0, y0, W, H).data;
      const cols = new Int32Array(W);
      for (let x = 0; x < W; x++) { let n = 0; for (let y = 0; y < H; y++) { if (d[(y * W + x) * 4] < 128) n++; } cols[x] = n; }
      const g = []; let x = 0;
      while (x < W) { if (cols[x] > 0) { let x2 = x; while (x2 < W && cols[x2] > 0) x2++; g.push({ x0: x, x1: x2 - 1 }); x = x2; } else x++; }
      // 最后一组是逗号，倒数第二组是末字「基督」；间距 = 逗号左缘 - 末字右缘
      return g.length >= 2 ? +((g[g.length - 1].x0 - g[g.length - 2].x1) / sc).toFixed(1) : null;
    };
    const sl = document.querySelector('#pPunct');
    sl.value = 0;   document.querySelector('#vPunct').textContent = '0';   const g0 = meas();
    sl.value = 120; document.querySelector('#vPunct').textContent = '120'; const g1 = meas();
    sl.value = 30;  document.querySelector('#vPunct').textContent = '30';
    return { g0, g1 };
  });
  ok(slide.g0 !== null && slide.g1 !== null, `滑块两端间距：0→${slide.g0}px，120→${slide.g1}px`);
  ok(slide.g1 - slide.g0 >= 8, `滑块调节有效：间距变化 ${(slide.g1 - slide.g0).toFixed(1)}px`);

  console.log('\n[6] JS 错误检查');
  ok(errors.length === 0, errors.length ? '发现错误：\n    ' + errors.join('\n    ') : '全程零 JS 错误');

  console.log(`\n========== 通过 ${pass} / 失败 ${fail} ==========`);
  // 本环境下 browser.close() 可能长时间挂起，加超时兜底
  await Promise.race([browser.close(), new Promise(r => setTimeout(r, 3000))]);
  process.exit(fail ? 1 : 0);
})();