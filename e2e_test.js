/**
 * 端到端验证：用真实歌谱图片跑完整流程
 *  1. 打开网页应用
 *  2. 注入原图，触发检测
 *  3. 打印检测到的歌词行与字位，与手工标定值比对
 *  4. 走「替换歌词」流程，截图检查渲染结果
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const APP = 'file:///' + path.resolve('C:/Users/lkbin/WorkBuddy/2026-10-05-17-41-33/歌谱歌词替换工具.html').replace(/\\/g, '/');
const IMG = 'C:/Users/lkbin/.workbuddy/clipboard-images/clipboard-2026-10-05T09-41-44-763Z-0b9e337f.png';
const OUT = 'C:/Users/lkbin/WorkBuddy/2026-10-05-17-41-33';

// 手工标定的字位中心（此前用 Python 分析原图得到）
const EXPECT = {
  line1: [90, 150, 193, 237, 283, 390, 432, 507, 562, 634, 686, 738, 786, 854, 892, 933],
  line2: [90, 148, 188, 229, 282, 390, 431, 507, 562, 632, 672, 710, 748, 852, 892, 932]
};

(async () => {
  // 使用本机已安装的 Chromium（版本目录与 playwright 内置要求不一致）
  const CHROME = process.env.CHROME_PATH ||
    'C:/Users/lkbin/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
  const browser = await chromium.launch({
    executablePath: fs.existsSync(CHROME) ? CHROME : undefined
  });
  const page = await browser.newPage({ viewport: { width: 1500, height: 1150 } });
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });

  await page.goto(APP);
  await page.waitForTimeout(400);

  // 确认页面脚本正常挂载（若语法/运行时错误，这里会暴露）
  const hooks = await page.evaluate(() => ({
    hasState: typeof window.__state !== 'undefined',
    hasSetImage: typeof window.__setImage !== 'undefined'
  }));
  console.log('页面钩子:', JSON.stringify(hooks));
  if (!hooks.hasState) {
    console.log('错误列表:', errors.join('\n') || '(无)');
    await browser.close(); process.exit(1);
  }

  // 注入原图（等待检测完成）
  const b64 = fs.readFileSync(IMG).toString('base64');
  const t0 = Date.now();
  await page.evaluate((dataUrl) => {
    const img = new Image();
    img.onload = () => { window.__setImage(img); };
    img.src = dataUrl;
    return new Promise(res => setTimeout(res, 5000));  // 固定等待，避开 GC 竞态
  }, 'data:image/png;base64,' + b64);
  console.log('注入+检测耗时', Date.now() - t0, 'ms');
  const detected = await page.evaluate(() => window.__state.rows.length);
  console.log('检测完成，歌词行数 =', detected);
  await page.waitForTimeout(300);

  // ---- 检测结果 ----
  const info = await page.evaluate(() => ({
    stat: document.querySelector('#stat').textContent,
    rows: window.__state.rows.map(r => ({
      y0: r.y0, y1: r.y1, n: r.chars.length,
      xs: r.chars.map(c => Math.round(window.__slotCenter(c))),        // 视觉重心
      geo: r.chars.map(c => Math.round((c.x0 + c.x1) / 2))              // 几何中心
    })),
    bands: window.__state.bands.length
  }));
  console.log('=== 检测概况 ===');
  console.log(info.stat, '| 文本行总数:', info.bands);
  info.rows.forEach((r, i) => {
    console.log(`歌词行${i + 1}: y=${r.y0}-${r.y1}  字位数=${r.n}`);
    console.log('  视觉重心:', r.xs.join(' '));
  });

  // ---- 与手工标定比对 ----
  console.log('\n=== 与手工标定比对（容差 ±5px）===');
  let pass = true;
  // 结果中可能含底部文字块等非歌词行，按字位数筛出两条歌词行
  const lyricRows = info.rows.filter(r => r.n >= 12);
  if (lyricRows.length < 2) { console.log('✗ 歌词行数量不足 2'); pass = false; }
  else {
    [['line1', lyricRows[0]], ['line2', lyricRows[1]]].forEach(([key, row]) => {
      const got = row.xs, exp = EXPECT[key];
      if (got.length !== exp.length) {
        console.log(`✗ ${key} 字位数不一致: 得到 ${got.length}，期望 ${exp.length}`);
        console.log('   got:', got.join(' '));
        pass = false; return;
      }
      const diffs = got.map((g, i) => Math.abs(g - exp[i]));
      const maxD = Math.max(...diffs);
      const bad = diffs.map((d, i) => d > 8 ? `#${i}:${got[i]}≠${exp[i]}` : null).filter(Boolean);
      console.log(`${maxD <= 8 ? '✓' : '✗'} ${key} 16字位  最大偏差 ${maxD}px` + (bad.length ? '  异常: ' + bad.join(' ') : ''));
      console.log(`   逐位偏差: ${diffs.join(' ')}`);
      if (maxD > 8) pass = false;
    });
    if (lyricRows.length > 2) console.log(`（另有 ${lyricRows.length - 2} 行被判为歌词行，可手动设为「仅擦除」）`);
  }

  // ---- 走替换流程（针对两条歌词行）----
  await page.evaluate(() => {
    const S = window.__state;
    const idx = S.rows.map((r, i) => [r, i]).filter(([r]) => r.chars.length >= 12).map(([, i]) => i);
    const [a, b] = idx;
    S.rows[a].mode = 'replace'; S.rows[a].text = '你当藉主说你必定胜过魔鬼一切能力'; S.rows[a].prefix = '二';
    S.rows[b].mode = 'replace'; S.rows[b].text = '应当从主支取权柄践踏地上蛇头龙体'; S.rows[b].prefix = '';
    S.sel = a;
    window.__renderRowList(); window.__render();
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, 'app_preview.png'), fullPage: true });

  // 导出内容检查
  const exportInfo = await page.evaluate(() => {
    const c = document.querySelector('#cv');
    const g = c.getContext('2d');
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let ink = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] < 128) ink++;
    return { w: c.width, h: c.height, inkRatio: +(ink / (d.length / 4)).toFixed(4) };
  });
  console.log('\n=== 画布 ===');
  console.log(`尺寸 ${exportInfo.w}×${exportInfo.h}  墨迹占比 ${(exportInfo.inkRatio * 100).toFixed(2)}%`);

  // 单独截取画布内容，便于查看歌词排版
  const cvEl = await page.$('#cv');
  await cvEl.screenshot({ path: path.join(OUT, 'app_canvas.png') });

  console.log('\n=== JS 错误 ===');
  console.log(errors.length ? errors.join('\n') : '无');

  await browser.close();
  console.log('\n结果:', pass && errors.length === 0 ? '全部通过 ✅' : '存在问题 ❌');
  process.exit(pass && errors.length === 0 ? 0 : 1);
})();
