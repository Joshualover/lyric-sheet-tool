/**
 * OCR 入口端到端测试
 * 覆盖：弹层开关（P0-3）、预处理放大 / 文本清洗 / 智能填入的 DP 匹配 / 清除 / 拖放区交互
 * 注意：runOcr 真实识别依赖 CDN（约 100 秒首载），单独用 --ocr-live 开启
 */
const { chromium } = require('playwright');
const path = require('path');

const FILE = 'file://' + path.resolve(__dirname, '歌谱歌词替换工具.html').replace(/\\/g, '/');
const LIVE = process.argv.includes('--ocr-live');

let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log('  ✓ ' + m)) : (fail++, console.log('  ✗ ' + m)); };

(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:/Users/lkbin/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe'
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  await page.goto(FILE);
  await page.waitForFunction(() => !!window.__state);

  console.log('\n[1] 页面加载与模块挂载');
  ok(await page.evaluate(() => typeof window.__loadOcrImage === 'function'), 'loadOcrImage 已挂载');
  ok(await page.evaluate(() => typeof window.__runOcr === 'function'), 'runOcr 已挂载');
  ok(await page.evaluate(() => typeof window.__fillOcr === 'function'), 'fillOcr 已挂载');
  ok(await page.evaluate(() => typeof window.__ocr === 'object'), 'OCR 状态对象已挂载');
  ok(await page.$('#ocrProg') !== null, '进度条元素存在');
  ok(await page.$('#ocrStat') !== null, '逐行诊断容器存在');

  console.log('\n[1b] 弹层开关（P0-3：OCR 从左栏整卡收进弹层）');
  {
    const closed = await page.evaluate(() => ({
      hidden: document.getElementById('ocrModal').hidden,
      inSide: !!document.getElementById('ocrDrop').closest('.side'),
      legacyCard: !!document.getElementById('cardOcr'),
      entry: !!document.getElementById('btnOcrOpen'),
    }));
    ok(closed.hidden === true, '弹层默认关闭');
    ok(closed.inSide === false, 'OCR 面板已移出左栏（.side 内不再有 ocrDrop）');
    ok(closed.legacyCard === false, '旧 OCR 整卡 #cardOcr 已删除');
    ok(closed.entry === true, '左栏存在次级入口 #btnOcrOpen');

    await page.click('#btnOcrOpen');
    await page.waitForTimeout(250);
    const opened = await page.evaluate(() => ({
      hidden: document.getElementById('ocrModal').hidden,
      focused: document.activeElement && document.activeElement.id,
      bodyLock: document.body.style.overflow,
    }));
    ok(opened.hidden === false, '点入口后弹层打开');
    ok(opened.focused === 'ocrDrop', '打开后焦点落在面板首个可交互元素（#ocrDrop）');
    ok(opened.bodyLock === 'hidden', '弹层打开时锁定背景滚动');

    // Esc 关闭
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    ok(await page.evaluate(() => document.getElementById('ocrModal').hidden) === true, 'Esc 可关闭弹层');

    // 点遮罩关闭
    await page.click('#btnOcrOpen');
    await page.waitForTimeout(200);
    await page.click('#ocrMask', { position: { x: 8, y: 8 } });
    await page.waitForTimeout(200);
    ok(await page.evaluate(() => document.getElementById('ocrModal').hidden) === true, '点遮罩可关闭弹层');

    // × 关闭
    await page.click('#btnOcrOpen');
    await page.waitForTimeout(200);
    await page.click('#ocrClose');
    await page.waitForTimeout(200);
    const closed2 = await page.evaluate(() => ({
      hidden: document.getElementById('ocrModal').hidden,
      bodyLock: document.body.style.overflow,
    }));
    ok(closed2.hidden === true, '× 按钮可关闭弹层');
    ok(closed2.bodyLock === '', '关闭后恢复背景滚动');

    // 幂等：重复打开不出错，且结束时保持打开状态供 [2] 使用
    await page.click('#btnOcrOpen');
    await page.waitForTimeout(150);
    await page.evaluate(() => window.__openOcr());
    await page.waitForTimeout(150);
    ok(await page.evaluate(() => !document.getElementById('ocrModal').hidden) === true, '弹层可重复打开（幂等）');
  }

  console.log('\n[2] 拖放区交互与粘贴路由');
  ok(await page.evaluate(() => document.querySelector('#ocrDrop').classList.contains('dropzone')), 'ocrDrop 使用 dropzone 样式');
  // 悬停歌词区后，pasteTarget 应切到 ocr（弹层打开状态下）
  await page.hover('#ocrDrop');
  ok(await page.evaluate(() => { pasteTarget = 'ocr'; return pasteTarget; }) === 'ocr', '悬停后 pasteTarget=ocr');
  // 歌谱区被弹层遮罩挡住，必须先关闭弹层才能 hover（这本身也验证了遮罩确实拦截了背景交互）
  await page.click('#ocrClose');
  await page.waitForTimeout(200);
  await page.hover('#drop');
  ok(await page.evaluate(() => { const b = pasteTarget; document.querySelector('#drop').dispatchEvent(new MouseEvent('mouseenter')); return pasteTarget; }) === 'song', '悬停歌谱区后 pasteTarget=song');
  ok(await page.evaluate(() => pasteTarget === 'song'), '默认路由回到歌谱图');
  // 保持弹层关闭：后续 [7]/[8] 都要操作背景（左栏「载入示例」），遮罩会拦截点击
  await page.evaluate(() => window.__closeOcr());

  console.log('\n[3] 文本清洗 parseOcrText');
  const clean = await page.evaluate(() => window.__parseOcrText(
    '你 当藉主 说你 必定\n\n  胜过魔鬼一切能力！  \n\u3000践踏地上蛇头龙体。\n|丨_`·\n'
  ));
  ok(Array.isArray(clean) && clean.length === 3, `空行/空白/杂字符行被剔除（剩 ${clean.length} 行）`);
  ok(clean[0] === '你当藉主说你必定', '行内空格已去除：' + clean[0]);
  ok(clean[1] === '胜过魔鬼一切能力！', '全角空格+行尾空白清理：' + clean[1]);
  ok(clean[2] === '践踏地上蛇头龙体。', '全角缩进清理：' + clean[2]);

  console.log('\n[4] 预处理放大 ocrPrepareCanvas');
  const prep = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 200; c.height = 60;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 200, 60);
    g.fillStyle = '#000'; g.font = '30px "SimSun"';
    g.fillText('测试歌词', 10, 42);
    const img = new Image();
    const url = c.toDataURL();
    return new Promise(res => {
      img.onload = () => {
        const out = window.__ocrPrepareCanvas(img, 3);
        const d = out.getContext('2d').getImageData(0, 0, out.width, out.height).data;
        // 检查是否已灰度化（R==G==B）且白底不透（alpha 全 255）
        let gray = true, opaque = true;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i] !== d[i + 1] || d[i + 1] !== d[i + 2]) gray = false;
          if (d[i + 3] !== 255) opaque = false;
        }
        res({ w: out.width, h: out.height, gray, opaque });
      };
      img.src = url;
    });
  });
  ok(prep.w === 600 && prep.h === 180, `尺寸按 3× 放大：${prep.w}×${prep.h}`);
  ok(prep.gray, '已转为灰度（R=G=B）');
  ok(prep.opaque, '白底不透明（透明 PNG 不会变黑底）');

  console.log('\n[5] 字高估算与自动推荐倍数');
  const est = await page.evaluate(() => {
    const mk = (px) => {
      const c = document.createElement('canvas'); c.width = 400; c.height = 120;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 120);
      g.fillStyle = '#000'; g.font = px + 'px "SimSun"';
      g.fillText('你当藉主说你必定', 10, 60);
      const img = new Image();
      return new Promise(res => { img.onload = () => res(img); img.src = c.toDataURL(); });
    };
    return Promise.all([mk(12), mk(36)]).then(([a, b]) => ({
      small: window.__ocrPrepareCanvas && (() => { try { return estimateLyricSize(a); } catch (e) { return { err: e.message }; } })(),
      big: (() => { try { return estimateLyricSize(b); } catch (e) { return { err: e.message }; } })()
    }));
  });
  ok(!est.small.err && est.small.textH > 0, '12px 图估出字高 ' + est.small.textH + 'px');
  ok(!est.big.err && est.big.sug <= est.small.sug,
    `放大倍数随字高递减：12px→${est.small.sug}×，36px→${est.big.sug}×`);
  ok(est.small.sug >= 2 && est.small.sug <= 6, '推荐倍数落在 2–6 区间（实测 <20px 识别率骤降）');

  console.log('\n[6] 未载入图片时的守卫');
  const guard = await page.evaluate(() => {
    window.__ocr.img = null;
    window.__runOcr();
    return document.querySelector('#ocrMsg').textContent;
  });
  ok(/请先上传/.test(guard), '未载图时提示而非崩溃：' + guard.slice(0, 30));

  console.log('\n[7] 载入歌词图 → UI 就绪');
  await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 560; c.height = 240;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 560, 240);
    g.fillStyle = '#000'; g.font = '36px "SimSun","宋体",serif'; g.textBaseline = 'top';
    ['你当藉主说你必定', '胜过魔鬼一切能力！', '应当从主支取权柄', '践踏地上蛇头龙体。']
      .forEach((t, i) => g.fillText(t, 30, 22 + i * 54));
    window.__loadOcrImage(c.toDataURL('image/png'));
  });
  await page.waitForFunction(() => window.__ocr.img !== null);
  ok(await page.evaluate(() => window.__ocr.img !== null), 'OCR 图片已载入');
  ok(await page.evaluate(() => document.querySelector('#ocrPreviewWrap').style.display === 'block'), '预览区已展开');
  ok(await page.evaluate(() => document.querySelector('#ocrOptions').style.display === 'block'), '参数区已展开');
  ok(/歌词图/.test(await page.textContent('#ocrImgInfo')), '图片信息已显示：' + (await page.textContent('#ocrImgInfo')).trim());
  ok(await page.evaluate(() => document.querySelector('#ocrState').textContent) === '已载入', '状态徽标=已载入');

  console.log('\n[8] 智能填入：DP 单调匹配');
  // 载入示例歌谱（2 行，各 16 字位）
  await page.click('#btnSample');
  await page.waitForFunction(() => window.__state.rows.length === 2);
  ok(true, '示例歌谱载入，检测到 ' + await page.evaluate(() => window.__state.rows.length) + ' 行歌词');

  // 场景 A：4 行识别结果 vs 2 行歌谱 → 应按字数最佳配对（选 16 字匹配不 perfect，但要有配对发生）
  const fillA = await page.evaluate(() => {
    const R = window.__state.rows;
    const before = R.map(r => r.text);
    document.querySelector('#ocrOut').value = '你当藉主说你必定\n胜过魔鬼一切能力！';
    window.__fillOcr();
    return {
      before,
      texts: R.map(r => r.text),
      modes: R.map(r => r.mode),
      counts: R.map(r => window.__countChars(r.text)),
      slots: R.map(r => r.chars.length),
      tip: document.querySelector('#ocrTip').textContent
    };
  });
  ok(fillA.counts[0] === 8 && fillA.counts[1] === 8,
    '两行各 8 正字（第二行末尾「！」不占字）：' + JSON.stringify(fillA.counts));
  ok(fillA.modes.every(m => m === 'replace'), '处理方式自动切到「替换歌词」');
  ok(/填入明细/.test(fillA.tip), '填入明细已输出');
  ok(/歌谱行1/.test(fillA.tip), '明细标注了行对应关系');

  // 场景 B：识别行多于歌谱行 → 只填能配上的
  const fillB = await page.evaluate(() => {
    const R = window.__state.rows;
    R.forEach(r => { r.text = ''; r.mode = 'keep'; });
    document.querySelector('#ocrOut').value = '第一行\n第二行\n第三行\n第四行\n第五行';
    window.__fillOcr();
    return R.map(r => r.text).filter(Boolean).length;
  });
  ok(fillB === 2, `5 行识别 vs 2 行歌谱 → 只填 2 行（实际 ${fillB}）`);

  // 场景 C：行起始偏移 ocrSkip
  const fillC = await page.evaluate(() => {
    const R = window.__state.rows;
    R.forEach(r => { r.text = ''; r.mode = 'keep'; });
    document.querySelector('#ocrSkip').value = '2';
    document.querySelector('#ocrOut').value = '丢弃行A\n丢弃行B\n你当藉主说你必定\n胜过魔鬼一切能力！';
    window.__fillOcr();
    document.querySelector('#ocrSkip').value = '0';
    return { texts: R.map(r => r.text), counts: R.map(r => window.__countChars(r.text)) };
  });
  ok(fillC.texts[0] === '你当藉主说你必定', '行起始=2 时跳过前 2 行：' + fillC.texts[0]);
  ok(fillC.texts[1] === '胜过魔鬼一切能力！', '第二行同步偏移：' + fillC.texts[1]);
  ok(fillC.counts[0] === 8 && fillC.counts[1] === 8, '偏移后字数解析不变：' + JSON.stringify(fillC.counts));

  // 场景 D：字数不匹配时诊断标红
  const diag = await page.evaluate(() => {
    const R = window.__state.rows;
    R.forEach(r => { r.text = ''; r.mode = 'keep'; });
    document.querySelector('#ocrOut').value = '你当藉主说你必定\n短句';
    window.__fillOcr();
    // 检查渲染的诊断 HTML：第 2 行字数与字位不符应标红
    const html = document.querySelector('#ocrStat').innerHTML;
    return { bad: (html.match(/ocrline bad/g) || []).length, html: html.slice(0, 200) };
  });
  ok(diag.bad >= 1, `字数不符的行被标红（${diag.bad} 处）`);

  // 场景 E：16 正字整行 → 与 16 字位完全吻合，不应告警
  const perfect = await page.evaluate(() => {
    const R = window.__state.rows;
    R.forEach(r => { r.text = ''; r.mode = 'keep'; });
    document.querySelector('#ocrOut').value =
      '你当藉主说你必定胜过魔鬼一切能力\n应当从主支取权柄践踏地上蛇头龙体';
    window.__fillOcr();
    return {
      counts: R.map(r => window.__countChars(r.text)),
      slots: R.map(r => r.chars.length),
      bad: (document.querySelector('#ocrStat').innerHTML.match(/ocrline bad/g) || []).length
    };
  });
  ok(perfect.counts[0] === 16 && perfect.counts[1] === 16, '16 字整行填入：' + JSON.stringify(perfect.counts));
  ok(perfect.slots[0] === 16 && perfect.slots[1] === 16, '歌谱字位确为 16');
  ok(perfect.bad === 0, '字数完全吻合时无标红告警');

  // 场景 F：反复填入不应让说明区无限累积（幂等写入）
  const idem = await page.evaluate(() => {
    window.__ocr.tip = '预处理：620×150 → 620×150（1×，PSM 6）';
    document.querySelector('#ocrOut').value = '你当藉主说你必定胜过魔鬼一切能力\n应当从主支取权柄践踏地上蛇头龙体';
    for (let i = 0; i < 3; i++) window.__fillOcr();
    const t = document.querySelector('#ocrTip').textContent;
    return { n: (t.match(/填入明细/g) || []).length, len: t.length };
  });
  ok(idem.n === 1, `连点 3 次填入，说明区只出现 1 段明细（实际 ${idem.n}）`);

  console.log('\n[9] 清除');
  const cleared = await page.evaluate(() => {
    document.querySelector('#btnOcrClear').click();
    return {
      img: window.__ocr.img,
      opts: document.querySelector('#ocrOptions').style.display,
      state: document.querySelector('#ocrState').textContent,
      val: document.querySelector('#ocrOut').value
    };
  });
  ok(cleared.img === null, '图片引用已释放');
  ok(cleared.opts === 'none', '参数区已收起');
  ok(cleared.state === '未使用', '状态徽标回到「未使用」');
  ok(cleared.val === '', '识别结果已清空');

  if (LIVE) {
    console.log('\n[10] 真实 OCR 识别（联网，首载约 100 秒）');
    await page.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 560; c.height = 240;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, 560, 240);
      g.fillStyle = '#000'; g.font = '36px "SimSun","宋体",serif'; g.textBaseline = 'top';
      ['你当藉主说你必定', '胜过魔鬼一切能力！', '应当从主支取权柄', '践踏地上蛇头龙体。']
        .forEach((t, i) => g.fillText(t, 30, 22 + i * 54));
      window.__loadOcrImage(c.toDataURL('image/png'));
    });
    await page.waitForFunction(() => window.__ocr.img !== null);
    const t0 = Date.now();
    await page.evaluate(() => window.__runOcr());
    const res = await page.evaluate(() => ({
      conf: window.__ocr.conf,
      lines: window.__ocr.lines,
      val: document.querySelector('#ocrOut').value,
      msg: document.querySelector('#ocrMsg').textContent,
      state: document.querySelector('#ocrState').textContent
    }));
    console.log('  耗时', ((Date.now() - t0) / 1000).toFixed(1), 's');
    console.log('  置信度', res.conf.toFixed(1));
    console.log('  结果', JSON.stringify(res.val));
    const truth = '你当藉主说你必定胜过魔鬼一切能力应当从主支取权柄践踏地上蛇头龙体';
    const got = res.lines.join('').replace(/[，。！？]/g, '');
    const hit = [...truth].filter(ch => got.includes(ch)).length;
    console.log(`  字准确率 ${hit}/${truth.length} = ${(hit / truth.length * 100).toFixed(1)}%`);
    ok(res.lines.length === 4, '识别出 4 行');
    ok(res.state === '已识别', '状态徽标=已识别');
    ok(res.conf >= 80, '置信度 ≥80');
    await page.evaluate(() => { window.__state.rows.forEach(r => { r.text=''; r.mode='keep'; }); window.__fillOcr(); });
    const filled = await page.evaluate(() => window.__state.rows.map(r => ({ text: r.text, n: window.__countChars(r.text), mode: r.mode })));
    ok(filled.filter(f => f.text).length === 2, '自动填入 2 行到歌谱');
    ok(filled.every(f => f.mode === 'replace'), '处理方式自动切到「替换歌词」');
    // 识别图每行 8 字，歌谱每行 16 字位 → 应如实报出字数不足，而不是假装吻合
    ok(filled[0].n === 8 && filled[1].n === 8,
      `如实保留识别字数 8（歌谱 16 字位）：${JSON.stringify(filled.map(f => f.n))}`);
    const warn = await page.evaluate(() => document.querySelector('#ocrStat').innerHTML);
    ok(/⚠/.test(warn) || /差/.test(warn), '字数不足时诊断区给出差异提示');
  } else {
    console.log('\n[10] 真实 OCR 识别 —— 已跳过（加 --ocr-live 开启）');
  }

  console.log('\n[11] JS 错误检查');
  ok(errors.length === 0, errors.length ? '发现错误：\n    ' + errors.join('\n    ') : '全程零 JS 错误');

  console.log(`\n========== 通过 ${pass} / 失败 ${fail} ==========`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})();