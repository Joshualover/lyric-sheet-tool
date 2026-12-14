/**
 * 文字颜色专项测试
 * 需求：「添加字体颜色调整功能，默认调整为黑色」
 * 验证：
 *   1. 控件齐全、默认 #000000（与历史行为一致）
 *   2. 默认渲染：新歌词墨迹是纯黑（每个墨迹像素 R==G==B，有纯黑字芯）
 *   3. 颜色不影响检测口径（字位数 / 槽心坐标不变）
 *   4. 选色盘切换 → 字形变成该色，hex 文本框同步大写
 *   5. hex 文本框可直接键入生效：6 位 / #f00 三位简写 / 不带 # / 小写（Enter 提交）
 *   6. 非法值：标红 + 还原 + 渲染不被破坏（沿用上一个合法色）
 *   7. 输入过程中合法即实时预览，非法片段无副作用
 *   8. 加粗描边同色（bold=6 时也没有黑边）
 *   9. 标点 / 段号与正字同色（全频段普查：无黑芯残留）
 *   10. 只预览擦除结果：擦除仍填纯白，不染上字体色
 *   11. 导出 / 复制走同一条路；与背景改白互不干扰
 *   12. 全程零 JS 错误
 */
const { chromium } = require('playwright');
const path = require('path');
const FILE = 'file:///' + path.resolve(__dirname, '歌谱歌词替换工具.html').replace(/\\/g, '/');
const EXE = 'C:/Users/lkbin/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';

let pass = 0, fail = 0;
// 注意参数顺序：ok(条件, 说明)。早期版本把说明写在前面，导致条件永远是
// 「非空字符串 = 真」，断言全部假通过 —— 现在两种顺序都兼容，但新代码一律
// 按 (条件, 说明) 写。
const ok = (a, b) => {
  const c = (typeof a === 'boolean') ? a : b;
  const m = (typeof a === 'boolean') ? b : a;
  c ? (pass++, console.log('  ok   ' + m)) : (fail++, console.log('  FAIL ' + m));
};
const eq = (a, b, m) => ok(a === b, `${m}  (期望 ${b}，实际 ${a})`);

async function loadSheet(p, bg){
  const url = await p.evaluate(bg => {
    const c = document.createElement('canvas'); c.width = 996; c.height = 300;
    const g = c.getContext('2d');
    g.fillStyle = bg || '#ffffff'; g.fillRect(0, 0, 996, 300);   // 白底：抗锯齿向白色混合
    window.__drawSheet(g);
    return c.toDataURL('image/png');
  }, bg || '#ffffff');
  await p.evaluate(u => window.__setImage(u), url);
  await p.waitForFunction(() => window.__state.IW === 996 && window.__state.rows.length >= 2,
                          null, { timeout: 10000 });
}
// 倍率固定 1×、关掉检测框，让坐标与图像坐标一致
const cleanStage = p => p.evaluate(() => {
  const d = document.getElementById('pScale');
  d.value = '1'; d.dispatchEvent(new Event('change', { bubbles: true }));
  document.getElementById('cbOverlay').checked = false;
  document.getElementById('cbErase').checked = false;
  window.__render();
});
// 行 0 设为替换模式并填词（含标点与段号），返回几何信息
const setupRow = (p, text, prefix) => p.evaluate(([text, prefix]) => {
  const S = window.__state, row = S.rows[0];
  row.mode = 'replace'; row.text = text; row.prefix = prefix || '';
  window.__render();
  return { n: row.chars.length, y0: row.y0, y1: row.y1,
           cxs: row.chars.map(c => Math.round(window.__slotCenter(c))) };
}, [text, prefix || '']);

/* 区域普查。判定语义：
   black   —— 三通道相等且 ≤60（纯黑/深灰字芯）
   nonNeutral —— 三通道不全相等（只要有彩色墨迹就 >0）
   ink     —— 与白色拉开 ≥50 的像素（算墨迹，排除纯白与极淡抗锯齿）
   blend   —— ink 且每通道都 ≥ 目标色-8（即「目标色向白色混合」的产物）
   pure    —— 与目标色完全相等（满覆盖字芯）
   彩色字是否画上去：black===0 且 blend 足够大；
   默认黑墨迹是否纯净：nonNeutral===0 且 black/pure 足够大。            */
const census = (p, box, color) => p.evaluate(([box, color]) => {
  const g = document.getElementById('cv').getContext('2d', { willReadFrequently: true });
  const d = g.getImageData(box[0], box[1], box[2], box[3]).data;
  let black = 0, nonNeutral = 0, ink = 0, blend = 0, pure = 0;
  for(let i = 0; i < d.length; i += 4){
    const R = d[i], G = d[i+1], B = d[i+2];
    // pure 必须先判：黑色墨迹三通道相等，会被下面的中性分支 continue 掉
    if(R === color[0] && G === color[1] && B === color[2]) pure++;
    if(R === G && G === B){
      if(R <= 60) black++;
      continue;
    }
    nonNeutral++;
    const maxDist = Math.max(255 - R, 255 - G, 255 - B);
    if(maxDist >= 50){
      ink++;
      if(R >= color[0]-8 && G >= color[1]-8 && B >= color[2]-8) blend++;
    }
  }
  return { black, nonNeutral, ink, blend, pure };
}, [box, color]);

// 设色并触发真实事件链（input → 同步 + 重绘）
const setColor = (p, hex) => p.evaluate(hex => {
  const pk = document.getElementById('pColor');
  pk.value = hex;
  pk.dispatchEvent(new Event('input', { bubbles: true }));
  return { pk: pk.value, tx: document.getElementById('vColor').value };
}, hex);

(async () => {
  const b = await chromium.launch({ executablePath: EXE });
  const p = await b.newPage({ viewport: { width: 1500, height: 950 } });
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await p.goto(FILE);
  await p.waitForFunction(() => !!window.__state);

  // 页面侧共享画谱函数（与 drawSample 完全同几何，保证检出 2 行 × 16 字位）
  await p.evaluate(() => {
    window.__drawSheet = function(g){
      g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '32px "SimHei"';
      [5,3,3,3,4,3,2,1,2,3,5,6,7,1,2,7,6,5].forEach((n,k)=>
        g.fillText(n, [90,150,193,237,283,320,360,400,432,470,520,570,620,670,720,790,840,890][k], 45));
      g.font = '34px "SimHei"';
      '天上地下所有权柄都已赐给复活基督'.split('').forEach((ch,k)=>
        g.fillText(ch, [90,150,193,237,283,390,432,507,562,634,686,738,786,854,892,933][k], 112));
      [5,3,3,3,4,3,2,1,2,3,5,6,7,1,3,2,1,7,1].forEach((n,k)=>
        g.fillText(n, [90,150,193,237,283,320,360,400,432,470,520,570,620,670,720,750,830,880,930][k], 200));
      '与祂联合靠祂生命所有仇敌都要屈服'.split('').forEach((ch,k)=>
        g.fillText(ch, [90,148,188,229,282,390,431,507,562,632,672,712,748,852,892,932][k], 267));
    };
  });

  /* ============ 1. 控件齐全 / 默认黑色 ============ */
  console.log('\n=== 1. 控件齐全 / 默认 #000000 ===');
  {
    const r = await p.evaluate(() => ({
      picker: !!document.getElementById('pColor'),
      pickerVal: document.getElementById('pColor').value,
      hex: !!document.getElementById('vColor'),
      hexVal: document.getElementById('vColor').value,
      maxLen: document.getElementById('vColor').maxLength,
      ink: window.__inkColor(),
      n3: window.__normHex('#f00'),
      n6: window.__normHex('1E90FF'),
      nNoHash: window.__normHex('0a84ff'),
      nBad: window.__normHex('xyz'),
      nEmpty: window.__normHex(''),
      nNull: window.__normHex(null),
      tip: (document.querySelector('#pColor').closest('.field').querySelector('.tip') || {}).textContent || '',
    }));
    ok(r.picker, '选色盘 #pColor 存在');
    ok(r.hex, 'hex 文本框 #vColor 存在');
    eq(r.pickerVal, '#000000', '选色盘默认 #000000');
    eq(r.hexVal, '#000000', 'hex 文本框默认 #000000');
    eq(r.ink, '#000000', 'inkColor() 默认返回 #000000');
    eq(String(r.maxLen), '7', 'hex 文本框 maxlength=7');
    eq(r.n3, '#ff0000', 'normHex("#f00") 展开为 #ff0000');
    eq(r.n6, '#1e90ff', 'normHex("1E90FF") 自动补 # 并转小写');
    eq(r.nNoHash, '#0a84ff', 'normHex("0a84ff") 自动补 #');
    eq(r.nBad, null, 'normHex("xyz") 返回 null');
    eq(r.nEmpty, null, 'normHex("") 返回 null');
    eq(r.nNull, null, 'normHex(null) 返回 null');
    ok(/黑色|打印/.test(r.tip), `提示文案提及黑色/打印建议`);
  }

  /* ============ 2. 默认渲染：纯黑墨迹 ============ */
  console.log('\n=== 2. 默认渲染：新歌词墨迹是纯黑（与旧版一致） ===');
  await loadSheet(p);
  await cleanStage(p);
  {
    const geo = await setupRow(p, '更新歌词内容天地主权皆已交付主人', '');
    const c = await census(p, [0, geo.y0 - 10, 996, geo.y1 - geo.y0 + 20], [0, 0, 0]);
    eq(c.nonNeutral, 0, '默认色下没有任何彩色像素（墨迹全部中性灰）');
    ok(c.black > 1000, `纯黑字芯像素 ${c.black} 个（>1000）`);
    ok(c.pure > 500, `精确 #000000 像素 ${c.pure} 个（>500，字芯实色）`);
  }

  /* ============ 3. 颜色不影响检测口径 ============ */
  console.log('\n=== 3. 颜色不影响检测口径 ===');
  {
    const r = await p.evaluate(() => {
      const S = window.__state, row = S.rows[0];
      const before = row.chars.map(c => Math.round(window.__slotCenter(c))).join(',');
      document.getElementById('pColor').value = '#c00000';
      window.__render();
      const after = row.chars.map(c => Math.round(window.__slotCenter(c))).join(',');
      document.getElementById('pColor').value = '#000000';
      window.__render();
      return { before, after, n: row.chars.length, rows: S.rows.length };
    });
    eq(r.n, 16, '行 0 仍检出 16 字位');
    eq(r.rows, 2, '仍检出 2 行');
    eq(r.after, r.before, '改颜色不改字位与槽心坐标');
  }

  /* ============ 4. 选色盘切换 → 字形变该色 ============ */
  console.log('\n=== 4. 选色盘切换 → 字形变该色 + hex 同步 ===');
  {
    const geo = await setupRow(p, '更新歌词内容天地主权皆已交付主人', '');
    const sync = await setColor(p, '#c00000');
    eq(sync.pk, '#c00000', '选色盘值生效');
    eq(sync.tx, '#C00000', 'hex 文本框同步为 uppercase');
    const c = await census(p, [0, geo.y0 - 10, 996, geo.y1 - geo.y0 + 20], [192, 0, 0]);
    eq(c.black, 0, '整条歌词带无黑芯残留（旧墨迹擦干净、新墨迹全变色）');
    ok(c.blend > 1000, `红色墨迹 ${c.blend} 个（>1000）`);
    ok(c.pure > 500, `纯 #C00000 像素 ${c.pure} 个（>500，字芯实色）`);
  }

  /* ============ 5. hex 文本框直接键入生效 ============ */
  console.log('\n=== 5. hex 文本框可直接键入生效 ===');
  {
    // 「字体」卡默认收起（display:none），先展开再模拟真实用户的 focus/Enter 流程
    await p.evaluate(() => window.__collapseExpand('cardFont'));
    const geo = await setupRow(p, '更新歌词内容天地主权皆已交付主人', '');
    const box = [0, geo.y0 - 10, 996, geo.y1 - geo.y0 + 20];

    // 5.1 标准 6 位
    await p.evaluate(() => {
      const t = document.getElementById('vColor');
      t.value = '#1e90ff';
      t.dispatchEvent(new Event('change', { bubbles: true }));
    });
    {
      const c = await census(p, box, [30, 144, 255]);
      eq(c.black, 0, '键入 #1e90ff 后无黑芯');
      ok(c.blend > 1000, `蓝色墨迹 ${c.blend} 个`);
      const pv = await p.evaluate(() => document.getElementById('pColor').value);
      eq(pv, '#1e90ff', '选色盘同步为 #1e90ff');
    }

    // 5.2 三位简写
    await p.evaluate(() => {
      const t = document.getElementById('vColor');
      t.value = '#f00';
      t.dispatchEvent(new Event('change', { bubbles: true }));
    });
    {
      const c = await census(p, box, [255, 0, 0]);
      eq(c.black, 0, '键入 #f00 后无黑芯');
      ok(c.blend > 1000, `简写展开成 #ff0000，红色墨迹 ${c.blend} 个`);
      const r = await p.evaluate(() => ({
        pv: document.getElementById('pColor').value,
        tv: document.getElementById('vColor').value,
      }));
      eq(r.pv, '#ff0000', '选色盘值为展开后的 #ff0000');
      eq(r.tv, '#FF0000', '文本框回显大写展开值');
    }

    // 5.3 不带 # + 小写 + Enter 提交（先聚焦，blur() 才会真的派发 blur 事件）
    await p.evaluate(() => {
      const t = document.getElementById('vColor');
      t.focus();
      t.value = '2e8b57';
      t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    {
      const c = await census(p, box, [46, 139, 87]);
      eq(c.black, 0, '键入 2e8b57（无 #）后无黑芯');
      ok(c.blend > 1000, `海绿色墨迹 ${c.blend} 个`);
      const r = await p.evaluate(() => ({
        pv: document.getElementById('pColor').value,
        tv: document.getElementById('vColor').value,
        bad: document.getElementById('vColor').classList.contains('bad'),
      }));
      eq(r.pv, '#2e8b57', '选色盘同步（自动补 #）');
      eq(r.tv, '#2E8B57', '文本框回显大写');
      ok(!r.bad, '合法值不标红');
    }
  }

  /* ============ 6. 非法值：标红 + 还原 + 渲染不坏 ============ */
  console.log('\n=== 6. 非法值：标红、还原、渲染不被破坏 ===');
  {
    const geo = await setupRow(p, '更新歌词内容天地主权皆已交付主人', '');
    const box = [0, geo.y0 - 10, 996, geo.y1 - geo.y0 + 20];
    const r = await p.evaluate(() => {
      const t = document.getElementById('vColor'), pk = document.getElementById('pColor');
      const before = pk.value;
      t.value = 'not-a-color';
      t.dispatchEvent(new Event('change', { bubbles: true }));
      return { before,
               badNow: t.classList.contains('bad'),
               pickerAfter: pk.value,
               textAfter: t.value };
    });
    ok(r.badNow, '非法值立即标红 .bad');
    eq(r.pickerAfter, r.before, '选色盘不被非法值污染（沿用上一个合法色）');
    eq(r.textAfter, r.before.toUpperCase(), '文本框还原为当前生效值');
    const c = await census(p, box, [46, 139, 87]);
    eq(c.black, 0, '渲染仍用上一个合法色，没有变黑/变花');
    ok(c.blend > 1000, `海绿色墨迹仍在（${c.blend} 个）`);

    // 空串同样按非法处理
    const r2 = await p.evaluate(() => {
      const t = document.getElementById('vColor');
      t.value = '';
      t.dispatchEvent(new Event('change', { bubbles: true }));
      return { bad: t.classList.contains('bad'), val: t.value };
    });
    ok(r2.bad, '空串也标红');
    eq(r2.val, '#2E8B57', '空串还原为生效值');

    // 900ms 后标红自动消失
    await p.waitForTimeout(1100);
    const r3 = await p.evaluate(() => document.getElementById('vColor').classList.contains('bad'));
    ok(!r3, '标红在 ~900ms 后自动消失');
  }

  /* ============ 7. 输入中实时预览 ============ */
  console.log('\n=== 7. 输入过程中合法即预览，非法片段无副作用 ===');
  {
    const geo = await setupRow(p, '更新歌词内容天地主权皆已交付主人', '');
    const box = [0, geo.y0 - 10, 996, geo.y1 - geo.y0 + 20];
    const r = await p.evaluate(() => {
      const t = document.getElementById('vColor'), pk = document.getElementById('pColor');
      const base = pk.value;
      t.value = '#0';                                    // 非法片段
      t.dispatchEvent(new Event('input', { bubbles: true }));
      const afterBad = pk.value;
      t.value = '#00ff00';                               // 合法 → 实时预览
      t.dispatchEvent(new Event('input', { bubbles: true }));
      return { base, afterBad, afterGood: pk.value,
               badCls: t.classList.contains('bad') };
    });
    eq(r.afterBad, r.base, '非法片段不碰选色盘');
    eq(r.afterGood, '#00ff00', '合法片段立即同步选色盘');
    ok(!r.badCls, '实时预览不标红');
    const c = await census(p, box, [0, 255, 0]);
    eq(c.black, 0, '实时预览后无黑芯');
    ok(c.blend > 1000, `绿色墨迹 ${c.blend} 个`);
  }

  /* ============ 8. 加粗描边同色 ============ */
  console.log('\n=== 8. 加粗描边同色 ===');
  {
    const geo = await setupRow(p, '更新歌词内容天地主权皆已交付主人', '');
    const box = [0, geo.y0 - 10, 996, geo.y1 - geo.y0 + 20];
    await p.evaluate(() => {
      const bd = document.getElementById('pBold');
      bd.value = '6';
      bd.dispatchEvent(new Event('input', { bubbles: true }));   // range 绑的是 input
    });
    const sync = await setColor(p, '#ff0000');
    eq(sync.pk, '#ff0000', 'bold=6 下选色盘生效');
    const c = await census(p, box, [255, 0, 0]);
    eq(c.black, 0, 'bold=6 时也没有黑边（描边与填充同色）');
    ok(c.blend > 1000, `红色墨迹 ${c.blend} 个`);
    await p.evaluate(() => {
      const bd = document.getElementById('pBold');
      bd.value = '2';
      bd.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  /* ============ 9. 标点 / 段号同色 ============ */
  console.log('\n=== 9. 标点 / 段号与正字同色 ===');
  {
    const geo = await setupRow(p, '更新歌词，内容天地！', '一');
    eq(geo.n, 16, '带标点的歌词仍按 16 字位');
    await setColor(p, '#c00000');
    const c = await census(p, [0, geo.y0 - 10, 996, geo.y1 - geo.y0 + 20], [192, 0, 0]);
    eq(c.black, 0, '整带无黑芯：正字、标点、段号全部是同一种红');
    ok(c.blend > 800, `红色墨迹 ${c.blend} 个（含标点）`);

    // 段号区域（首字槽心左侧）
    const pre = await census(p, [0, geo.y0 - 10, Math.max(1, geo.cxs[0] - 14), geo.y1 - geo.y0 + 20], [192, 0, 0]);
    ok(pre.blend > 30, `段号「一」为红色（${pre.blend} 像素）`);
    eq(pre.black, 0, '段号区域无黑芯');

    // 标点区域：相邻字位之间的缝隙（探针实测这些缝隙里都有红色墨迹）
    const gaps = await p.evaluate(([cxs, y0, y1]) => {
      const g = document.getElementById('cv').getContext('2d', { willReadFrequently: true });
      const out = [];
      for(let k = 0; k + 1 < cxs.length; k++){
        const x0 = cxs[k] + 10, x1 = cxs[k + 1] - 10;
        if(x1 - x0 < 6) continue;
        const d = g.getImageData(x0, y0 - 4, x1 - x0, y1 - y0 + 8).data;
        let red = 0, black = 0;
        for(let i = 0; i < d.length; i += 4){
          const R = d[i], G = d[i+1], B = d[i+2];
          if(R >= 180 && R - Math.max(G, B) >= 100) red++;
          if(R === G && G === B && R <= 60) black++;
        }
        out.push({ red, black });
      }
      return out;
    }, [geo.cxs, geo.y0, geo.y1]);
    const redGaps = gaps.filter(x => x.red > 30).length;
    ok(redGaps >= 3, `字间缝隙有红色墨迹的区段 ${redGaps} 个（≥3，标点上色）`);
    ok(gaps.every(x => x.black === 0), '所有字间缝隙都无黑芯');
  }

  /* ============ 10. 只预览擦除结果：不染字体色 ============ */
  console.log('\n=== 10. 只预览擦除结果：擦除仍填纯白 ===');
  {
    const geo = await setupRow(p, '更新歌词，内容天地！', '一');
    await setColor(p, '#c00000');
    await p.evaluate(() => {
      const cb = document.getElementById('cbErase');
      cb.checked = true; window.__render();
    });
    const r = await p.evaluate(([y0, y1]) => {
      const g = document.getElementById('cv').getContext('2d', { willReadFrequently: true });
      const d = g.getImageData(0, y0 - 10, 996, y1 - y0 + 20).data;
      let white = 0, red = 0, black = 0;
      for(let i = 0; i < d.length; i += 4){
        const R = d[i], G = d[i+1], B = d[i+2];
        if(R === 255 && G === 255 && B === 255) white++;
        else if(R >= 180 && R - Math.max(G, B) >= 100) red++;
        else if(R === G && G === B && R <= 60) black++;
      }
      return { white, red, black };
    }, [geo.y0, geo.y1]);
    eq(r.red, 0, '擦除预览里一个红色像素都没有（不写词）');
    eq(r.black, 0, '擦除预览里无黑芯（旧歌词已擦掉）');
    ok(r.white > 996 * (geo.y1 - geo.y0), `擦除区域为纯白 ${r.white} 像素`);
    await p.evaluate(() => {
      const cb = document.getElementById('cbErase');
      cb.checked = false; window.__render();
    });
  }

  /* ============ 11. 导出 / 复制同一条路 + 背景改白互不干扰 ============ */
  console.log('\n=== 11. 导出 / 复制同路；与背景改白互不干扰 ===');
  {
    await setupRow(p, '更新歌词，内容天地！', '一');
    await setColor(p, '#c00000');
    const geo = await p.evaluate(() => {
      const row = window.__state.rows[0];
      return { y0: row.y0, y1: row.y1 };
    });
    // 11.1 导出 PNG：整图红色墨迹要够；歌词带内不能有黑芯；
    //           原谱的简谱音符行（歌词带之外）保持黑色 —— 字体色只动新歌词
    const exp = await p.evaluate(([y0, y1]) => new Promise(res => {
      window.__withCleanCanvas(blob => {
        const u = URL.createObjectURL(blob);
        const im = new Image();
        im.onload = () => {
          const c = document.createElement('canvas');
          c.width = im.width; c.height = im.height;
          const g = c.getContext('2d', { willReadFrequently: true });
          g.drawImage(im, 0, 0);
          const all = g.getImageData(0, 0, im.width, im.height).data;
          let red = 0, black = 0;
          for(let i = 0; i < all.length; i += 4){
            const R = all[i], G = all[i+1], B = all[i+2];
            if(R >= 180 && R - Math.max(G, B) >= 100) red++;
            if(R === G && G === B && R <= 60) black++;
          }
          const band = g.getImageData(0, y0 - 10, im.width, y1 - y0 + 20).data;
          let bandRed = 0, bandBlack = 0;
          for(let i = 0; i < band.length; i += 4){
            const R = band[i], G = band[i+1], B = band[i+2];
            if(R >= 180 && R - Math.max(G, B) >= 100) bandRed++;
            if(R === G && G === B && R <= 60) bandBlack++;
          }
          res({ red, black, bandRed, bandBlack, w: im.width, h: im.height });
        };
        im.src = u;
      });
    }), [geo.y0, geo.y1]);
    ok(exp.red > 1000, `导出的 PNG 里红色墨迹 ${exp.red} 个（>1000）`);
    ok(exp.black > 0, `原谱简谱音符仍是黑色（${exp.black} 个，字体色不污染原谱）`);
    eq(exp.bandBlack, 0, '导出的 PNG 歌词带内无黑芯');
    ok(exp.bandRed > 500, `导出的 PNG 歌词带内红色墨迹 ${exp.bandRed} 个`);

    // 11.2 背景改白 + 彩色歌词互不干扰（换一张灰底谱）
    await loadSheet(p, '#c8c8c8');
    await cleanStage(p);
    const geo2 = await setupRow(p, '更新歌词内容天地主权皆已交付主人', '');
    await setColor(p, '#c00000');
    await p.evaluate(() => {
      const cb = document.getElementById('cbBgWhite');
      cb.checked = true; window.__render();
    });
    const mix = await p.evaluate(([y0, y1]) => {
      const g = document.getElementById('cv').getContext('2d', { willReadFrequently: true });
      const bgPx = g.getImageData(40, 160, 1, 1).data;
      const d = g.getImageData(0, y0 - 10, 996, y1 - y0 + 20).data;
      let red = 0, black = 0;
      for(let i = 0; i < d.length; i += 4){
        const R = d[i], G = d[i+1], B = d[i+2];
        if(R >= 180 && R - Math.max(G, B) >= 100) red++;
        if(R === G && G === B && R <= 60) black++;
      }
      return { bg: [bgPx[0], bgPx[1], bgPx[2]], red, black };
    }, [geo2.y0, geo2.y1]);
    eq(JSON.stringify(mix.bg), JSON.stringify([255,255,255]), '背景改白仍把灰底刷成纯白');
    eq(mix.black, 0, '灰底擦除区无黑芯残留');
    ok(mix.red > 1000, `彩色歌词照常落位（红色 ${mix.red} 个）`);
    await p.evaluate(() => {
      document.getElementById('cbBgWhite').checked = false;
      document.getElementById('pColor').value = '#000000';
      document.getElementById('vColor').value = '#000000';
      window.__render();
    });
  }

  /* ============ 12. 零 JS 错误 ============ */
  console.log('\n=== 12. 全程零 JS 错误 ===');
  {
    eq(errs.length, 0, errs.length ? '错误：' + errs.join(' | ') : '无 pageerror / console.error');
  }

  console.log(`\n========== 结果：${pass} 通过 / ${fail} 失败 ==========`);
  await Promise.race([b.close(), new Promise(r => setTimeout(r, 3000))]);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
