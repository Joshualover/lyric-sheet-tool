/**
 * 背景改白专项测试
 * 需求：「添加去除诗歌背景的功能，可将背景改为白色」
 * 验证：
 *   1. 控件齐全、默认关闭、容差字段初始淡出
 *   2. 灰底 → 背景纯白，文字逐像素不动（墨迹守恒）
 *   3. 白底图无实质副作用（只有 ≥241 的近白抗锯齿被抹平）
 *   4. 左右渐变底：亮端 / 中间 / 暗端全部刷白
 *   5. 黄底（彩色底）按通道处理，不留灰底
 *   6. 大片纯黑区域不被误刷白（下限截断生效）
 *   7. 容差滑杆真实生效：tol=0 留住 190 的污点，tol=14 清掉
 *   8. 与检测 / 替换协同：检测口径不变、新歌词照常落位且与开关无关
 *   9. 关闭后完全还原（底色回到原值）
 *   10. 导出 / 复制走同一条路（withCleanCanvas 也带白底）
 *   11. 识别报告 + 结果缓存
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

// 载入一张 996×300 的合成歌谱（底色由 bg 决定；extraName 是页面侧的额外背景绘制函数名）
async function loadSheet(p, bg, extraName){
  const url = await p.evaluate(([bg, extraName]) => {
    const c = document.createElement('canvas'); c.width = 996; c.height = 300;
    const g = c.getContext('2d');
    if(bg){ g.fillStyle = bg; g.fillRect(0, 0, 996, 300); }   // 底色（不填 = 透明，会被当成满纸墨迹）
    if(extraName && window[extraName]) window[extraName](g);
    window.__drawSheet(g);
    return c.toDataURL('image/png');
  }, [bg, extraName || null]);
  await p.evaluate(u => window.__setImage(u), url);
  await p.waitForFunction(() => window.__state.IW === 996 && window.__state.rows.length >= 2,
                          null, { timeout: 10000 });
}
// 采样单个像素（设备坐标；测试里 pScale 固定为 1）
const pxAt = (p, x, y) => p.evaluate(([x, y]) => {
  const g = document.getElementById('cv').getContext('2d', { willReadFrequently: true });
  const d = g.getImageData(x, y, 1, 1).data;
  return [d[0], d[1], d[2], d[3]];
}, [x, y]);
// 把倍率固定成 1×、关掉检测框，让坐标与图像坐标一致
const cleanStage = p => p.evaluate(() => {
  const d = document.getElementById('pScale');
  d.value = '1'; d.dispatchEvent(new Event('change', { bubbles: true }));
  document.getElementById('cbOverlay').checked = false;
  window.__render();
});

(async () => {
  const b = await chromium.launch({ executablePath: EXE });
  const p = await b.newPage({ viewport: { width: 1500, height: 950 } });
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await p.goto(FILE);
  await p.waitForFunction(() => !!window.__state);

  // 页面侧共享画谱函数（与 drawSample 完全同几何，保证检出 2 行 × 16 字位）
  // 以及三种特殊背景：左右渐变 / 中灰污点 / 纯黑色块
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
    window.__bgGrad = g => {
      const grad = g.createLinearGradient(0, 0, 996, 0);
      grad.addColorStop(0, '#ffffff'); grad.addColorStop(1, '#aaaaaa');
      g.fillStyle = grad; g.fillRect(0, 0, 996, 300);
    };
    window.__bgDots = g => {           // 200 底上铺 190 的 4×4 污点（降采样格内最亮仍是 200）
      g.fillStyle = '#bebebe';
      for(let y = 140; y <= 168; y += 8) for(let x = 60; x <= 396; x += 8) g.fillRect(x, y, 4, 4);
    };
    window.__bgRect = g => {           // 一块纯黑（模拟照片里的暗区）
      g.fillStyle = '#000'; g.fillRect(400, 138, 120, 36);
    };
  });

  console.log('\n=== 1. 控件齐全 / 默认关闭 ===');
  {
    const r = await p.evaluate(() => ({
      cb: !!document.getElementById('cbBgWhite'),
      cbOff: !document.getElementById('cbBgWhite').checked,
      tolMin: document.getElementById('pBgTol').min,
      tolMax: document.getElementById('pBgTol').max,
      tolVal: document.getElementById('pBgTol').value,
      vTol: document.getElementById('vBgTol').value,
      vStep: document.getElementById('vBgTol').step,
      stat: document.getElementById('bgStat').textContent,
      sw: !!document.getElementById('bgSw'),
      dim: document.getElementById('bgTolField').classList.contains('dim'),
      cards: [...document.querySelectorAll('.side .card h2')].map(h => h.textContent.trim()),
      bgMinor: document.getElementById('cbBgWhite').closest('.card').classList.contains('minor'),
    }));
    ok(r.cb, '开关 #cbBgWhite 存在');
    ok(r.cbOff, '默认关闭（不改变既有行为）');
    eq(r.tolMin, '0', '容差下限 0');
    eq(r.tolMax, '60', '容差上限 60');
    eq(r.tolVal, '14', '容差默认 14');
    eq(r.vTol, '14', '数值框与滑块同步');
    eq(r.vStep, '1', '数值框 step=1（与滑块一致）');
    ok(!!r.stat, '统计行存在');
    ok(r.sw, '色样存在');
    ok(r.dim, '容差字段初始淡出');
    // P1-2：卡片编号废除，改用分组标题；背景卡降为弱权重（.card.minor）
    ok(r.cards.some(c => /画布背景/.test(c)) && !r.cards.some(c => /导出/.test(c)),
       `左栏含「画布背景」且已无导出卡（${JSON.stringify(r.cards)}）`);
    ok(r.bgMinor === true, '背景卡为弱权重（.card.minor）');
  }

  console.log('\n=== 2. 灰底 → 纯白，文字逐像素不动 ===');
  await loadSheet(p, '#c8c8c8');            // 200 灰底
  await cleanStage(p);
  {
    const before = await pxAt(p, 40, 160);   // 行间空白处（两带之间的背景）
    const r = await p.evaluate(async () => {
      const cv = document.getElementById('cv');
      const g = cv.getContext('2d', { willReadFrequently: true });
      const S = window.__state, row = S.rows[0];
      const y0 = row.y0 - 6, hh = row.y1 - row.y0 + 12;
      const cb = document.getElementById('cbBgWhite');
      cb.checked = false; window.__render();
      const a = g.getImageData(0, y0, 996, hh).data;      // 基线（未开）
      cb.checked = true;  window.__render();
      const b2 = g.getImageData(0, y0, 996, hh).data;     // 开启后
      const after = g.getImageData(40, 160, 1, 1).data;   // 同一帧里取「开启后」的背景样
      let inkTotal = 0, inkChanged = 0, bgChanged = 0;
      for(let i = 0; i < a.length; i += 4){
        if(a[i] < 128){                                   // 原来是墨迹
          inkTotal++;
          if(b2[i] !== a[i] || b2[i+1] !== a[i+1] || b2[i+2] !== a[i+2]) inkChanged++;
        } else if(b2[i] !== a[i] || b2[i+1] !== a[i+1] || b2[i+2] !== a[i+2]){
          bgChanged++;
        }
      }
      cb.checked = false; window.__render();
      return { inkTotal, inkChanged, bgChanged, after: [after[0], after[1], after[2], after[3]] };
    });
    eq(JSON.stringify(before), JSON.stringify([200,200,200,255]), '开启前底色为 200 灰');
    eq(JSON.stringify(r.after), JSON.stringify([255,255,255,255]), '开启后底色为纯白');
    ok(r.inkTotal > 300, `歌词行墨迹像素共 ${r.inkTotal} 个`);
    eq(r.inkChanged, 0, '墨迹逐像素不动（守恒）');
    ok(r.bgChanged > 2000, `背景被刷白的像素 ${r.bgChanged} 个`);
  }

  console.log('\n=== 3. 白底图无实质副作用 ===');
  await loadSheet(p, '#ffffff');
  await cleanStage(p);
  {
    const r = await p.evaluate(async () => {
      const cv = document.getElementById('cv');
      const g = cv.getContext('2d', { willReadFrequently: true });
      const cb = document.getElementById('cbBgWhite');
      cb.checked = false; window.__render();
      const a = g.getImageData(0, 0, 996, 300).data;
      cb.checked = true;  window.__render();
      window.__updateBgStat();
      const stat = document.getElementById('bgStat').textContent;
      const b2 = g.getImageData(0, 0, 996, 300).data;
      cb.checked = false; window.__render();
      let changed = 0, badChanged = 0, darkA = 0, darkB = 0;
      for(let i = 0; i < a.length; i += 4){
        if(a[i] < 128) darkA++;
        if(b2[i] < 128) darkB++;
        if(a[i] !== b2[i] || a[i+1] !== b2[i+1] || a[i+2] !== b2[i+2]){
          changed++;
          if(a[i] < 241) badChanged++;     // 只有「本来就接近白」的像素允许被抹平
        }
      }
      return { changed, badChanged, darkA, darkB, stat };
    });
    ok(r.changed > 0 && r.changed < 996 * 300 * 0.05,
       `白底图仅 ${r.changed} 个像素变化（占 ${(r.changed/(996*300)*100).toFixed(2)}%，都是近白抗锯齿）`);
    eq(r.badChanged, 0, '发生变化的像素原本都 ≥241（无实质副作用）');
    eq(r.darkB, r.darkA, '墨迹像素数量不变');
    ok(/纯白/.test(r.stat), `统计提示底色已近纯白（${r.stat}）`);
  }

  console.log('\n=== 4. 左右渐变底：亮端 / 中间 / 暗端全部刷白 ===');
  await loadSheet(p, null, '__bgGrad');
  await cleanStage(p);
  {
    await p.evaluate(() => { document.getElementById('cbBgWhite').checked = true; window.__render(); });
    const L = await pxAt(p, 40, 160), M = await pxAt(p, 498, 160), R = await pxAt(p, 956, 160);
    eq(JSON.stringify(L), JSON.stringify([255,255,255,255]), '亮端（≈250）刷白');
    eq(JSON.stringify(M), JSON.stringify([255,255,255,255]), '中间（≈212）刷白');
    eq(JSON.stringify(R), JSON.stringify([255,255,255,255]), '暗端（≈173）刷白');
    await p.evaluate(() => { document.getElementById('cbBgWhite').checked = false; window.__render(); });
  }

  console.log('\n=== 5. 黄底（彩色底）按通道处理 ===');
  await loadSheet(p, '#e8dcc0');            // 232,220,192
  await cleanStage(p);
  {
    const before = await pxAt(p, 40, 160);
    await p.evaluate(() => { document.getElementById('cbBgWhite').checked = true; window.__render(); });
    const after = await pxAt(p, 40, 160);
    eq(JSON.stringify(before), JSON.stringify([232,220,192,255]), '开启前为黄底');
    eq(JSON.stringify(after), JSON.stringify([255,255,255,255]), '开启后黄底也变纯白（不偏色残留）');
    await p.evaluate(() => { document.getElementById('cbBgWhite').checked = false; window.__render(); });
  }

  console.log('\n=== 6. 大片纯黑区域不被误刷白 ===');
  await loadSheet(p, '#b4b4b4', '__bgRect');   // 180 灰底 + 一块纯黑
  await cleanStage(p);
  {
    const r = await p.evaluate(async () => {
      const g = document.getElementById('cv').getContext('2d', { willReadFrequently: true });
      const cb = document.getElementById('cbBgWhite');
      cb.checked = true; window.__render();
      const dark = g.getImageData(460, 156, 1, 1).data[0];
      const bg   = g.getImageData(40, 160, 1, 1).data[0];
      const rows = window.__state.rows.map(x => x.chars.length);
      cb.checked = false; window.__render();
      return { dark, bg, rows };
    });
    ok(r.dark <= 20, `纯黑块中心仍为黑（${r.dark}）`);
    eq(r.bg, 255, '旁边的灰底照常刷白');
    eq(JSON.stringify(r.rows), JSON.stringify([16,16]), '黑块不影响歌词行检测');
  }

  console.log('\n=== 7. 容差滑杆真实生效 ===');
  await loadSheet(p, '#c8c8c8', '__bgDots');
  await cleanStage(p);
  {
    const count = () => p.evaluate(() => {
      const g = document.getElementById('cv').getContext('2d', { willReadFrequently: true });
      const d = g.getImageData(60, 140, 340, 34).data;
      let n = 0;
      for(let i = 0; i < d.length; i += 4) if(d[i] >= 150 && d[i] < 245) n++;
      return n;
    });
    const setTol = v => p.evaluate(v => {
      const t = document.getElementById('pBgTol');
      t.value = String(v);
      t.dispatchEvent(new Event('input', { bubbles: true }));
      t.dispatchEvent(new Event('change', { bubbles: true }));
    }, v);
    // 先真正打开开关（直接改 .checked 不会触发 change，统计行不会刷新）
    await p.evaluate(() => {
      const cb = document.getElementById('cbBgWhite');
      cb.checked = true; window.__render(); window.__updateBgStat();
    });
    await setTol(0);
    const n0 = await count();
    await setTol(14);
    const n14 = await count();
    ok(n0 > 200, `tol=0 时 190 的污点被保留（${n0} 个中灰像素）`);
    eq(n14, 0, 'tol=14 时同区域全部刷白');
    const stat = await p.evaluate(() => document.getElementById('bgStat').textContent);
    ok(/识别到底色|刷成纯白/.test(stat), `统计行已刷新（${stat}）`);
    await p.evaluate(() => {
      const t = document.getElementById('pBgTol');
      t.value = '14'; t.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  console.log('\n=== 8. 与检测 / 替换协同 ===');
  await loadSheet(p, '#c8c8c8');
  await cleanStage(p);
  {
    const r = await p.evaluate(async () => {
      const S = window.__state;
      const det = { rows: S.rows.length, chars: S.rows.map(x => x.chars.length) };
      const row = S.rows[0];
      row.mode = 'replace';
      row.text = '更新歌词内容天地主权皆已交付主人';
      const cb = document.getElementById('cbBgWhite');
      const sample = () => {
        window.__render();
        const g = document.getElementById('cv').getContext('2d', { willReadFrequently: true });
        const midY = (row.y0 + row.y1) / 2 + (row.y1 - row.y0) * 0.06;
        return row.chars.map(c => {
          const x = Math.round(window.__slotCenter(c));
          const d = g.getImageData(x - 6, Math.round(midY) - 6, 13, 13).data;
          let mn = 255, sum = 0;
          for(let i = 0; i < d.length; i += 4){ if(d[i] < mn) mn = d[i]; sum += d[i]; }
          return [mn, sum];
        });
      };
      cb.checked = false; const off = sample();
      cb.checked = true;  const on  = sample();
      const bgOn = document.getElementById('cv').getContext('2d', { willReadFrequently: true })
                    .getImageData(40, 160, 1, 1).data[0];
      cb.checked = false;
      row.mode = 'keep'; row.text = '';
      return { det, off, on, bgOn, n: row.chars.length };
    });
    eq(JSON.stringify(r.det), JSON.stringify({rows:2, chars:[16,16]}), '灰底不影响检测（2 行 × 16 字位）');
    ok(r.on.every(v => v[0] < 100), `替换后 ${r.n} 个字位都有墨迹（新歌词画上去了）`);
    ok(JSON.stringify(r.off) === JSON.stringify(r.on), '新歌词与背景开关无关（逐点一致）');
    eq(r.bgOn, 255, '替换模式下背景同样被刷白');
  }

  console.log('\n=== 9. 关闭后完全还原 ===');
  {
    const r = await p.evaluate(async () => {
      const g = document.getElementById('cv').getContext('2d', { willReadFrequently: true });
      const cb = document.getElementById('cbBgWhite');
      const read = () => { const d = g.getImageData(40, 160, 1, 1).data; return [d[0], d[1], d[2]]; };
      cb.checked = false; window.__render(); const a = read();
      cb.checked = true;  window.__render(); const b = read();
      cb.checked = false; window.__render(); const c = read();
      return { a, b, c };
    });
    eq(JSON.stringify(r.a), JSON.stringify([200,200,200]), '初始为 200 灰');
    eq(JSON.stringify(r.b), JSON.stringify([255,255,255]), '开启后纯白');
    eq(JSON.stringify(r.c), JSON.stringify([200,200,200]), '关闭后精确还原（不是近似）');
  }

  console.log('\n=== 10. 导出 / 复制走同一条路 ===');
  {
    const r = await p.evaluate(() => new Promise(res => {
      document.getElementById('cbBgWhite').checked = true;
      window.__withCleanCanvas(blob => {
        const u = URL.createObjectURL(blob);
        const im = new Image();
        im.onload = () => {
          const c = document.createElement('canvas');
          c.width = im.width; c.height = im.height;
          const g = c.getContext('2d');
          g.drawImage(im, 0, 0);
          const d = g.getImageData(40, 160, 1, 1).data;
          res([d[0], d[1], d[2], d[3]]);
        };
        im.src = u;
      });
    }));
    eq(JSON.stringify(r), JSON.stringify([255,255,255,255]), '导出的 PNG 背景也是纯白');
    await p.evaluate(() => { document.getElementById('cbBgWhite').checked = false; window.__render(); });
  }

  console.log('\n=== 11. 识别报告 + 结果缓存 ===');
  {
    const r = await p.evaluate(async () => {
      const cb = document.getElementById('cbBgWhite');
      cb.checked = true; window.__render();
      window.__updateBgStat();
      const a = window.__bgBaseCanvas();
      const b2 = window.__bgBaseCanvas();
      const t = document.getElementById('pBgTol');
      t.value = '30'; t.dispatchEvent(new Event('input', { bubbles: true }));
      const c = window.__bgBaseCanvas();
      t.value = '14'; t.dispatchEvent(new Event('input', { bubbles: true }));
      return { cacheHit: a === b2, rebuilt: a !== c,
               px: window.__bgInfo.px, total: window.__bgInfo.total,
               stat: document.getElementById('bgStat').textContent,
               swBg: document.getElementById('bgSw').style.background,
               dim: document.getElementById('bgTolField').classList.contains('dim') };
    });
    ok(r.cacheHit, '参数不变时命中缓存（不重复全图扫描）');
    ok(r.rebuilt, '容差变化后重新构建');
    ok(r.px > 1000 && r.total === 996 * 300, `刷白像素 ${r.px} / ${r.total}`);
    ok(/#?[0-9A-F]{6}/i.test(r.stat), `报告含底色色值（${r.stat}）`);
    ok(/rgb/.test(r.swBg), `色样已上色（${r.swBg}）`);
    ok(!r.dim, '开启后容差字段不再淡出');
  }

  ok(errs.length === 0, '全程零 JS 错误' + (errs.length ? '：' + errs.slice(0, 3).join(' | ') : ''));

  console.log('\n==============================================');
  console.log(`通过 ${pass} / ${pass + fail}  ${fail === 0 ? '✅ 全部通过' : '❌ 有失败'}`);
  console.log('==============================================');
  await Promise.race([b.close(), new Promise(r => setTimeout(r, 3000))]);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
