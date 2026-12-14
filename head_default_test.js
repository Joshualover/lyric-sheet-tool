/**
 * 行首标记默认擦除专项测试
 * 需求：「歌词擦除的时候段号也要擦除」—— 不该要求先填段号才擦。
 * 验证：
 *   1. 默认（不填段号、内部默认=一起擦除）→ 行首段号/副歌标记都进入擦除集合
 *   2. 仅擦除模式下，行首区域残留墨迹为 0
 *   3. 整首保留：当前行设「保留」→「应用到所有行」→ 全部行首标记保留
 *   4. 行内三态 / 徽章点击可覆盖默认
 *   5. 优先级：行内 off/on > 内部默认
 *   6. 副歌标记仍能一键保留（这是唯一需要例外的情况）
 * 注：UI 重设计 P0-1 起，全局行首开关从字体卡移除，批量改写走
 *     「当前行」卡的 #segCurHead 三态 + #btnCurApplyAll。
 */
const { chromium } = require('playwright');
const path = require('path');
const FILE = 'file:///' + path.resolve(__dirname, '歌谱歌词替换工具.html').replace(/\\/g, '/');
const EXE = 'C:/Users/lkbin/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';

let pass = 0, fail = 0;
// 注意参数顺序：本文件历史调用写成 ok(说明, 条件)，与定义 ok(条件, 说明) 相反，
// 导致条件永远是「非空字符串 = 真」→ 断言全部假通过，形同虚设。
// 这里按「第二参是不是布尔值」自动判别，两种顺序都真正生效。
const ok = (a, b) => {
  const c = (typeof b === 'boolean') ? b : a;
  const m = (typeof b === 'boolean') ? a : b;
  c ? (pass++, console.log('  ok   ' + m)) : (fail++, console.log('  FAIL ' + m));
};
const eq = (a, b, m) => ok(a === b, `${m}  (期望 ${b}，实际 ${a})`);

(async () => {
  const b = await chromium.launch({ executablePath: EXE });
  const p = await b.newPage({ viewport: { width: 1500, height: 950 } });
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await p.goto(FILE);
  await p.waitForFunction(() => !!window.__state);

  // 造图：行1 段号「一」，行2 副歌标记「副」
  const url = await p.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 996; c.height = 400;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 996, 400);
    g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '30px "SimHei"';
    const x1 = [90,150,193,237,283,320,360,400,432,470,520,570,620,670,720,790,840,890];
    [5,3,3,3,4,3,2,1,2,3,5,6,7,1,2,7,6,5].forEach((n,k)=>g.fillText(n, x1[k], 45));
    g.font = '34px "SimHei"'; g.textAlign = 'left';
    g.fillText('一', 20, 112);                      // 段号：一（w=30 h=3）
    g.textAlign = 'center';
    '天地所有权柄都已赐给复活基督'.split('').forEach((ch,k)=>g.fillText(ch, x1[k], 112));
    const x2 = [110,170,230,290,350,410,470,530,590];
    g.font = '18px "SimHei"'; g.textAlign = 'left';
    g.fillText('副', 20, 292);                      // 副歌标记：副（w=16 h=17）
    g.font = '34px "SimHei"'; g.textAlign = 'center';
    '耶稣基督是主耶稣'.split('').forEach((ch,k)=>g.fillText(ch, x2[k], 292));
    return c.toDataURL('image/png');
  });
  await p.evaluate(u => window.__setImage(u), url);
  await p.waitForTimeout(800);

  console.log('\n=== 1. 默认：不填段号也擦除段号（核心需求）===');
  {
    const r = await p.evaluate(() => {
      const S = window.__state;
      S.sel = 0;
      window.__renderRowList();
      return {
        行数: S.rows.length,
        headDefault: S.headDefault,
        段号框: document.getElementById('curPrefix').value,
        各行: S.rows.map((row,i) => {
          const pl = window.__erasePlan(row);
          return { i, prefix: row.prefix, headMode: row.headMode,
                   head: (pl.headErased||[]).length, keep: pl.keep.length };
        })
      };
    });
    eq(r.headDefault, 'on', '内部默认为「一起擦除」');
    eq(r.段号框, '', '「当前行」卡段号框默认为空（不必先填）');
    ok(`行1 段号在未填段号时即被擦除（headErased=${r.各行[0].head}）`, r.各行[0].head >= 1);
    ok(`行1 无残留 keep（${r.各行[0].keep}）`, r.各行[0].keep === 0);
    ok(`行2 副歌标记默认也擦除（headErased=${r.各行[1].head}）`, r.各行[1].head >= 1);
  }

  console.log('\n=== 2. 仅擦除模式：行首残留墨迹为 0 ===');
  {
    const r = await p.evaluate(async () => {
      const S = window.__state;
      const d = document.getElementById('pScale');
      const old = d.value; d.value = '1'; d.dispatchEvent(new Event('change',{bubbles:true}));
      const out = [];
      for(const row of S.rows){
        row.mode = 'erase'; row.text = ''; row.prefix = ''; row.headMode = 'auto';
      }
      const ov = document.getElementById('cbOverlay');
      const oldOv = ov.checked; ov.checked = false;
      window.__render();
      await new Promise(x=>setTimeout(x,250));
      const cv = document.getElementById('cv');
      const g = cv.getContext('2d',{willReadFrequently:true});
      for(const row of S.rows){
        const dd = g.getImageData(0, row.y0, 70, row.y1-row.y0).data;
        let dark=0;
        for(let i=0;i<dd.length;i+=4) if(dd[i]<128) dark++;
        out.push(dark);
      }
      ov.checked = oldOv; d.value = old; d.dispatchEvent(new Event('change',{bubbles:true}));
      return out;
    });
    ok(`两行行首残留墨迹均为0（实际 ${JSON.stringify(r)}）`, r.every(v => v === 0));
  }

  console.log('\n=== 3. 整首保留：当前行设「保留」→ 应用到所有行 → 都保留 ===');
  {
    const r = await p.evaluate(async () => {
      const S = window.__state;
      S.sel = 0;
      window.__renderRowList();
      await new Promise(x=>setTimeout(x,150));
      document.querySelector('#segCurHead button[data-h="off"]').click();
      await new Promise(x=>setTimeout(x,200));
      const 当前行headMode = S.rows[0].headMode;
      document.getElementById('btnCurApplyAll').click();
      await new Promise(x=>setTimeout(x,250));
      return {
        当前行headMode,
        各行: S.rows.map(row => {
          const pl = window.__erasePlan(row);
          return { head:(pl.headErased||[]).length, keep: pl.keep.length };
        })
      };
    });
    eq(r.当前行headMode, 'off', '当前行已切为 off');
    ok(`应用到所有行后各行均保留（${JSON.stringify(r.各行)}）`, r.各行.every(x => x.head === 0 && x.keep >= 1));
  }

  console.log('\n=== 4. 整首擦除：当前行设「擦除」→ 应用到所有行 ===');
  {
    const r = await p.evaluate(async () => {
      const S = window.__state;
      document.querySelector('#segCurHead button[data-h="on"]').click();
      await new Promise(x=>setTimeout(x,200));
      document.getElementById('btnCurApplyAll').click();
      await new Promise(x=>setTimeout(x,250));
      return {
        headModes: S.rows.map(row => row.headMode),
        各行: S.rows.map(row => (window.__erasePlan(row).headErased||[]).length),
      };
    });
    ok(`切回后各行又擦除（headModes=${JSON.stringify(r.headModes)}，headErased=${JSON.stringify(r.各行)}）`,
      r.各行.every(v => v >= 1));
  }

  console.log('\n=== 5. 优先级：行内 off/on 高于内部默认（state.headDefault） ===');
  {
    const r = await p.evaluate(() => {
      const S = window.__state, out = {};
      // 默认=on，行内显式 off → 应保留
      S.rows[0].headMode = 'off';
      out.行内off = { head:(window.__erasePlan(S.rows[0]).headErased||[]).length };
      // 默认=on，行内显式 on → 应擦
      S.rows[0].headMode = 'on';
      out.行内on = { head:(window.__erasePlan(S.rows[0]).headErased||[]).length };
      // 默认=off，行内显式 on → 仍应擦（行内优先级更高）
      S.headDefault = 'off';
      out.默认off行内on = { head:(window.__erasePlan(S.rows[0]).headErased||[]).length };
      // 默认=off，行内 auto → 应保留
      S.rows[0].headMode = 'auto';
      out.默认off行内auto = { head:(window.__erasePlan(S.rows[0]).headErased||[]).length };
      S.headDefault = 'on'; S.rows[0].headMode = 'auto';
      return out;
    });
    eq(r.行内off.head, 0, '行内「保留」压过默认');
    ok('行内「擦除」生效', r.行内on.head >= 1);
    ok('行内「擦除」压过默认「保留」', r.默认off行内on.head >= 1);
    eq(r.默认off行内auto.head, 0, '行内「默认」跟随内部默认');
  }

  console.log('\n=== 6. 副歌标记可一键保留（唯一例外场景）===');
  {
    const r = await p.evaluate(async () => {
      window.__state.sel = -1;
      window.__renderRowList();
      await new Promise(x=>setTimeout(x,150));
      const mk = document.querySelector('.lyric[data-i="1"] .head .mk.clickable');
      if(!mk) return { none:true };
      const before = mk.textContent.trim();
      mk.click();                       // 保留 → 擦除
      await new Promise(x=>setTimeout(x,200));
      const after1 = window.__state.rows[1].headMode;
      const mk2 = document.querySelector('.lyric[data-i="1"] .head .mk.clickable');
      mk2.click();                      // 再点回来
      await new Promise(x=>setTimeout(x,200));
      const after2 = window.__state.rows[1].headMode;
      return { before, after1, after2,
               final: (window.__erasePlan(window.__state.rows[1]).headErased||[]).length };
    });
    ok(`行2 徽章初始为「${r.before}」`, /已擦行首/.test(r.before || ''));
    eq(r.after1, 'off', '点一下→ 保留');
    eq(r.after2, 'on', '再点一下 → 擦除');
    ok('副歌标记行恢复为擦除态', r.final >= 1);
  }

  console.log('\n=== 7. 填了新段号：新旧不重叠且落位正确 ===');
  {
    const r = await p.evaluate(async () => {
      const S = window.__state;
      S.rows[0].headMode = 'auto';
      S.sel = 0;
      window.__renderRowList();
      await new Promise(x=>setTimeout(x,150));
      const g = document.getElementById('curPrefix');       // 「当前行」卡的段号框
      g.value = '二'; g.dispatchEvent(new Event('input',{bubbles:true}));
      await new Promise(x=>setTimeout(x,250));
      S.rows[0].mode = 'replace';
      S.rows[0].text = '更新歌词内容天地主权皆已交付主';
      window.__render();
      await new Promise(x=>setTimeout(x,200));
      const pl = window.__erasePlan(S.rows[0]);
      return { prefix: S.rows[0].prefix, head:(pl.headErased||[]).length,
               原位: (pl.headErased||[]).map(k=>[k.x0,k.x1]) };
    });
    eq(r.prefix, '二', '段号已写到当前行');
    ok(`原段号仍在擦除集合（${JSON.stringify(r.原位)}）`, r.head >= 1);
  }

  console.log('\n=== 8. 「当前行」卡 UI 状态（P0-1 迁移后）===');
  {
    const r = await p.evaluate(() => {
      const btns = [...document.querySelectorAll('#segCurHead button')];
      return {
        文案: btns.map(b=>b.textContent.trim()),
        选中: (document.querySelector('#segCurHead button.on')||{}).textContent,
        旧全局开关: !!document.getElementById('segHeadDefault'),
        旧段号框: !!document.getElementById('pPrefix'),
        标题: document.getElementById('curRowName').textContent,
      };
    });
    eq(r.文案.length, 3, '行首三态有 3 档');
    ok(`文案为 ${JSON.stringify(r.文案)}`,
      JSON.stringify(r.文案) === JSON.stringify(['默认','擦除','保留']));
    ok(`当前行态选中「${r.选中}」`, ['默认','擦除','保留'].includes(r.选中));
    ok('旧全局行首开关已移除', r.旧全局开关 === false);
    ok('旧全局段号框已移除', r.旧段号框 === false);
    ok(`「当前行」卡标题跟随选中行（${r.标题}）`, /当前行 · 行 \d+/.test(r.标题));
  }

  ok('\n全程零 JS 错误' + (errs.length ? '：' + errs.slice(0,3).join(' | ') : ''), errs.length === 0);

  console.log('\n==============================================');
  console.log(`通过 ${pass} / ${pass+fail}  ${fail===0 ? '✅ 全部通过' : '❌ 有失败'}`);
  console.log('==============================================');
  await Promise.race([b.close(), new Promise(r => setTimeout(r, 3000))]);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });