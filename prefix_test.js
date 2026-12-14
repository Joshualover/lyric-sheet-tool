/**
 * 段落号擦除专项测试
 * 场景：第 1 段歌词左侧有段落号「1.」，第 2 段没有；第 1 段左侧另有「副」标记（另一行）。
 * 现象：段落号「1.」被切成两块（w=5 的「1」+ w=2 的「.」），都低于 minW=20 → isChar=false
 *      → erasePlan 判为「独立小元素」保留 → 旧段号没擦掉，
 *      而工具又按 r.prefix 画了个新段号 → 新旧叠成两个。
 * 期望：填了段号就擦掉原段号。没填时——2026-10-05 请求 13 起默认也一起擦
 *      （「歌词擦除的时候段号也要擦除」），要保留得显式关（行内三态 / 点徽章）。
 *      新段号落在原位置附近不右移。
 * 注：早期版本断言的是「没填就保留」的旧默认，已随请求 13 一并更新。
 *     UI 重设计 P0-1 起，段号与行首三态从字体卡迁入右栏「当前行」卡（跟随选中行），
 *     批量同步由「应用到所有行」按钮承担（旧全局段号框 / 全局行首开关已删除）。
 */
const { chromium } = require('playwright');
const path = require('path');
const FILE = 'file:///' + path.resolve(__dirname, '歌谱歌词替换工具.html').replace(/\\/g, '/');
const EXE = 'C:/Users/lkbin/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';

let pass = 0, fail = 0;
// 注意参数顺序：本文件历史调用两种顺序并存（ok(条件,说明) 与 ok(说明,条件)）。
// 写反的那个顺序会让条件变成「非空字符串 = 真」→ 断言全部假通过，形同虚设。
// 这里按「第二参是不是布尔值」自动判别，两种顺序都真正生效。
const ok = (a, b) => {
  const c = (typeof b === 'boolean') ? b : a;
  const m = (typeof b === 'boolean') ? a : b;
  c ? (pass++, console.log('  ok   ' + m)) : (fail++, console.log('  FAIL ' + m));
};
const eq = (a, b, m) => ok(a === b, `${m}  (期望 ${b}，实际 ${a})`);

// 统计原图某矩形区域的墨迹像素（用于墨迹守恒验证）
const inkIn = (p, x0, x1, y0, y1) => p.evaluate(([x0, x1, y0, y1]) => {
  const S = window.__state;
  const cv = document.createElement('canvas');
  cv.width = S.IW; cv.height = S.IH;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(S.img, 0, 0);
  const d = g.getImageData(x0, y0, x1 - x0 + 1, y1 - y0 + 1).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] < 128) n++;
  return n;
}, [x0, x1, y0, y1]);

(async () => {
  const b = await chromium.launch({ executablePath: EXE });
  const p = await b.newPage({ viewport: { width: 1500, height: 950 } });
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await p.goto(FILE);
  await p.waitForFunction(() => !!window.__state);

  // ---- 造图：第 1 段左侧「1.」，第 2 段无段号，第 3 段左侧「副」 ----
  const url = await p.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 996; c.height = 460;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 996, 460);
    g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '32px "SimHei"';
    const x1 = [90,150,193,237,283,320,360,400,432,470,520,570,620,670,720,790,840,890];
    [5,3,3,3,4,3,2,1,2,3,5,6,7,1,2,7,6,5].forEach((n,k)=>g.fillText(n, x1[k], 45));
    // 第 1 段：左侧段落号「1.」
    g.font = '22px "SimHei"'; g.textAlign = 'left';
    g.fillText('1.', 18, 110);
    g.font = '34px "SimHei"'; g.textAlign = 'center';
    '天上地下所有权柄都已赐给复活基督'.split('').forEach((ch,k)=>g.fillText(ch, x1[k], 112));
    // 第 2 段：无任何行首标记
    const x2 = [120,180,240,300,360,420,480,540,600];
    '因祂爱我我也永'.split('').forEach((ch,k)=>g.fillText(ch, x2[k], 230));
    // 第 3 段：左侧副歌标记「副」（必须保留）
    g.font = '18px "SimHei"'; g.textAlign = 'left';
    g.fillText('副', 20, 348);
    g.font = '34px "SimHei"'; g.textAlign = 'center';
    '耶稣基督是主耶稣'.split('').forEach((ch,k)=>g.fillText(ch, x2[k], 350));
    return c.toDataURL('image/png');
  });
  await p.evaluate(u => window.__setImage(u), url);
  await p.waitForTimeout(800);

  console.log('\n=== 1. 复现前提：段落号被判为非字位 ===');
  const det = await p.evaluate(() => {
    const S = window.__state;
    const r = S.rows[0];
    if (!r) return { none: true };
    const band = S.bands[r.bidx];
    return {
      行数: S.rows.length,
      字位数: r.chars.length,
      阈值: { minW: S.opt.minW, minH: S.opt.minH },
      非字位块: band.slots.filter(s=>!s.isChar).map(s=>({ x:[s.x0,s.x1], w:s.w, h:s.h })),
    };
  });
  ok(!det.none, `检测到 ${det.行数} 个歌词行`);
  ok(det.非字位块.length >= 2, `段落号被切成 ${det.非字位块.length} 块（w=${det.非字位块.map(s=>s.w).join('/')}）—— 复现前提`);
  ok(det.非字位块.every(s => s.w < det.阈值.minW), '所有非字位块宽度均低于 minW（所以不计入字数）');

  console.log('\n=== 2. auto 模式：没填段号 → 默认也擦（请求 13 的新默认）===');
  {
    const r = await p.evaluate(() => {
      const S = window.__state;
      const row = S.rows[0];
      row.prefix = ''; row.headMode = 'auto';
      const plan = window.__erasePlan(row);
      // 同一行显式关掉 → 必须保留（例外通道仍然有效）
      row.headMode = 'off';
      const planOff = window.__erasePlan(row);
      row.headMode = 'auto';
      return { keep: plan.keep.length, headErased: (plan.headErased||[]).length,
               offKeep: planOff.keep.length, offErased: (planOff.headErased||[]).length };
    });
    ok(`未填段号时行首标记默认被擦除（keep=${r.keep}，已擦=${r.headErased}）`,
      r.keep === 0 && r.headErased >= 2);
    ok(`显式「保留」仍有效（keep=${r.offKeep}，已擦=${r.offErased}）`,
      r.offKeep >= 2 && r.offErased === 0);
  }

  console.log('\n=== 3. auto 模式：填了段号 → 擦掉原段号（核心修复）===');
  {
    const r = await p.evaluate(() => {
      const S = window.__state;
      const row = S.rows[0];
      row.prefix = '1'; row.headMode = 'auto';
      const plan = window.__erasePlan(row);
      return {
        shouldErase: window.__shouldEraseHead(row),
        keep: plan.keep.length,
        headErased: (plan.headErased||[]).length,
        headX: (plan.headErased||[]).map(k=>[k.x0,k.x1]),
        擦除总数: plan.slots.length,
      };
    });
    ok(`填了段号 → shouldEraseHead=true`, r.shouldErase === true);
    ok(`原段号被移入擦除集合（headErased=${r.headErased}，位置 ${JSON.stringify(r.headX)}）`, r.headErased >= 2);
    ok(`擦除后不再有保留块（keep=${r.keep}）`, r.keep === 0);
    ok(`擦除总数 = 16 字位 + 2 段号块 = ${r.擦除总数}`, r.擦除总数 === 18);
  }

  console.log('\n=== 4. 墨迹守恒：仅擦除模式下，原段号墨迹应被清空 ===');
  {
    // pScale=1 保证画布 1:1；关掉叠加层；只擦不写
    const r = await p.evaluate(async () => {
      const S = window.__state;
      const d = document.getElementById('pScale');
      const sc = d.value; d.value = '1';
      d.dispatchEvent(new Event('change', { bubbles: true }));
      const row = S.rows[0];
      row.mode = 'erase'; row.text = ''; row.prefix = '1'; row.headMode = 'auto';
      const ov = document.getElementById('cbOverlay');
      const oldOv = ov.checked; ov.checked = false;
      window.__render();
      await new Promise(x => setTimeout(x, 250));
      // scale=1 时画布与原图 1:1，可直接用原图坐标取像素
      const cv = document.getElementById('cv');
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      const x0 = 0, x1 = 70;                       // 首字左侧区域（段号所在）
      const yy = row.y0, hgt = row.y1 - row.y0;
      const dd = ctx.getImageData(x0, yy, x1 - x0 + 1, hgt).data;
      let dark = 0;
      for (let i = 0; i < dd.length; i += 4) if (dd[i] < 128) dark++;
      // 注意：先把 scale=1 时的画布宽度记下来，再恢复倍率 ——
      // 恢复动作会同步触发 render()，事后再读 cv.width 拿到的是 2× 的值（假失败）
      const 画布宽 = cv.width;
      ov.checked = oldOv;
      d.value = sc; d.dispatchEvent(new Event('change', { bubbles: true }));
      return { dark, 画布宽, 原图宽: S.IW };
    });
    ok(`scale=1 时画布与原图同宽（${r.画布宽} vs ${r.原图宽}）`, r.画布宽 === r.原图宽);
    ok(`仅擦除后行首区域无残留墨迹（残留 ${r.dark}px）`, r.dark === 0);
  }

  console.log('\n=== 5. 新段号落在原位置附近，不右移 ===');
  {
    const r = await p.evaluate(() => {
      const S = window.__state;
      const row = S.rows[0];
      row.mode = 'replace';
      row.text = '新的歌词一二三四五六七八九十甲乙丙丁';
      row.prefix = '1'; row.headMode = 'auto';
      const plan = window.__erasePlan(row);
      const head = plan.headErased || [];
      const size = 40;
      // 复刻绘制落位逻辑
      const hx0 = head.length ? Math.min(...head.map(k=>k.x0)) : null;
      const left = head.length ? hx0 + size*0.15 : row.chars[0].x0 - row.chars[0].w*0.9;
      return { 原段号左缘: hx0, 新段号left: Math.max(18, left), 首字x0: row.chars[0].x0 };
    });
    // 原段号 x0=20 → 新段号 left 应 ≈ 26，落在首字(75)左侧且不越到图片边缘
    ok(`新段号落位 left=${r.新段号left}（原段号左缘 ${r.原段号左缘}，首字 ${r.首字x0}）`,
      r.新段号left >= 18 && r.新段号left < r.首字x0 - 10);
    ok(`新段号未右移到默认兜底位置 ${r.首字x0 - 30}`, r.新段号left !== r.首字x0 - 30);
  }

  console.log('\n=== 6. 三态覆盖：on/off 强制行为 ===');
  {
    const r = await p.evaluate(() => {
      const S = window.__state, row = S.rows[0];
      const out = {};
      row.prefix = '';
      row.headMode = 'on';  out.on  = { e: window.__erasePlan(row).headErased.length, k: window.__erasePlan(row).keep.length };
      row.headMode = 'off'; out.off = { e: window.__erasePlan(row).headErased.length, k: window.__erasePlan(row).keep.length };
      row.prefix = '1';
      row.headMode = 'off'; out.offWithPrefix = { e: window.__erasePlan(row).headErased.length, k: window.__erasePlan(row).keep.length };
      row.headMode = 'auto';
      return out;
    });
    ok(`强制「擦除」：无段号也擦（已擦 ${r.on.e}，保留 ${r.on.k}）`, r.on.e >= 2 && r.on.k === 0);
    ok(`强制「保留」：有段号也不擦（已擦 ${r.off.e}，保留 ${r.off.k}）`, r.off.e === 0 && r.off.k >= 2);
    ok(`强制「保留」优先级高于 auto 推断（已擦 ${r.offWithPrefix.e}）`, r.offWithPrefix.e === 0);
  }

  console.log('\n=== 7. 副歌标记「副」：默认随歌词一起擦，显式保留才留（回归保护）===');
  {
    const r = await p.evaluate(() => {
      const S = window.__state;
      // 找带「副」的那一行：行首被擦块里有一块 w≥14 且 h≥14（「副」w=16 h=17；
      // 「1.」切块只有 w=5 / w=2，靠宽度即可区分）
      const row = S.rows.find(rr => {
        const pl = window.__erasePlan(rr);
        return (pl.headErased || []).some(k => k.w >= 14 && k.h >= 14);
      });
      if (!row) return null;
      row.prefix = ''; row.headMode = 'auto';
      const plan = window.__erasePlan(row);            // 默认：擦
      row.headMode = 'off';
      const planOff = window.__erasePlan(row);         // 显式保留
      row.headMode = 'auto';
      return { 字位: row.chars.length,
               keep: plan.keep.length, head: (plan.headErased||[]).length,
               offKeep: planOff.keep.length, offHead: (planOff.headErased||[]).length };
    });
    ok(`含行首标记的行未填段号时默认擦除（keep=${r && r.keep}，已擦=${r && r.head}）`,
       !!r && r.keep === 0 && r.head >= 1);
    ok(`显式「保留」时副歌标记仍留下（keep=${r && r.offKeep}）`,
       !!r && r.offKeep >= 1 && r.offHead === 0);
  }

  console.log('\n=== 8. UI：「当前行」卡三态控件与行卡徽章（P0-1 迁入） ===');
  {
    await p.evaluate(() => {
      const S = window.__state;
      S.sel = 0;
      window.__renderRowList();
    });
    await p.waitForTimeout(200);
    const ui = await p.evaluate(() => {
      const seg = document.querySelector('#segCurHead');
      const btns = seg ? [...seg.querySelectorAll('button')].map(b=>b.textContent.trim()) : [];
      const on = seg ? (seg.querySelector('button.on')||{}).textContent : null;
      const badges = [...document.querySelectorAll('.lyric .head .mk')].map(b=>({
        text: b.textContent.trim(), ok: b.classList.contains('ok')
      }));
      return {
        btns, on, badges,
        curName: document.getElementById('curRowName').textContent,
        curEmpty: document.getElementById('curEmpty').style.display,
        curBody: document.getElementById('curBody').style.display,
        // 旧全局控件必须已移除（P0-1：段号/行首从字体卡迁到「当前行」卡）
        hasPPrefix: !!document.getElementById('pPrefix'),
        hasSegHeadDefault: !!document.getElementById('segHeadDefault'),
        // 行卡 compact 化：不再有内嵌编辑区
        editBlocks: document.querySelectorAll('.lyric .edit').length,
      };
    });
    eq(ui.btns.length, 3, '「当前行」卡三态控件有 3 个按钮');
    ok(`按钮文案为 ${JSON.stringify(ui.btns)}`,
      JSON.stringify(ui.btns) === JSON.stringify(['默认','擦除','保留']));
    ok(`默认选中「${ui.on}」`, ui.on === '默认');
    ok(`卡片标题显示当前行号（${ui.curName}）`, /当前行 · 行 1/.test(ui.curName));
    ok(`空态提示已隐藏、编辑区已显示`, ui.curEmpty === 'none' && ui.curBody === 'block');
    ok(`旧全局段号框 #pPrefix 已移除`, ui.hasPPrefix === false);
    ok(`旧全局行首开关 #segHeadDefault 已移除`, ui.hasSegHeadDefault === false);
    ok(`左栏行卡已 compact 化（无内嵌编辑区）`, ui.editBlocks === 0);
    ok(`行 1 徽章显示「已擦行首」（${JSON.stringify(ui.badges[0])}）`,
      ui.badges[0] && /已擦行首/.test(ui.badges[0].text) && ui.badges[0].ok === true);
  }

  console.log('\n=== 9. 点击「当前行」卡三态控件能切换行为 ===');
  {
    const r = await p.evaluate(async () => {
      // 每次点击后 renderRowList() 会重建 DOM，必须重新查询，不能复用旧引用
      document.querySelector('#segCurHead button[data-h="on"]').click();
      await new Promise(x=>setTimeout(x,150));
      const afterOn = window.__state.rows[0].headMode;
      const onCls = document.querySelector('#segCurHead button.on').textContent.trim();
      document.querySelector('#segCurHead button[data-h="off"]').click();
      await new Promise(x=>setTimeout(x,150));
      const afterOff = window.__state.rows[0].headMode;
      const offCls = document.querySelector('#segCurHead button.on').textContent.trim();
      return { afterOn, onCls, afterOff, offCls };
    });
    eq(r.afterOn, 'on', '点「擦除」→ headMode=on');
    eq(r.onCls, '擦除', '重渲染后选中态高亮跟随');
    eq(r.afterOff, 'off', '点「保留」→ headMode=off');
    eq(r.offCls, '保留', '切到「保留」后高亮跟随');
  }

  console.log('\n=== 10. 段号是「一」（横笔字）：核心场景 ===');
  {
    // 换一张图：行1 段号「一」（与正文同字号 → w=30 h=3），行2 副歌标记「副」
    const urlY = await p.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 996; c.height = 400;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, 996, 400);
      g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '30px "SimHei"';
      const x1 = [90,150,193,237,283,320,360,400,432,470,520,570,620,670,720,790,840,890];
      [5,3,3,3,4,3,2,1,2,3,5,6,7,1,2,7,6,5].forEach((n,k)=>g.fillText(n, x1[k], 45));
      g.font = '34px "SimHei"'; g.textAlign = 'left';
      g.fillText('一', 20, 112);                    // 段号「一」：宽 30 高 3
      g.textAlign = 'center';
      '天上地下所有权柄都已赐给复活基督'.split('').forEach((ch,k)=>g.fillText(ch, x1[k], 112));
      const x2 = [110,170,230,290,350,410,470,530,590];
      g.font = '18px "SimHei"'; g.textAlign = 'left';
      g.fillText('副', 20, 292);                    // 副歌标记「副」
      g.font = '34px "SimHei"'; g.textAlign = 'center';
      '耶稣基督是主耶稣'.split('').forEach((ch,k)=>g.fillText(ch, x2[k], 292));
      return c.toDataURL('image/png');
    });
    await p.evaluate(u => window.__setImage(u), urlY);
    await p.waitForTimeout(800);

    const det = await p.evaluate(() => {
      const S = window.__state, row = S.rows[0];
      const band = S.bands[row.bidx];
      const yi = band.slots.find(s => !s.isChar && s.x1 < row.chars[0].x0);
      return {
        字位数: row.chars.length,
        正字中位宽: (() => { const w = row.chars.map(c=>c.w).sort((a,b)=>a-b); return w[Math.floor(w.length/2)]; })(),
        一块: yi ? { x:[yi.x0, yi.x1], w: yi.w, h: yi.h, isChar: yi.isChar } : null,
      };
    });
    ok(`「一」未被误提升为字位（字位数仍 ${det.字位数}，一 isChar=${det.一块 && det.一块.isChar}）`,
      det.字位数 === 16 && det.一块 && det.一块.isChar === false);
    ok(`「一」墨迹扁窄（w=${det.一块 && det.一块.w} h=${det.一块 && det.一块.h}）—— 与「副」形态不同`,
      det.一块 && det.一块.h <= 5);
    console.log(`     注：「一」宽 ${det.一块 && det.一块.w} ≈ 正字宽 ${det.正字中位宽}，靠 promoteFlatChars 条件③（字位跨度内）正确排除`);

    // 填段号 → 应擦除
    const r = await p.evaluate(() => {
      const S = window.__state, row = S.rows[0];
      row.prefix = '一'; row.headMode = 'auto';
      const plan = window.__erasePlan(row);
      return { keep: plan.keep.length, head: (plan.headErased||[]).length, slots: plan.slots.length };
    });
    ok(`填段号「一」→ 原段号被擦（headErased=${r.head}，keep=${r.keep}）`, r.head >= 1 && r.keep === 0);
    ok(`擦除总数 = 16 字位 + 1 段号 = ${r.slots}`, r.slots === 17);

    // 墨迹守恒：仅擦除后行首无残留
    const ink = await p.evaluate(async () => {
      const S = window.__state;
      const d = document.getElementById('pScale');
      const old = d.value; d.value = '1'; d.dispatchEvent(new Event('change', {bubbles:true}));
      const row = S.rows[0];
      row.mode = 'erase'; row.text = ''; row.prefix = '一'; row.headMode = 'auto';
      const ov = document.getElementById('cbOverlay');
      const oldOv = ov.checked; ov.checked = false;
      window.__render();
      await new Promise(x=>setTimeout(x,250));
      const cv = document.getElementById('cv');
      const g = cv.getContext('2d', { willReadFrequently: true });
      const x1 = 70, yy = row.y0, hgt = row.y1 - row.y0;
      const dd = g.getImageData(0, yy, x1, hgt).data;
      let dark = 0;
      for(let i=0;i<dd.length;i+=4) if(dd[i]<128) dark++;
      ov.checked = oldOv; d.value = old; d.dispatchEvent(new Event('change', {bubbles:true}));
      return dark;
    });
    ok(`「一」段号擦除后无残留墨迹（${ink}px）`, ink === 0);
  }

  console.log('\n=== 11. 「应用到所有行」真正生效（P0-1 起替代旧全局段号框）===');
  {
    const r = await p.evaluate(async () => {
      const S = window.__state;
      S.sel = 0;                       // 「当前行」卡需要选中行才可编辑
      window.__renderRowList();
      await new Promise(x=>setTimeout(x,150));
      const g = document.getElementById('curPrefix');
      g.value = '二';
      g.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(x=>setTimeout(x,200));
      const afterInput = S.rows.map(x => x.prefix);   // 输入只改当前行
      document.getElementById('btnCurApplyAll').click();
      await new Promise(x=>setTimeout(x,250));
      return {
        仅输入后: afterInput,
        各行prefix: S.rows.map(x => x.prefix),
        行数: S.rows.length,
        toast: document.getElementById('toast').textContent,
      };
    });
    ok(`输入段号只改当前行（实际 ${JSON.stringify(r.仅输入后)}）`,
      r.仅输入后[0] === '二' && r.仅输入后[1] === '');
    ok(`「应用到所有行」已同步到全部 ${r.行数} 行（实际 ${JSON.stringify(r.各行prefix)}）`,
      r.各行prefix.every(v => v === '二'));
    ok(`toast 说明已同步（${r.toast}）`, /同步/.test(r.toast));

    // 同步后段号应被擦除
    const erased = await p.evaluate(() => {
      const S = window.__state;
      return S.rows.map(r => (window.__erasePlan(r).headErased||[]).length);
    });
    ok(`同步后各行原段号进入擦除集合（${JSON.stringify(erased)}）`, erased[0] >= 1);

    // 清空 → 回退到「只擦旧段号」——请求 13 起默认就是擦除
    const cleared = await p.evaluate(async () => {
      const S = window.__state;
      const g = document.getElementById('curPrefix');
      g.value = '';
      g.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(x=>setTimeout(x,200));
      document.getElementById('btnCurApplyAll').click();
      await new Promise(x=>setTimeout(x,250));
      return {
        prefix: S.rows.map(r=>r.prefix),
        head: S.rows.map(r=>(window.__erasePlan(r).headErased||[]).length),
        toast: document.getElementById('toast').textContent,
      };
    });
    ok(`清空并应用 → 各行 prefix 为空`, cleared.prefix.every(v => v === ''));
    ok(`清空后行首标记回退为默认擦除（headErased=${JSON.stringify(cleared.head)}）`,
      cleared.head.every(v => v >= 1));
    ok(`toast 说明已清空（${cleared.toast}）`, /清空|只擦/.test(cleared.toast));
  }

  console.log('\n=== 12. 徽章可点击切换行首去留 ===');
  {
    const r = await p.evaluate(async () => {
      window.__state.sel = -1;
      window.__renderRowList();
      await new Promise(x=>setTimeout(x,150));
      const mk = document.querySelector('.lyric .head .mk.clickable');
      if(!mk) return { none: true };
      const before = mk.textContent.trim();
      mk.click();
      await new Promise(x=>setTimeout(x,200));
      const row = window.__state.rows[0];
      const mk2 = document.querySelector('.lyric .head .mk.clickable');
      return { before, headMode: row.headMode, after: mk2 ? mk2.textContent.trim() : null };
    });
    ok(`存在可点击徽章（初始「${r.before}」`, !r.none);
    // 徽章按「当前实际效果」取反：初始是「已擦行首」（正在擦）→ 点一下改为保留
    ok(`点击后 headMode=off（实际 ${r.headMode}）`, r.headMode === 'off');
    ok(`徽章文案切换为「${r.after}」`, /保留 \d+ 标记/.test(r.after || ''));
  }

  ok('\n全程零 JS 错误' + (errs.length ? '：' + errs.slice(0,3).join(' | ') : ''), errs.length === 0);

  console.log('\n==============================================');
  console.log(`通过 ${pass} / ${pass+fail}  ${fail===0 ? '✅ 全部通过' : '❌ 有失败'}`);
  console.log('==============================================');
  await Promise.race([b.close(), new Promise(r => setTimeout(r, 3000))]);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });