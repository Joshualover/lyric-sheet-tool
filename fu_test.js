/**
 * 副歌标记「副」误擦除专项测试
 * 场景：歌词行左侧有一个 18px 的「副」小字标记（副歌标记），正文是 34px 的 16 个大字。
 * 现象：「副」块 w=16/h=17 低于 minW=20/minH=24 → isChar=false → 不计入字数（显示 16 字位）
 *       但整行 fillRect 铺满擦除 → 「副」被连带抹掉。
 * 期望：擦除范围与字数统计口径一致 —— 「副」墨迹保持不变，16 个字位正常被擦除并写入新歌词。
 */
const { chromium } = require('playwright');
const path = require('path');
const FILE = 'file://' + path.resolve('歌谱歌词替换工具.html').replace(/\\/g, '/');

let pass = 0, fail = 0;
const ok  = (c, m) => { c ? (pass++, console.log('  ok  ' + m)) : (fail++, console.log('  FAIL ' + m)); };
const eq  = (a, b, m) => ok(a === b, `${m}  (期望 ${b}，实际 ${a})`);

// 在页面内统计某矩形区域的墨迹像素数
const inkIn = (page, sel, x0, x1, y0, y1) => page.evaluate(([sel, x0, x1, y0, y1]) => {
  const S = window.__state;
  const H = S.IH;
  const cv = document.createElement('canvas');
  cv.width = S.IW; cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(S.img, 0, 0);
  const d = g.getImageData(x0, y0, x1 - x0 + 1, y1 - y0 + 1).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] < 128) n++;
  return n;
}, [sel, x0, x1, y0, y1]);

(async () => {
  const b = await chromium.launch({ executablePath: 'C:/Users/lkbin/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe' });
  const p = await b.newPage({ viewport: { width: 1500, height: 950 } });
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await p.goto(FILE);
  await p.waitForFunction(() => !!window.__state);

  // ---- 造图：左侧 18px「副」+ 16 个 34px 大字，行中/行尾各加一个标点 ----
  const dataUrl = await p.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 996; c.height = 300;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 996, 300);
    g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '32px "SimHei"';
    const x1 = [90,150,193,237,283,320,360,400,432,470,520,570,620,670,720,790,840,890];
    [5,3,3,3,4,3,2,1,2,3,5,6,7,1,2,7,6,5].forEach((n,k)=>g.fillText(n, x1[k], 45));
    // 歌词行 y=112：左侧「副」18px 小字（副歌标记），正文 34px，16 字
    g.font = '18px "SimHei"'; g.textAlign = 'left';
    g.fillText('副', 20, 108);
    g.font = '34px "SimHei"'; g.textAlign = 'center';
    const chars = '天上地下所有权柄都已赐给复活基督'.split('');
    const xs = [90,150,193,237,283,320,360,400,432,470,520,570,620,670,720,790,840,890];
    chars.forEach((ch,k)=>g.fillText(ch, xs[k], 112));
    return c.toDataURL('image/png');
  });
  await p.evaluate(u => window.__setImage(u), dataUrl);
  await p.waitForTimeout(700);

  console.log('\n=== 1. 检测：字数口径 ===');
  const det = await p.evaluate(() => {
    const S = window.__state, r = S.rows[0];
    if (!r) return { none: true };
    const band = S.bands[r.bidx];
    const fu = band.slots.find(s => !s.isChar);
    return {
      字位数: r.chars.length,
      阈值: { minW: S.opt.minW, minH: S.opt.minH },
      副块: fu ? { x0: fu.x0, x1: fu.x1, y0: fu.y0, y1: fu.y1, w: fu.w, h: fu.h, isChar: fu.isChar } : null,
      非字位块数: band.slots.filter(s => !s.isChar).length,
    };
  });
  ok(!det.none, '检测到歌词行');
  eq(det.字位数, 16, '字位数 = 16（「副」不计入）');
  ok(det.副块 && det.副块.isChar === false, '「副」块被判定为非字位');
  ok(det.副块 && det.副块.w < det.阈值.minW && det.副块.h < det.阈值.minH, '「副」低于 minW/minH 阈值（复现前提）');

  console.log('\n=== 2. erasePlan：擦除范围判定 ===');
  // 注意：产品默认行为已于「默认擦除行首标记」需求中改为**擦**（见 head_default_test.js）。
  // 本测试要验证的「副」保留路径，需显式 headMode='off'（副歌标记唯一合理的保留理由）。
  const plan = await p.evaluate(() => {
    const r = window.__state.rows[0];
    r.headMode = 'off';                       // 强制保留行首标记
    const pl = window.__erasePlan(r);
    return {
      擦除块数: pl.slots ? pl.slots.length : null,
      保留块: (pl.keep || []).map(k => ({ x0: k.x0, x1: k.x1, w: k.w, h: k.h })),
      保留块覆盖副: (pl.keep || []).some(k => k.x0 <= 25 && k.x1 >= 33),
    };
  });
  ok(plan.擦除块数 === 16, `擦除块数 = 16（实际 ${plan.擦除块数}）`);
  eq(plan.保留块.length, 1, '保留块数 = 1');
  ok(plan.保留块覆盖副, '「副」落入 keep（保留）列表');
  ok(!plan.保留块.some(k => k.w >= 20 && k.h >= 24), '保留块里没有字位（字位全部要擦）');

  // 新默认（headMode='auto' + 全局 on）下，行首标记应被擦除
  const planNew = await p.evaluate(() => {
    const r = window.__state.rows[0];
    r.headMode = 'auto';
    const pl = window.__erasePlan(r);
    return {
      擦除块数: pl.slots ? pl.slots.length : null,
      headErased: (pl.headErased || []).length,
      保留块数: (pl.keep || []).length,
    };
  });
  ok(planNew.headErased >= 1, `新默认下行首标记被擦除（headErased=${planNew.headErased}）`);
  ok(planNew.保留块数 === 0, `新默认下无保留块（实际 ${planNew.保留块数}）`);

  console.log('\n=== 3. 实际渲染：墨迹守恒验证 ===');
  const fu0 = await inkIn(p, 0, det.副块.x0, det.副块.x1, det.副块.y0, det.副块.y1);
  ok(fu0 > 50, `替换前「副」有墨迹（${fu0} px）`);

  // 设置替换歌词
  await p.evaluate(() => {
    const S = window.__state;
    S.rows[0].mode = 'replace';
    S.rows[0].headMode = 'off';                // 保留「副」——副歌标记是唯一合理的保留理由
    S.rows[0].text = '新的歌词内容十六个字正好写满对齐';
    window.__renderRowList();
    window.__render();
  });
  await p.waitForTimeout(400);

  // 强制 scale=1 渲染，然后在页面内按原图 1:1 坐标系量墨迹
  const shot = await p.evaluate(([fx0, fx1, fy0, fy1]) => {
    const S = window.__state;
    const sc = document.querySelector('#pScale');
    const old = sc.value;
    sc.value = '1';
    window.__render();
    const cv = document.querySelector('canvas');
    const g = cv.getContext('2d', { willReadFrequently: true });
    const inkOf = (x0, x1, y0, y1) => {
      const d = g.getImageData(x0, y0, x1 - x0 + 1, y1 - y0 + 1).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 128) n++;
      return n;
    };
    const r = S.rows[0];
    const fuInk  = inkOf(fx0, fx1, fy0, fy1);                      // 「副」区域
    const rowInk = inkOf(0, cv.width - 1, r.y0, r.y1);            // 整行（新词应大量墨迹）
    // 第 1 个字位区域：新词首字应落在这里
    const c0 = r.chars[0];
    const firstInk = inkOf(c0.x0, c0.x1, r.y0, r.y1);
    sc.value = old;
    window.__render();
    return { fuInk, rowInk, firstInk };
  }, [det.副块.x0, det.副块.x1, det.副块.y0, det.副块.y1]);

  ok(shot.fuInk > 50, `替换后「副」墨迹仍在（${shot.fuInk} px，期望 ≈${fu0}）`);
  ok(Math.abs(shot.fuInk - fu0) / fu0 < 0.2, `「副」墨迹量基本不变（${fu0} → ${shot.fuInk}）`);
  ok(shot.rowInk > 2000, `16 个新字已写入（整行墨迹 ${shot.rowInk} px）`);
  ok(shot.firstInk > 100, `新词首字落在第 1 个字位（第1字位墨迹 ${shot.firstInk} px）`);

  // 新歌词必须从第 1 个字位开始，不得压到「副」
  const noOverlap = await p.evaluate(() => {
    const S = window.__state, r = S.rows[0];
    const pl = window.__erasePlan(r);
    const firstCharX = r.chars[0].x0;
    const lastNewX = window.__slotCenter(r.chars[15]);
    return {
      firstCharX, lastNewX,
      副右缘: (pl.keep[0] ? pl.keep[0].x1 : -1),
      擦除最左: Math.min(...pl.slots.map(s => s.x0)),
    };
  });
  ok(noOverlap.擦除最左 >= noOverlap.副右缘, `擦除最左边界 (${noOverlap.擦除最左}) ≥ 「副」右缘 (${noOverlap.副右缘})`);

  console.log('\n=== 4. 行中/行尾标点仍被擦除（不能矫枉过正） ===');
  // 造第二张图：字位之间/行尾带标点，验证标点不残留
  const url2 = await p.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 996; c.height = 300;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 996, 300);
    g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '32px "SimHei"';
    const xs = [90,150,193,237,283,320,360,400,432,470,520,570,620,670,720,790,840,890];
    [5,3,3,3,4,3,2,1,2,3,5,6,7,1,2,7,6,5].forEach((n,k)=>g.fillText(n, xs[k], 45));
    // 16 字（无「一」等稀疏字）+ 中间逗号 + 行尾句号
    g.font = '34px "SimHei"';
    '你当藉主说你必定胜过魔鬼一切能力'.split('').forEach((ch,k)=>g.fillText(ch, xs[k], 112));
    g.fillText('，', xs[7] + 34, 112);
    g.fillText('。', xs[15] + 34, 112);
    return c.toDataURL('image/png');
  });
  await p.evaluate(u => window.__setImage(u), url2);
  await p.waitForTimeout(700);
  const pl2 = await p.evaluate(() => {
    const S = window.__state, r = S.rows[0];
    if (!r) return { none: true };
    const pl = window.__erasePlan(r);
    const band = S.bands[r.bidx];
    return {
      字位数: r.chars.length,
      总块数: band.slots.length,
      擦除块数: pl.slots.length,
      保留块数: pl.keep.length,
      保留块: pl.keep.map(k => ({ x0: k.x0, x1: k.x1, w: k.w, h: k.h })),
    };
  });
  ok(!pl2.none, '第二张图也检测到歌词行');
  eq(pl2.字位数, 16, '第二张图字位数 = 16（标点不占音符位）');
  eq(pl2.保留块数, 0, '标点全部归入擦除（保留块 = 0）');
  ok(pl2.擦除块数 >= 16, `擦除块数 ≥ 16（实际 ${pl2.擦除块数}，含标点）`);

  console.log('\n=== 4b. 稀疏字「一」必须计入字位（相邻缺陷回归） ===');
  const url3 = await p.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 996; c.height = 300;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 996, 300);
    g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '32px "SimHei"';
    const xs = [90,150,193,237,283,320,360,400,432,470,520,570,620,670,720,790,840,890];
    [5,3,3,3,4,3,2,1,2,3,5,6,7,1,2,7,6,5].forEach((n,k)=>g.fillText(n, xs[k], 45));
    g.font = '34px "SimHei"';
    // 16 字（不粘连），其中 4 个是「一」（墨迹仅 3px 高）
    '天上人间有几个一层配独一一心'.split('').forEach((ch,k)=>g.fillText(ch, xs[k], 112));
    return c.toDataURL('image/png');
  });
  await p.evaluate(u => window.__setImage(u), url3);
  await p.waitForTimeout(700);
  const pl3 = await p.evaluate(() => {
    const S = window.__state, r = S.rows[0];
    if (!r) return { none: true };
    const pl = window.__erasePlan(r);
    return {
      字位数: r.chars.length,
      扁平字位数: r.chars.filter(c => c.flat).length,
      保留块数: pl.keep.length,
      擦除块数: pl.slots.length,
      指标: S.bands[r.bidx].metrics,
    };
  });
  ok(!pl3.none, '含「一」的图也检测到歌词行');
  // 测试文本 '天上人间有几个一层配独一一心' = 14 字，其中 4 个「一」
  eq(pl3.字位数, 14, '「一」等稀疏字已计入字位（14 而非 10）');
  ok(pl3.扁平字位数 >= 2, `识别出 ${pl3.扁平字位数} 个稀疏字（flat 标记）`);
  eq(pl3.保留块数, 0, '稀疏字归入擦除，不误判为标记保留');
  ok(pl3.指标 && pl3.指标.sq > 0.82 && pl3.指标.sq < 1.20,
     `方正度仍达标（sq=${pl3.指标 && pl3.指标.sq}，稀疏字未污染指标）`);

  console.log('\n=== 5. 整行覆盖兜底（forceAll） ===');
  const fb = await p.evaluate(() => {
    const S = window.__state;
    const r = S.rows[0];
    window.__ERASE_OPT.forceAll = true;
    const pl = window.__erasePlan(r);
    window.__ERASE_OPT.forceAll = false;
    const back = window.__erasePlan(r);
    return { forceAllSlots: pl.slots, forceKeep: pl.keep.length, backKeep: back.keep.length };
  });
  eq(fb.forceAllSlots, null, 'forceAll 时 slots=null（走整行擦兜底）');
  eq(fb.forceKeep, 0, 'forceAll 时 keep 为空');
  eq(fb.backKeep, pl3.保留块数, '关闭 forceAll 后恢复逐块判定');

  console.log('\n=== 6. UI 提示徽章 ===');
  // 当前是图 3（无保留标记）→ 不应显示徽章
  const ui = await p.evaluate(() => {
    window.__renderRowList();
    const mk = document.querySelectorAll('.lyric .head .mk');
    return { 提示数: mk.length };
  });
  eq(ui.提示数, 0, '无保留标记的行不显示提示徽章');
  // 切到图 1（有「副」标记）→ 设为保留 → 应显示「保留 N 标记」徽章
  await p.evaluate(u => window.__setImage(u), dataUrl);
  await p.waitForTimeout(700);
  const ui2 = await p.evaluate(() => {
    window.__state.rows[0].headMode = 'off';   // 副歌标记保留（新默认为擦，需显式覆盖）
    window.__renderRowList();
    const mk = document.querySelectorAll('.lyric .head .mk');
    return { 提示数: mk.length, 文案: mk[0] ? mk[0].textContent : '', title: mk[0] ? mk[0].title : '' };
  });
  eq(ui2.提示数, 1, '有保留标记的行显示「保留 N 标记」徽章');
  ok(/保留\s*1\s*标记/.test(ui2.文案), `徽章文案正确（${ui2.文案}）`);
  // 注意：title 属性里的 \n 在 DOM 中保留为换行，匹配时要用「换行前的那一段」判断
  ok(/被保留/.test(ui2.title), `徽章 title 说明原因（${ui2.title.slice(0, 24)}…）`);
  ok(/副歌标记|段号/.test(ui2.title), '徽章 title 点明可能是段号或副歌标记');

  // 新默认下同一行应显示「已擦行首」徽章
  const ui3 = await p.evaluate(() => {
    window.__state.rows[0].headMode = 'auto';
    window.__renderRowList();
    const mk = document.querySelectorAll('.lyric .head .mk');
    return { 文案: mk[0] ? mk[0].textContent : '', isOk: mk[0] ? mk[0].classList.contains('ok') : false };
  });
  ok(/已擦行首\s*1/.test(ui3.文案), `新默认显示「已擦行首 1」徽章（${ui3.文案}）`);
  ok(ui3.isOk, '已擦状态用绿色高亮，与「保留」区分');

  console.log('\n=== 7. 零 JS 错误 ===');
  eq(errs.length, 0, `无 JS 错误（${errs.length}）`);
  if (errs.length) console.log(errs.slice(0, 5).join('\n'));

  console.log(`\n${'='.repeat(46)}\n通过 ${pass} / ${pass + fail}${fail ? `  ❌ 失败 ${fail}` : '  ✅ 全部通过'}\n`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
