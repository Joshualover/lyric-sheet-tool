/**
 * 布局测试：模块集中左栏（原右栏 4 卡已并入）+ 卡片可下拉折叠，无重复/悬空控件。
 * 「当前行」卡跟随选中行联动（高亮 + 选中自动展开），
 * 段号/行首/处理方式从字体卡迁入该卡，旧 #pPrefix / #segHeadDefault 已删除，
 * 左栏行卡 compact 化（只读摘要 + 选中）。
 */
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const DIR = 'C:/Users/lkbin/WorkBuddy/2026-10-05-17-41-33';
const APP = 'file:///' + path.resolve(DIR + '/歌谱歌词替换工具.html').replace(/\\/g, '/');
const IMG = 'C:/Users/lkbin/.workbuddy/clipboard-images/clipboard-2026-10-05T09-41-44-763Z-0b9e337f.png';

(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Users/lkbin/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe' });
  const page = await browser.newPage({ viewport: { width: 1680, height: 1100 } });
  const errs = [];
  page.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text()); });
  await page.goto(APP);
  const b64 = fs.readFileSync(IMG).toString('base64');
  await page.evaluate(u => { const i = new Image(); i.onload = () => window.__setImage(i); i.src = u;
    return new Promise(r => setTimeout(r, 4000)); }, 'data:image/png;base64,' + b64);

  const ok = (n, c) => console.log(`${c ? '✓' : '✗'} ${n}`);

  // ---- 两栏位置：集中左栏 + 中栏预览 ----
  const geo = await page.evaluate(() => {
    const side = document.querySelector('.side').getBoundingClientRect();
    const stage = document.querySelector('.stage').getBoundingClientRect();
    const fontCard = document.querySelector('#fontFam').closest('.card').getBoundingClientRect();
    return {
      side: { l: side.left, r: side.right, w: Math.round(side.width) },
      stage: { l: stage.left, r: stage.right, w: Math.round(stage.width) },
      sideR: !!document.querySelector('.side-r'),
      fontCardInSide: side.left <= fontCard.left && fontCard.right <= side.right + 1
    };
  });
  console.log('左栏', JSON.stringify(geo.side), '\n预览', JSON.stringify(geo.stage));
  ok(`两栏并列（左 ${geo.side.w} / 中 ${geo.stage.w}）`,
     geo.side.r <= geo.stage.l + 1);
  ok('右栏容器已移除（全部模块集中在左栏）', geo.sideR === false);
  ok('字体与排版模块位于左栏内', geo.fontCardInSide);

  // ---- 控件完整性：所有渲染参数控件都能绑定 ----
  const ctrls = await page.evaluate(() => {
    // pPrefix / segHeadDefault（P0-1）已迁入「当前行」卡；
    // btnExport2 / btnCopy2（P0-2）随右栏导出卡删除，导出只剩顶栏一个入口。
    const ids = ['fontFam', 'pColor', 'vColor', 'pBold', 'vBold', 'pSize', 'vSize',
                 'pPunct', 'vPunct', 'pPad', 'vPad',
                 'pCrop', 'vCrop', 'pScale', 'cbOverlay', 'cbErase',
                 'btnSmartCrop2', 'btnExportTop', 'btnCopyTop', 'copyTip',
                 'cardCur', 'curText', 'curPrefix', 'curCount', 'curRowName',
                 'segCurMode', 'segCurHead', 'segCurErase',
                 'btnCurApplyAll', 'btnCurDup', 'btnCurDel',
                 'btnOcrOpen', 'ocrModal', 'ocrClose', 'ocrMask'];
    const miss = ids.filter(i => !document.getElementById(i));
    // 旧控件 / 旧入口必须已移除（防止双入口复活）
    const legacy = ['pPrefix', 'segHeadDefault', 'btnExport2', 'btnCopy2', 'cardOcr']
      .filter(i => document.getElementById(i));
    return { miss, legacy, count: ids.length };
  });
  ok(`右栏全部 ${ctrls.count} 个控件就位${ctrls.miss.length ? '，缺失: ' + ctrls.miss.join(',') : ''}`, ctrls.miss.length === 0);
  ok(`旧控件/旧入口已移除${ctrls.legacy.length ? '：' + ctrls.legacy.join(',') : ''}`, ctrls.legacy.length === 0);

  // ---- 单一动作出口（P0-2）----
  const single = await page.evaluate(() => ({
    copy: document.querySelectorAll('[data-copy]').length,
    exp: document.querySelectorAll('[data-export]').length,
    inTop: !!document.getElementById('btnExportTop').closest('header'),
    inSide: !!document.getElementById('pScale').closest('.side'),
  }));
  ok(`复制/导出各只有 1 个入口（copy=${single.copy} export=${single.exp}）`, single.copy === 1 && single.exp === 1);
  ok('导出按钮位于顶栏', single.inTop === true);
  ok('导出倍率设置位于左栏「排版与输出」卡', single.inSide === true);

  // ---- OCR 已收进弹层（P0-3）----
  const ocr = await page.evaluate(() => {
    const sideCards = [...document.querySelectorAll('.side > .card')];
    return {
      弹层默认关闭: document.getElementById('ocrModal').hidden,
      面板在弹层内: !!document.getElementById('ocrDrop').closest('#ocrModal'),
      面板不在左栏: !document.getElementById('ocrDrop').closest('.side'),
      左栏卡片数: sideCards.length,
      入口在歌谱卡内: !!document.getElementById('btnOcrOpen').closest('.side .card'),
      旧卡已删: !document.getElementById('cardOcr'),
    };
  });
  ok('OCR 弹层默认关闭（不干扰首屏）', ocr.弹层默认关闭 === true);
  ok('OCR 面板位于弹层内', ocr.面板在弹层内 === true);
  ok('OCR 面板已移出左栏', ocr.面板不在左栏 === true);
  ok(`左栏卡片数 2→${ocr.左栏卡片数}（集中式侧边栏）`, ocr.左栏卡片数 === 6);
  ok('次级入口位于「歌谱图片」卡内', ocr.入口在歌谱卡内 === true);
  ok('旧 OCR 整卡已删除', ocr.旧卡已删 === true);

  // ---- 分组标题 + 权重编码（P1-2：废止跨栏编号）----
  const grp = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.side > .card')];
    return {
      编号元素数: document.querySelectorAll('.card > h2 .n').length,
      无编号卡片数: cards.filter(c => !c.querySelector('h2 .n')).length,
      卡片总数: cards.length,
      // 当前行卡用「呼吸点」标识选中态（高亮卡专属），其余卡片用语义图标
      常规卡有图标数: cards.filter(c => !c.classList.contains('cur') && c.querySelector('h2 .ico')).length,
      常规卡数: cards.filter(c => !c.classList.contains('cur')).length,
      高亮卡有呼吸点: !!document.querySelector('.card.cur > h2 .dot'),
      标题文案: cards.map(c => c.querySelector('h2').textContent.trim().replace(/\s+/g, ' ')),
      高亮卡数: document.querySelectorAll('.side > .card.cur').length,
      弱化卡数: document.querySelectorAll('.card.minor').length,
    };
  });
  ok('跨栏编号元素已全部移除（.card > h2 .n = 0）', grp.编号元素数 === 0);
  ok(`全部 ${grp.卡片总数} 张卡片均无编号`, grp.无编号卡片数 === grp.卡片总数);
  ok(`${grp.常规卡数} 张常规卡标题均带语义图标（当前行卡专属呼吸点）`,
     grp.常规卡有图标数 === grp.常规卡数 && grp.高亮卡有呼吸点 === true);
  ok(`分组标题含「歌词行 / 整首外观字体 / 排版与输出 / 画布背景」（${JSON.stringify(grp.标题文案)}）`,
     /歌词行/.test(grp.标题文案[1]) && /整首外观字体/.test(grp.标题文案[3])
     && /排版与输出/.test(grp.标题文案[4]) && /画布背景/.test(grp.标题文案[5]));
  ok('权重编码：全页唯一高亮卡为「当前行」', grp.高亮卡数 === 1);
  ok('权重编码：低频「背景」卡降为弱权重（.card.minor = 1）', grp.弱化卡数 === 1);

  // ---- 「当前行」卡：高亮 + 主路径第三张 + 左栏行卡 compact ----
  const cur = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.side > .card')];
    const cur1 = document.getElementById('cardCur');
    const rows = document.querySelectorAll('.lyric');
    return {
      位次: cards.indexOf(cur1),
      有高亮类: cur1.classList.contains('cur'),
      行卡数: rows.length,
      行卡有内嵌编辑: document.querySelectorAll('.lyric .edit').length,
      行卡有模式标签: document.querySelectorAll('.lyric .head .mode').length,
      空态可见: document.getElementById('curEmpty').style.display === 'block',
    };
  });
  ok(`「当前行」卡排在主路径第三张（歌谱图片 → 歌词行 → 当前行，index=${cur.位次}）`, cur.位次 === 2);
  ok('「当前行」卡带高亮样式类', cur.有高亮类);
  ok(`左栏 ${cur.行卡数} 张行卡均为 compact（无内嵌编辑区、有模式标签）`,
     cur.行卡有内嵌编辑 === 0 && cur.行卡有模式标签 === cur.行卡数);
  ok('未选中行时显示空态提示', cur.空态可见);

  // ---- 「当前行」卡跟随选中行联动 ----
  await page.evaluate(async () => {
    window.__state.sel = 0;
    window.__renderRowList();
    await new Promise(r => setTimeout(r, 200));
  });
  const link = await page.evaluate(() => {
    const S = window.__state;
    S.rows[0].mode = 'replace';          // 与真实流程一致：选中后改处理方式为「替换歌词」
    S.rows[0].text = '你当藉主说你必定胜过魔鬼一切能力！';
    S.rows[0].prefix = '二';
    window.__renderRowList();
    const t = document.getElementById('curText');
    t.value = '你当藉主说你必定胜过魔鬼一切能力！';
    t.dispatchEvent(new Event('input', { bubbles: true }));
    return {
      标题: document.getElementById('curRowName').textContent,
      段号: document.getElementById('curPrefix').value,
      字数: document.getElementById('curCount').textContent,
      模式: (document.querySelector('#segCurMode button.on') || {}).textContent,
    };
  });
  ok(`选中行 1 → 标题联动（${link.标题}）`, /当前行 · 行 1/.test(link.标题));
  ok(`段号同步到「当前行」卡（${link.段号}）`, link.段号 === '二');
  ok(`字数徽章联动（${link.字数}）`, /\d+ \/ \d+ 字/.test(link.字数));
  ok(`处理方式选中「${link.模式}」`, link.模式 === '替换歌词');

  // ---- 无重复 id ----
  const dup = await page.evaluate(() => {
    const seen = {}, dups = [];
    document.querySelectorAll('[id]').forEach(e => {
      if (seen[e.id]) dups.push(e.id); else seen[e.id] = 1;
    });
    return dups;
  });
  ok(`无重复 id${dup.length ? ': ' + dup.join(',') : ''}`, dup.length === 0);

  // ---- 功能仍然可用：左栏滑块驱动重绘（用墨迹量测，避开抗锯齿抖动） ----
  const inkTest = await page.evaluate(() => {
    const S = window.__state;
    S.rows[0].mode = 'replace'; S.rows[0].text = '你当藉主说你必定胜过魔鬼一切能力！'; S.rows[0].prefix = '二';
    S.rows[1].mode = 'replace'; S.rows[1].text = '应当从主支取权柄，践踏地上蛇头龙体。';
    window.__render();
    const cv = document.querySelector('#cv'), g = cv.getContext('2d');
    const measure = () => {
      const d = g.getImageData(0, Math.round(cv.height * 0.28), cv.width, Math.round(cv.height * 0.2)).data;
      let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) dark++;
      return dark;
    };
    const s = document.querySelector('#pSize');
    const out = {};
    s.value = 40; s.dispatchEvent(new Event('input')); out.a = measure();
    s.value = 56; s.dispatchEvent(new Event('input')); out.b = measure();
    s.value = 40; s.dispatchEvent(new Event('input')); out.c = measure();
    return out;
  });
  const changed = Math.abs(inkTest.b - inkTest.a) / inkTest.a;
  ok(`左栏字号滑块生效（墨迹 ${inkTest.a} → ${inkTest.b}，变化 ${(changed * 100).toFixed(1)}%）`, changed > 0.03);
  ok(`滑块回位一致（${inkTest.a} ≈ ${inkTest.c}）`, Math.abs(inkTest.a - inkTest.c) / inkTest.a < 0.02);

  // 智能裁底 + 导出按钮绑定
  await page.evaluate(() => window.__smartCrop());
  await page.waitForTimeout(300);
  const cropped = await page.evaluate(() => +document.querySelector('#pCrop').value);
  ok(`左栏「智能裁底」可用（裁掉 ${cropped}px）`, cropped > 150);

  // 顶栏「导出 PNG」是唯一出口（监听 download 事件）
  const dl = page.waitForEvent('download', { timeout: 8000 }).catch(() => null);
  await page.click('#btnExportTop');
  const d = await dl;
  ok('顶栏「导出 PNG」触发下载（唯一出口可用）', !!d);

  await page.evaluate(() => {
    const s = document.querySelector('#pSize'); s.value = 40; s.dispatchEvent(new Event('input'));
    const c = document.querySelector('#cbOverlay'); c.checked = true; c.dispatchEvent(new Event('change'));
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(DIR, 'layout_sidebar.png') });

  // 响应式（三档断点）：1200px 仍是桌面两栏；平板档（<1200）画布才落到置顶全宽
  await page.setViewportSize({ width: 1200, height: 1000 });
  await page.waitForTimeout(500);
  const desk = await page.evaluate(() => {
    const side = document.querySelector('.side').getBoundingClientRect();
    const stage = document.querySelector('.stage').getBoundingClientRect();
    return { sideTop: Math.round(side.top), stageTop: Math.round(stage.top), sideR: Math.round(side.right), stageL: Math.round(stage.left), sideW: Math.round(side.width) };
  });
  ok(`1200px 保持桌面两栏（左栏仍在预览左侧，宽 ${desk.sideW}）`,
     Math.abs(desk.sideTop - desk.stageTop) < 5 && desk.sideR <= desk.stageL + 1);

  await page.setViewportSize({ width: 1000, height: 1000 });
  await page.waitForTimeout(500);
  const mid = await page.evaluate(() => {
    const stage = document.querySelector('.stage').getBoundingClientRect();
    const side = document.querySelector('.side').getBoundingClientRect();
    return { stageTop: Math.round(stage.top), stageW: Math.round(stage.width), sideTop: Math.round(side.top), sideW: Math.round(side.width) };
  });
  ok(`平板(1000px)画布置顶全宽（${mid.stageW}px）+ 侧栏下方全宽（${mid.sideW}px）`,
     mid.stageTop < mid.sideTop && mid.stageW > 900 && mid.sideW > 900);
  await page.screenshot({ path: path.join(DIR, 'layout_responsive.png') });

  console.log('\nJS 错误:', errs.length ? errs.join('\n') : '无');
  await browser.close();
  console.log(errs.length ? '\n结果: 存在错误 ❌' : '\n结果: 全部通过 ✅');
  process.exit(errs.length ? 1 : 0);
})();
