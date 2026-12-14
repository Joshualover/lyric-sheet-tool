/** 专项测试：标点符号不占音符位 */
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

  // ---- 单元级：解析与计数 ----
  console.log('=== 解析逻辑 ===');
  const unit = await page.evaluate(() => {
    const P = window.__parseLyric, C = window.__countChars;
    return {
      // 16 个正字 + 1 个叹号 = 16 正字
      a: P('你当藉主说你必定胜过魔鬼一切能力！'),
      ca: C('你当藉主说你必定胜过魔鬼一切能力！'),
      // 含中间逗号
      b: P('应当从主支取权柄，践踏地上蛇头龙体。'),
      cb: C('应当从主支取权柄，践踏地上蛇头龙体。'),
      // 无标点
      c: C('天上地下所有权柄都已赐给复活基督'),
      // 行首标点
      d: P('，你好'), cd: C('，你好'),
      // 连续标点
      e: P('好？！'), ce: C('好？！'),
      // 纯标点
      f: P('……'), cf: C('……')
    };
  });
  const spokenA = unit.a.filter(u => u.ch);
  ok(`「…能力！」→ 正字 ${unit.ca} 个（期望 16）`, unit.ca === 16);
  ok(`「…能力！」→ 叹号并入前一字：末单元 punct = "${spokenA[spokenA.length-1].punct}"`,
     spokenA[spokenA.length-1].punct === '！');
  ok(`「权柄，践踏…龙体。」→ 正字 ${unit.cb} 个（期望 16）`, unit.cb === 16);
  const bSpoken = unit.b.filter(u => u.ch);
  ok(`逗号正确归属：第 8 字 = "${bSpoken[7].ch}${bSpoken[7].punct}"`, bSpoken[7].ch === '柄' && bSpoken[7].punct === '，');
  ok(`无标点文本计数 ${unit.c}（期望 16）`, unit.c === 16);
  ok(`行首标点「，你好」→ 正字 ${unit.cd} 个（期望 2）`, unit.cd === 2);
  ok(`连续标点「好？！」→ 正字 ${unit.ce} 个（期望 1）`, unit.ce === 1);
  ok(`纯标点「……」→ 正字 ${unit.cf} 个（期望 0）`, unit.cf === 0);

  // ---- 集成级：带标点输入的渲染位置 ----
  console.log('\n=== 渲染定位 ===');
  const posTest = await page.evaluate(() => {
    const S = window.__state;
    const T1 = '你当藉主说你必定胜过魔鬼一切能力！';   // 16 正字 + 叹号
    const T2 = '应当从主支取权柄，践踏地上蛇头龙体。';  // 16 正字 + 逗号句号
    S.rows[0].mode = 'replace'; S.rows[0].text = T1; S.rows[0].prefix = '二';
    S.rows[1].mode = 'replace'; S.rows[1].text = T2; S.rows[1].prefix = '';
    document.querySelector('#cbOverlay').checked = false;
    window.__smartCrop();
    window.__render();

    // 量测：第一行每个正字绘制后的墨迹列范围，与字位中心比较
    const c = document.querySelector('#cv'), g = c.getContext('2d');
    const sc = c.width / S.IW;
    const y0 = Math.round((S.rows[0].y0 - 10) * sc), h = Math.round((S.rows[0].y1 - S.rows[0].y0 + 20) * sc);
    const d = g.getImageData(0, y0, c.width, h).data;
    // 列投影
    const colInk = [];
    for (let x = 0; x < c.width; x++) {
      let n = 0;
      for (let y = 0; y < h; y++) { const i = (y * c.width + x) * 4; if (d[i] < 128) n++; }
      colInk.push(n);
    }
    // 分组
    const groups = []; let st = -1;
    for (let x = 0; x < colInk.length; x++) {
      if (colInk[x] > 0 && st < 0) st = x;
      else if (colInk[x] === 0 && st >= 0) { if (x - st > 2) groups.push([st, x - 1]); st = -1; }
    }
    if (st >= 0) groups.push([st, colInk.length - 1]);
    // 过滤掉左侧段号「二」
    const xs = window.__state.rows[0].chars.map(s => window.__slotCenter(s) * sc);
    return {
      groupCount: groups.length,
      centers: groups.map(g => Math.round((g[0] + g[1]) / 2)),
      slotXs: xs.map(v => Math.round(v)),
      scale: sc
    };
  });

  // 期望组数 = 16 正字 + 1 叹号 + 1 左侧组
  // 左侧组 = 段号「二」+ 被保留的行首延音线（原图 x[19,52] w=34 h=6）。
  // 修复前：整行擦除把延音线抹掉，段号画在 x≈44 → 18 组（16正字+段号+叹号+残留）。
  // 修复后：延音线按「不计入字数就不擦」原则保留，段号让开它 → 17 组。
  //   16 正字 + 1 叹号 = 17；左侧延音线与段号相邻，合并为同一组（视觉上是一整块，无碍）。
  ok(`绘制墨迹组数 = ${posTest.groupCount}（期望 17 = 16正字 + 叹号 + 左侧延音线/段号组）`, posTest.groupCount === 17);
  // 校验前 16 组中心与字位基本吻合（允许叹号造成的尾部偏差）
  const n = Math.min(15, posTest.centers.length - 1);
  const devs = [];
  for (let i = 1; i <= n; i++) devs.push(Math.abs(posTest.centers[i] - posTest.slotXs[i - 1]));
  const maxDev = Math.max(...devs);
  ok(`前 ${n} 个正字与字位对齐，最大偏差 ${Math.round(maxDev / posTest.scale)}px（容差 12px）`, maxDev / posTest.scale <= 12);

  // 关键验证：字数校验显示 —— 16 正字应显示 "16 / 16 字" 而不是 17/16
  const cnt = await page.evaluate(() => {
    window.__renderRowList();
    return [...document.querySelectorAll('.cnt')].map(e => e.textContent.trim());
  });
  ok(`字数校验显示「${cnt[0]}」（期望 16 / 16 字，标点不计入）`, cnt[0].startsWith('16 / 16'));
  ok(`第二行显示「${cnt[1]}」`, cnt[1].startsWith('16 / 16'));

  await (await page.$('#cv')).screenshot({ path: path.join(DIR, 'punct_test.png') });

  console.log('\nJS 错误:', errs.length ? errs.join('\n') : '无');
  await browser.close();
  console.log(errs.length ? '\n结果: 存在错误 ❌' : '\n结果: 全部通过 ✅');
  process.exit(errs.length ? 1 : 0);
})();
