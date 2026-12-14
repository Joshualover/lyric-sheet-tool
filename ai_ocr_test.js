/**
 * AI 大模型歌词识别专项测试（mock OpenAI 兼容接口，无需真实 Key）
 * 覆盖：引擎切换与持久化、服务商联动、Key 显隐、请求体构造、
 *       mock 成功流程、填入歌词行、401/429/网络错误分类、配置回填、零 JS 错误
 * 注意：#ocrOptions 未载图时整体隐藏，所有 click/fill 前必须先载入歌词图。
 */
const { chromium } = require('playwright');
const path = require('path');

const FILE = 'file:///' + path.resolve(__dirname, '歌谱歌词替换工具.html').replace(/\\/g, '/');

let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log('  ✓ ' + m)) : (fail++, console.log('  ✗ ' + m)); };

(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:/Users/lkbin/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe'
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => {
    // mock 故意造的 401/429/断网会触发浏览器资源加载错误，属预期，过滤掉
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text());
  });

  await page.goto(FILE);
  await page.waitForFunction(() => !!window.__state);
  await page.click('#btnOcrOpen');
  await page.waitForTimeout(200);
  // 载入歌词图：#ocrOptions 展开，后续交互才可见
  await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 560; c.height = 240;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 560, 240);
    g.fillStyle = '#000'; g.font = '36px "SimSun",serif'; g.textBaseline = 'top';
    ['你当藉主说你必定胜过', '魔鬼一切能力应当从主'].forEach((t, i) => g.fillText(t, 30, 22 + i * 54));
    window.__loadOcrImage(c.toDataURL('image/png'));
  });
  await page.waitForFunction(() => window.__ocr.img !== null);

  console.log('\n[1] UI 结构与默认态');
  {
    const s = await page.evaluate(() => ({
      segBtns: document.querySelectorAll('#ocrEngineSeg button').length,
      tessOn: document.querySelector('#ocrEngineSeg button[data-engine="tess"]').classList.contains('on'),
      tessVisible: !document.querySelector('#tessPanel').hidden,
      aiVisible: !document.querySelector('#aiPanel').hidden,
      btnTess: !document.querySelector('#btnOcrRun').hidden,
      btnAi: !document.querySelector('#btnAiRun').hidden,
      vendor: document.querySelector('#aiVendor').value,
      model: document.querySelector('#aiModel').value,
      baseField: document.querySelector('#aiBaseField').hidden,
      hasHooks: typeof window.__runAiOcr === 'function' && typeof window.__setEngine === 'function'
    }));
    ok(s.segBtns === 3, '引擎分段控件有 3 个按钮（本地 / AI 大模型 / 云端 OCR）');
    ok(s.tessOn, '默认选中本地引擎');
    ok(s.tessVisible && !s.aiVisible, '默认显示本地参数面板、隐藏 AI 面板');
    ok(s.btnTess && !s.btnAi, '默认显示「开始识别」、隐藏「AI 识别歌词」');
    ok(s.vendor === 'zhipu' && s.model === 'glm-4v-flash', '默认服务商为智谱 GLM-4V-Flash（模型名联动）');
    ok(s.baseField, '预设服务商隐藏「接口地址」字段');
    ok(s.hasHooks, 'runAiOcr / setEngine 调试钩子已挂载');
  }

  console.log('\n[2] 引擎切换：显隐、说明、持久化');
  {
    await page.click('#ocrEngineSeg button[data-engine="ai"]');
    await page.waitForTimeout(150);
    const s = await page.evaluate(() => ({
      tessHidden: document.querySelector('#tessPanel').hidden,
      aiVisible: !document.querySelector('#aiPanel').hidden,
      btnTessHidden: document.querySelector('#btnOcrRun').hidden,
      btnAiVisible: !document.querySelector('#btnAiRun').hidden,
      note: document.querySelector('#aiNote').textContent,
      ls: localStorage.getItem('lsw.aiengine.v1')
    }));
    ok(s.tessHidden && s.aiVisible, '切到 AI：本地面板隐藏、AI 面板显示');
    ok(s.btnTessHidden && s.btnAiVisible, '切到 AI：主按钮换成「AI 识别歌词」');
    ok(/Key 仅保存在本机/.test(s.note) && /glm-4v-flash|GLM-4V/.test(s.note), 'AI 说明含服务商信息与 Key 安全提示');
    ok(s.ls === 'ai', '引擎选择写入 localStorage');

    // 切回本地
    await page.click('#ocrEngineSeg button[data-engine="tess"]');
    await page.waitForTimeout(100);
    const back = await page.evaluate(() => ({
      tessVisible: !document.querySelector('#tessPanel').hidden,
      btnTess: !document.querySelector('#btnOcrRun').hidden,
      ls: localStorage.getItem('lsw.aiengine.v1')
    }));
    ok(back.tessVisible && back.btnTess && back.ls === 'tess', '切回本地：面板与按钮恢复');

    // 刷新后保持 AI 引擎
    await page.click('#ocrEngineSeg button[data-engine="ai"]');
    await page.waitForTimeout(100);
    await page.reload();
    await page.waitForFunction(() => !!window.__state);
    await page.click('#btnOcrOpen');
    await page.waitForTimeout(200);
    await page.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 560; c.height = 240;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, 560, 240);
      g.fillStyle = '#000'; g.font = '36px "SimSun",serif'; g.textBaseline = 'top';
      ['你当藉主说你必定胜过', '魔鬼一切能力应当从主'].forEach((t, i) => g.fillText(t, 30, 22 + i * 54));
      window.__loadOcrImage(c.toDataURL('image/png'));
    });
    await page.waitForFunction(() => window.__ocr.img !== null);
    const after = await page.evaluate(() => ({
      aiVisible: !document.querySelector('#aiPanel').hidden,
      btnAi: !document.querySelector('#btnAiRun').hidden
    }));
    ok(after.aiVisible && after.btnAi, '刷新后仍保持 AI 引擎（localStorage 恢复）');
  }

  console.log('\n[3] 服务商联动');
  {
    const r = await page.evaluate(() => {
      const v = document.querySelector('#aiVendor');
      const fire = val => { v.value = val; v.dispatchEvent(new Event('change', { bubbles: true })); };
      fire('custom');
      const custom = { base: !document.querySelector('#aiBaseField').hidden, model: document.querySelector('#aiModel').value };
      fire('qwen');
      const qwen = { model: document.querySelector('#aiModel').value, base: document.querySelector('#aiBase').value, baseField: document.querySelector('#aiBaseField').hidden };
      fire('zhipu');
      const zhipu = { model: document.querySelector('#aiModel').value, base: document.querySelector('#aiBase').value };
      return { custom, qwen, zhipu };
    });
    ok(r.custom.base && r.custom.model === '', '自定义：显示接口字段、模型名留空待填');
    ok(r.qwen.model === 'qwen-vl-max' && r.qwen.baseField, '百炼：模型联动 qwen-vl-max、隐藏接口字段');
    ok(r.zhipu.model === 'glm-4v-flash' && /bigmodel\.cn/.test(r.zhipu.base), '切回智谱：接口地址无自定义残留');
  }

  console.log('\n[4] Key 显示切换');
  {
    await page.fill('#aiKey', 'sk-test-123');
    const r = await page.evaluate(() => {
      const t = document.querySelector('#aiKey'), eye = document.querySelector('#aiKeyEye');
      const before = { type: t.type, label: eye.textContent };
      eye.click();
      const after = { type: t.type, label: eye.textContent };
      eye.click();
      return { before, after, back: t.type };
    });
    ok(r.before.type === 'password' && r.after.type === 'text' && r.back === 'password',
      'Key 框：默认密文 → 显示明文 → 再点恢复密文');
  }

  console.log('\n[5] mock 成功流程（请求体 + 结果 + 诊断 + 状态）');
  let lastBody = null;
  await page.route('**/chat/completions', async route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'content-type, authorization'
      }});
      return;
    }
    lastBody = req.postDataJSON();
    await route.fulfill({
      status: 200, contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        choices: [{ message: { role: 'assistant', content: '你当藉主说你必定胜过\n魔鬼一切能力应当从主\n支取权柄践踏蛇头龙体。' } }],
        usage: { total_tokens: 1234 }
      })
    });
  });

  // 示例歌谱（2 行 × 16 字位）—— 弹层遮罩挡着顶栏，直接调 drawSample()
  await page.evaluate(() => window.drawSample());
  await page.waitForFunction(() => window.__state.rows.length === 2);

  // 本段测「整图识别」；逐行模式见 [5b]
  await page.evaluate(() => {
    const m = document.querySelector('#aiMode');
    m.value = 'block';
    m.dispatchEvent(new Event('change', { bubbles: true }));
  });

  await page.click('#btnAiRun');
  await page.waitForFunction(() => /AI 识别完成|AI 识别失败/.test(document.querySelector('#ocrMsg').textContent), null, { timeout: 30000 });

  {
    const r = await page.evaluate(() => ({
      out: document.querySelector('#ocrOut').value,
      outCounts: document.querySelector('#ocrOut').value.split('\n').map(t => window.__countChars(t)),
      stat: document.querySelector('#ocrStat').textContent,
      state: document.querySelector('#ocrState').textContent,
      tip: document.querySelector('#ocrTip').textContent,
      msg: document.querySelector('#ocrMsg').textContent,
      prog: document.querySelector('#ocrProgBar').style.width,
      busy: window.__ocr.busy,
      btnDisabled: document.querySelector('#btnAiRun').disabled
    }));
    ok(r.out.split('\n').length === 3, '识别结果 3 行填入文本框：' + JSON.stringify(r.out));
    ok(/。$/.test(r.out.split('\n')[2]) && r.outCounts[2] === 10,
      '句号保留可见但不占字位（第 3 行 10 正字）');
    ok(/识别第 1 行/.test(r.stat) && /歌谱第 1 行有 16 字位/.test(r.stat), '逐行诊断显示字位核对（字数不符时告警）');
    ok(r.state === 'AI 已识别', '状态徽标=AI 已识别');
    ok(/glm-4v-flash/.test(r.tip) && /1234/.test(r.tip), '提示行显示模型名与 token 用量');
    ok(/^100(\.0)?%$/.test(r.prog), '进度条走满（' + r.prog + '）');
    ok(r.busy === false && r.btnDisabled === false, 'busy 复位、按钮恢复可用');
    ok(!/Key 无效|失败/.test(r.msg), '成功时无错误提示');
    ok(lastBody && lastBody.model === 'glm-4v-flash', '请求体模型名正确');
    ok(lastBody && lastBody.messages[0].content[1].image_url.url.startsWith('data:image/jpeg;base64,'),
      '图片以 JPEG dataURL 上传（体积可控）');
    ok(lastBody && /汉字歌词/.test(lastBody.messages[0].content[0].text), '提示词针对简谱歌词场景定制');
    ok(lastBody && /保留原图里的标点/.test(lastBody.messages[0].content[0].text), '提示词明确要求保留标点');
    ok(lastBody && Math.abs(lastBody.temperature - 0.1) < 1e-9, '低温采样保证输出稳定');
  }

  console.log('\n[5b] 逐行识别模式：每行一次请求 + 标点原样保留');
  {
    const rowBodies = [];
    let calls = 0;
    await page.unroute('**/chat/completions');
    await page.route('**/chat/completions', async route => {
      const req = route.request();
      if (req.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'POST, OPTIONS',
          'access-control-allow-headers': 'content-type, authorization'
        }});
        return;
      }
      calls++;
      rowBodies.push(req.postDataJSON());
      await route.fulfill({
        status: 200, contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({
          choices: [{ message: { role: 'assistant', content: '歌词内容第' + calls + '行，' } }],
          usage: { total_tokens: 100 }
        })
      });
    });

    await page.evaluate(() => {
      const m = document.querySelector('#aiMode');
      m.value = 'lines';
      m.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.click('#btnAiRun');
    await page.waitForFunction(() => /AI 识别完成|AI 识别失败/.test(document.querySelector('#ocrMsg').textContent), null, { timeout: 60000 });

    const rowCount = await page.evaluate(() => window.__ocrFindLines(window.__ocr.img).length);
    const r = await page.evaluate(() => ({
      out: document.querySelector('#ocrOut').value,
      tip: document.querySelector('#ocrTip').textContent,
      msg: document.querySelector('#ocrMsg').textContent
    }));
    ok(calls === rowCount, '请求次数 = 检测到的行数（' + calls + ' = ' + rowCount + '）');
    ok(rowBodies.length > 0 && /第\s*\d+\s*行/.test(rowBodies[0].messages[0].content[0].text),
      '逐行提示带行号（第 N 行 / 共 M 行）');
    ok(rowBodies.length > 0 && /保留原图标点/.test(rowBodies[0].messages[0].content[0].text),
      '逐行提示也要求保留标点');
    ok(rowBodies.length > 0 && rowBodies[0].messages[0].content[1].image_url.url.startsWith('data:image/'),
      '每行单独上传该行的裁剪图');
    ok(r.out.split('\n').length === rowCount, '每行识别结果各占一行（' + r.out.split('\n').length + ' 行）');
    ok(/，/.test(r.out), '标点原样保留：' + JSON.stringify(r.out.split('\n')[0]));
    ok(/逐行识别/.test(r.tip), '提示行说明是逐行识别：' + r.tip.slice(0, 40));
    ok(/标点已保留/.test(r.msg), '完成提示里点明标点已保留');

    // 复原整图模式的结果，避免污染后续 [6] 填入用例
    await page.evaluate(() => {
      const v = '你当藉主说你必定胜过\n魔鬼一切能力应当从主\n支取权柄践踏蛇头龙体。';
      document.querySelector('#ocrOut').value = v;
      window.__ocr.lines = v.split('\n');
      const m = document.querySelector('#aiMode');
      m.value = 'block';
      m.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  console.log('\n[6] 填入歌词行（3 识别行 vs 2 歌谱行 → 顺序对应，跳过末尾）');
  {
    await page.click('#btnOcrFill');
    await page.waitForTimeout(200);
    const r = await page.evaluate(() => ({
      texts: window.__state.rows.map(x => x.text),
      modes: window.__state.rows.map(x => x.mode),
      tip: document.querySelector('#ocrTip').textContent
    }));
    ok(r.texts[0] === '你当藉主说你必定胜过' && r.texts[1] === '魔鬼一切能力应当从主',
      '前两个识别行按序填入歌谱行：' + JSON.stringify(r.texts));
    ok(r.modes.every(m => m === 'replace'), '处理方式自动切「替换歌词」');
    ok(/填入明细/.test(r.tip) && /歌谱行1 ← 识别行1/.test(r.tip), '填入明细标注顺序对应关系');
  }

  console.log('\n[7] 错误分类：401 / 429 / 网络失败');
  {
    await page.unroute('**/chat/completions');
    await page.route('**/chat/completions', async route => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
        return;
      }
      await route.fulfill({ status: 200, contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ choices: [{ message: { content: '你当藉主说你必定' } }] }) });
    });
    await page.unroute('**/chat/completions');
    await page.route('**/chat/completions', async route => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
        return;
      }
      await route.fulfill({ status: 401, contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ error: { message: 'invalid api key' } }) });
    });
    await page.click('#btnAiRun');
    await page.waitForFunction(() => /API Key 无效/.test(document.querySelector('#ocrMsg').textContent), null, { timeout: 30000 });
    ok(true, '401 → 提示 Key 无效');
    ok(await page.evaluate(() => document.querySelector('#ocrState').textContent) === 'AI 识别失败', '失败状态徽标正确');

    await page.unroute('**/chat/completions');
    await page.route('**/chat/completions', async route => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
        return;
      }
      await route.fulfill({ status: 429, contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ error: { message: 'rate limit' } }) });
    });
    await page.click('#btnAiRun');
    await page.waitForFunction(() => /额度不足或触发限流/.test(document.querySelector('#ocrMsg').textContent), null, { timeout: 30000 });
    ok(true, '429 → 提示额度/限流');

    await page.unroute('**/chat/completions');
    await page.route('**/chat/completions', async route => {
      if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204 }); return; }
      await route.abort('failed');
    });
    await page.click('#btnAiRun');
    await page.waitForFunction(() => /网络不可达或被 CORS 拦截/.test(document.querySelector('#ocrMsg').textContent), null, { timeout: 30000 });
    ok(true, '网络失败 → 提示网络/CORS 并建议换网关');
    const busy = await page.evaluate(() => window.__ocr.busy);
    ok(busy === false, '失败后 busy 复位（不会卡死后续识别）');
  }

  console.log('\n[8] 配置持久化与守卫');
  {
    await page.fill('#aiKey', 'sk-persist-777');
    await page.fill('#aiModel', 'glm-4v-flash');
    await page.waitForTimeout(150);
    await page.reload();
    await page.waitForFunction(() => !!window.__state);
    const r = await page.evaluate(() => ({
      key: document.querySelector('#aiKey').value,
      model: document.querySelector('#aiModel').value,
      vendor: document.querySelector('#aiVendor').value
    }));
    ok(r.key === 'sk-persist-777' && r.model === 'glm-4v-flash', 'Key 与模型名刷新后回填');
    ok(r.vendor === 'zhipu', '服务商选择也持久化');

    // 空 Key 守卫（reload 后 OCR.img 已重置，需重新载图；runAiOcr 是 async，须 await 再读提示）
    await page.click('#btnOcrOpen');
    await page.waitForTimeout(150);
    await page.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 560; c.height = 240;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, 560, 240);
      g.fillStyle = '#000'; g.font = '36px "SimSun",serif'; g.textBaseline = 'top';
      ['你当藉主说你必定胜过', '魔鬼一切能力应当从主'].forEach((t, i) => g.fillText(t, 30, 22 + i * 54));
      window.__loadOcrImage(c.toDataURL('image/png'));
    });
    await page.waitForFunction(() => window.__ocr.img !== null);
    const guard = await page.evaluate(async () => {
      document.querySelector('#aiKey').value = '';
      await window.__runAiOcr();
      return document.querySelector('#ocrMsg').textContent;
    });
    ok(/请先填写 API Key/.test(guard), '未填 Key 时给出明确指引而非静默失败');
  }

  console.log('\n[9] 本地引擎回归（默认按钮仍走 Tesseract 路径）');
  {
    const r = await page.evaluate(() => {
      window.__ocr.img = null;
      window.__runOcr();
      return document.querySelector('#ocrMsg').textContent;
    });
    ok(/请先上传/.test(r), '本地引擎守卫不变');
  }

  ok(errors.length === 0, '全程零 JS 错误' + (errors.length ? '：' + errors.slice(0, 3).join(' | ') : ''));

  await browser.close();
  console.log(`\n========== AI 识别测试：${pass} 通过 / ${fail} 失败 ==========`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERR', e); process.exit(1); });
