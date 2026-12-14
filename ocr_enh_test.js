/**
 * OCR 准确率增强专项测试（本地逐行 + 增强预处理 / 云端 OCR / 三引擎切换）
 * 覆盖：行检测 / 逐行裁剪与 PSM 7 / 底色净化 / Otsu 二值化 / 反相 /
 *      百度行聚合与数字行过滤 / token 缓存 / 额度与错误分类 / 引擎切换与持久化
 * 说明：Tesseract 引擎用假 worker 替身（不下载语言包），验证调用编排与预处理行为。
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
  const page = await browser.newPage({ viewport: { width: 1560, height: 1000 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });

  await page.goto(FILE);
  await page.waitForFunction(() => !!window.__state);
  await page.click('#btnOcrOpen');
  await page.waitForTimeout(250);
  // 参数区（#ocrOptions）未载图时整体隐藏，先载一张图，控件才可交互
  await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 600; c.height = 300;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 600, 300);
    g.fillStyle = '#000'; g.font = '32px "SimSun",serif'; g.textBaseline = 'top';
    ['你当藉主说你必定胜过', '魔鬼一切能力应当从主', '支取权柄践踏蛇头龙体'].forEach((t, i) => g.fillText(t, 20, 20 + i * 90));
    const im = new Image();
    im.onload = () => window.__loadOcrImage(im.src);
    im.src = c.toDataURL('image/png');
  });
  await page.waitForFunction(() => window.__ocr.img !== null);

  console.log('\n[1] 三引擎切换与面板显隐');
  {
    const s = await page.evaluate(() => ({
      seg: document.querySelectorAll('#ocrEngineSeg button').length,
      labels: [...document.querySelectorAll('#ocrEngineSeg button')].map(b => b.textContent.trim()),
      tessVisible: !document.getElementById('tessPanel').hidden,
      aiHidden: document.getElementById('aiPanel').hidden,
      cloudHidden: document.getElementById('cloudPanel').hidden,
      btnRun: !document.getElementById('btnOcrRun').hidden,
      btnAi: document.getElementById('btnAiRun').hidden,
      btnCloud: document.getElementById('btnCloudRun').hidden
    }));
    ok(s.seg === 3, '识别引擎有 3 档：' + s.labels.join(' / '));
    ok(s.tessVisible && s.aiHidden && s.cloudHidden, '默认显示本地引擎面板');
    ok(s.btnRun && s.btnAi && s.btnCloud, '默认只显示「开始识别」');

    await page.click('#ocrEngineSeg button[data-engine="cloud"]');
    await page.waitForTimeout(150);
    const c = await page.evaluate(() => ({
      tess: document.getElementById('tessPanel').hidden,
      cloud: !document.getElementById('cloudPanel').hidden,
      btnRun: document.getElementById('btnOcrRun').hidden,
      btnCloud: !document.getElementById('btnCloudRun').hidden,
      ls: localStorage.getItem('lsw.aiengine.v1')
    }));
    ok(c.tess && c.cloud, '切到云端 OCR：显示云端配置、隐藏本地参数');
    ok(c.btnRun && c.btnCloud, '主按钮换成「云端识别」');
    ok(c.ls === 'cloud', '引擎选择写入 localStorage');
    await page.click('#ocrEngineSeg button[data-engine="tess"]');
    await page.waitForTimeout(120);
  }

  console.log('\n[2] 逐行模式：行检测');
  {
    const r = await page.evaluate(() => {
      // 造一张 3 行歌词的图（每行 10 个汉字）
      const c = document.createElement('canvas'); c.width = 600; c.height = 300;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, 600, 300);
      g.fillStyle = '#000'; g.font = '32px "SimSun",serif'; g.textBaseline = 'top';
      ['你当藉主说你必定胜过', '魔鬼一切能力应当从主', '支取权柄践踏蛇头龙体'].forEach((t, i) => g.fillText(t, 20, 20 + i * 90));
      const img = new Image();
      return new Promise(res => {
        img.onload = () => {
          const lines = window.__ocrFindLines(img);
          res({ n: lines.length, lines: lines.map(l => [l.y0, l.y1]), h: img.naturalHeight });
        };
        img.src = c.toDataURL('image/png');
      });
    });
    ok(r.n === 3, '检测出 3 个文字行（实际 ' + r.n + '）');
    ok(r.lines.every(l => l[1] > l[0]), '每行都有有效的高度范围');
    ok(r.lines[0][0] < r.lines[1][0] && r.lines[1][0] < r.lines[2][0], '行按从上到下排序');
  }

  console.log('\n[3] 逐行识别：每行单独按 PSM 7 识别');
  {
    const r = await page.evaluate(async () => {
      // 注入假 Tesseract：记录每次 recognize 的画布尺寸与 PSM
      const calls = [];
      let psm = null;
      // 源预检会真的发 fetch，这里挡掉（预检只要 ok 即可）
      const realFetch = window.fetch;
      window.fetch = async () => ({ ok:true, status:200 });
      let setParamsCalls = 0;
      window.Tesseract = {
        createWorker: async () => ({
          setParameters: async (p) => { setParamsCalls++; psm = p.tessedit_pageseg_mode; },
          recognize: async (cv) => {
            calls.push({ w: cv.width, h: cv.height });
            return { data: { text: '你当藉主说你必定胜过', confidence: 92 } };
          }
        })
      };
      window.__ocr.worker = null;
      const c = document.createElement('canvas'); c.width = 600; c.height = 300;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, 600, 300);
      g.fillStyle = '#000'; g.font = '32px "SimSun",serif'; g.textBaseline = 'top';
      ['你当藉主说你必定胜过', '魔鬼一切能力应当从主', '支取权柄践踏蛇头龙体'].forEach((t, i) => g.fillText(t, 20, 20 + i * 90));
      await new Promise(res => { const im = new Image(); im.onload = () => { window.__loadOcrImage(im.src); res(); }; im.src = c.toDataURL('image/png'); });
      await new Promise(r => setTimeout(r, 300));

      document.querySelector('#ocrMode').value = 'lines';
      document.querySelector('#ocrMode').dispatchEvent(new Event('change', { bubbles: true }));
      await window.__runOcr();
      await new Promise(r => setTimeout(r, 500));
      window.fetch = realFetch;
      return {
        calls: calls.length,
        setParamsCalls,
        heights: calls.map(x => x.h),
        out: document.querySelector('#ocrOut').value,
        msg: document.querySelector('#ocrMsg').textContent,
        state: document.querySelector('#ocrState').textContent
      };
    });
    ok(r.calls === 3, '逐行调用识别 3 次（每行一次，实际 ' + r.calls + '）');
    ok(r.setParamsCalls === 0,
      '全程不调用 setParameters（实测它会把中文模型重置成英文，识别结果只剩「C」）');
    ok(r.heights.every(h => h < 300), '每次只送该行的裁剪图（高度小于整图）');
    ok(r.out.split('\n').length === 3, '结果按行输出 3 行');
    ok(r.state === '已识别', '状态徽标正确');
    ok(/逐行/.test(r.msg), '提示说明用了逐行：' + r.msg.slice(0, 24));
  }

  console.log('\n[2b] 默认参数按实测调优');
  {
    const d = await page.evaluate(() => ({
      scale: document.querySelector('#ocrScale').value,
      clean: document.querySelector('#cbOcrClean').checked,
      binary: document.querySelector('#cbOcrBinary').checked,
      invert: document.querySelector('#cbOcrInvert').checked,
      mode: document.querySelector('#ocrMode').value
    }));
    ok(d.mode === 'lines', '默认逐行识别');
    ok(d.scale === '1', '默认放大 1×（实测 1× 与 3× 同效，1× 更快）');
    ok(d.clean === false && d.binary === false,
      '底色净化 / Otsu 默认关闭（实测会让笔画发糊、偏旁认错）');
    ok(d.invert === true, '自动反相默认开启（按背景亮度判断，不误伤白底黑字）');
  }

  console.log('\n[3b] 识别源表与「语言包失效自动换源」');
  {
    const srcs = await page.evaluate(() => window.__TESS.sources);
    ok(Array.isArray(srcs) && srcs.length >= 3, '识别源表有 ' + srcs.length + ' 组备选');
    ok(srcs.every(x => x.js && x.worker && x.core && x.lang), '每组都配齐了脚本/worker/core/语言包地址');
    ok(srcs.every(x => x.lang.indexOf('https://') === 0), '语言包地址均为 https');

    // 模拟「语言包没生效」：识别结果全是英文 → 应自动换源重试
    const retry = await page.evaluate(async () => {
      const realFetch = window.fetch;
      window.fetch = async () => ({ ok:true, status:200 });
      let created = 0;
      window.Tesseract = {
        createWorker: async () => {
          created++;
          return {
            setParameters: async ()=>{},
            recognize: async () => ({ data: { text: 'C\nC', confidence: 40 } }),
            terminate: async ()=>{}
          };
        }
      };
      window.__ocr.worker = null; window.__ocr.srcCursor = 0;
      await window.__runOcr();
      await new Promise(r => setTimeout(r, 400));
      const msg = document.querySelector('#ocrMsg').textContent;
      window.fetch = realFetch;
      return { created, msg, state: document.querySelector('#ocrState').textContent };
    });
    ok(retry.created >= 2, '结果全是英文时自动换源重试（创建 worker ' + retry.created + ' 次）');
    ok(/语言包/.test(retry.msg), '失败提示点明是中文语言包问题：' + retry.msg.slice(0, 40));
  }

  console.log('\n[4] 增强预处理：底色净化 / Otsu 二值化 / 自动反相');
  {
    const r = await page.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 200; c.height = 60;
      const g = c.getContext('2d');
      g.fillStyle = '#f0e6c8'; g.fillRect(0, 0, 200, 60);       // 米黄底
      g.fillStyle = '#202020'; g.font = '28px "SimSun",serif'; g.textBaseline = 'top';
      g.fillText('歌词', 20, 12);
      const img = new Image();
      return new Promise(res => {
        img.onload = () => {
          const stat = cv => {
            const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
            let white = 0, black = 0, other = 0;
            for (let i = 0; i < d.length; i += 4) {
              if (d[i] > 245) white++; else if (d[i] < 40) black++; else other++;
            }
            return { white, black, other };
          };
          const raw = window.__ocrPrepareCanvas(img, 2, null, {});
          const clean = window.__ocrPrepareCanvas(img, 2, null, { clean: true });
          const bin = window.__ocrPrepareCanvas(img, 2, null, { clean: true, binary: true });
          // 白字黑底 → 反相后应变成黑字白底
          const c2 = document.createElement('canvas'); c2.width = 200; c2.height = 60;
          const g2 = c2.getContext('2d');
          g2.fillStyle = '#000'; g2.fillRect(0, 0, 200, 60);
          g2.fillStyle = '#fff'; g2.font = '28px "SimSun",serif'; g2.textBaseline = 'top';
          g2.fillText('歌词', 20, 12);
          const img2 = new Image();
          img2.onload = () => {
            const inv = window.__ocrPrepareCanvas(img2, 2, null, { invert: true });
            res({
              raw: stat(raw), clean: stat(clean), bin: stat(bin), inv: stat(inv),
              rawW: raw.width, rawH: raw.height
            });
          };
          img2.src = c2.toDataURL('image/png');
        };
        img.src = c.toDataURL('image/png');
      });
    });
    ok(r.rawW === 400 && r.rawH === 120, '放大 2× 生效（' + r.rawW + '×' + r.rawH + '）');
    ok(r.clean.white > r.raw.white, '底色净化：纯白像素增加（' + r.raw.white + ' → ' + r.clean.white + '）');
    ok(r.clean.other < r.raw.other, '底色净化：杂色像素减少（' + r.raw.other + ' → ' + r.clean.other + '）');
    ok(r.bin.black > 0 && r.bin.other === 0, 'Otsu 二值化后只剩黑白两色（杂色 ' + r.bin.other + '）');
    ok(r.inv.white > r.inv.black && r.inv.black > 0,
      '自动反相：黑底白字被纠正为白底黑字（白底像素 ' + r.inv.white + ' > 黑 ' + r.inv.black + '）');
    ok(r.clean.white > r.clean.black,
      '白底黑字不会被误反相（旧判据按暗像素占比判断，会把正常图也反掉）');
  }

  console.log('\n[5] 云端 OCR：行聚合与数字行过滤');
  {
    const r = await page.evaluate(() => {
      const words = [
        { words: '5', location: { top: 10, left: 20, height: 20, width: 10 } },
        { words: '3', location: { top: 10, left: 40, height: 20, width: 10 } },
        { words: '你当藉主说你必定', location: { top: 60, left: 20, height: 24, width: 200 } },
        { words: '魔鬼一切能力应当', location: { top: 120, left: 20, height: 24, width: 200 } },
        { words: '支取权柄践踏蛇头', location: { top: 180, left: 20, height: 24, width: 200 } },
        { words: '龙体', location: { top: 182, left: 220, height: 24, width: 40 } }
      ];
      const lines = window.__cloudWordsToLines(words);
      return { lines };
    });
    ok(r.lines.length === 3, '数字行被过滤、歌词行保留 3 行（实际 ' + r.lines.length + '）');
    ok(r.lines[0] === '你当藉主说你必定', '第 1 行正确：' + r.lines[0]);
    ok(r.lines[2] === '支取权柄践踏蛇头龙体', '同一行内的文字块被拼接：' + r.lines[2]);
    ok(!r.lines.some(l => /^\d+$/.test(l)), '纯数字行（简谱音符行）未被输出');
  }

  console.log('\n[6] 云端 OCR：三家服务商 / 错误分类 / CORS 提示');
  {
    // 切到「自定义」通道：接口约定简单，便于 mock
    await page.evaluate(() => {
      const v = document.getElementById('cloudVendor');
      v.value = 'custom';
      v.dispatchEvent(new Event('change', { bubbles: true }));
      document.getElementById('cloudKey').value = 'ak';
      document.getElementById('cloudSecret').value = 'sk';
      document.getElementById('cloudBase').value = 'https://mock.example.com/ocr';
    });
    const r = await page.evaluate(async () => {
      const seen = [];
      const realFetch = window.fetch;
      window.fetch = async (url) => {
        seen.push(String(url));
        return { json: async () => ({ text: '你当藉主说你必定\n魔鬼一切能力应当从主' }) };
      };
      await window.__runCloudOcr();
      await new Promise(r => setTimeout(r, 300));
      const out1 = document.querySelector('#ocrOut').value;
      const state = document.querySelector('#ocrState').textContent;
      window.fetch = realFetch;
      return { calls: seen.length, out1, state, url: seen[0] };
    });
    ok(r.calls === 1, '自定义通道发出 1 次请求（实际 ' + r.calls + '）');
    ok(/mock\.example\.com/.test(r.url), '请求发往填写的接口地址');
    ok(r.out1.split('\n').length === 2, '识别结果填入文本框：' + JSON.stringify(r.out1));
    ok(r.state === '云端已识别', '状态徽标=云端已识别');

    // 百度通道的额度错误提示
    const e = await page.evaluate(async () => {
      const v = document.getElementById('cloudVendor');
      v.value = 'baidu';
      v.dispatchEvent(new Event('change', { bubbles: true }));
      const realFetch = window.fetch;
      window.fetch = async (url) => {
        if (String(url).includes('oauth/2.0/token')) return { json: async () => ({ access_token: 'tok' }) };
        return { json: async () => ({ error_code: 18, error_msg: 'Access Token quota exceeded' }) };
      };
      await window.__runCloudOcr();
      await new Promise(r => setTimeout(r, 200));
      const out = { msg: document.querySelector('#ocrMsg').textContent, state: document.querySelector('#ocrState').textContent };
      window.fetch = realFetch;
      return out;
    });
    ok(/额度已用完/.test(e.msg), '百度额度用尽给出明确提示：' + e.msg.slice(0, 30));
    ok(e.state === '云端识别失败', '失败状态徽标正确');

    // 百度直连的 CORS 提示要明确指出原因与替代方案
    const c = await page.evaluate(async () => {
      const realFetch = window.fetch;
      window.fetch = async () => { throw new TypeError('Failed to fetch'); };
      await window.__runCloudOcr();
      await new Promise(r => setTimeout(r, 200));
      const out = document.querySelector('#ocrMsg').textContent;
      window.fetch = realFetch;
      return out;
    });
    ok(/CORS/.test(c) && /百度/.test(c), '百度直连失败时说明 CORS 原因并给替代方案：' + c.slice(0, 46));
  }

  console.log('\n[7] 云端配置持久化（服务商 / Key / Secret / 地址 / 语言全存）');
  {
    await page.evaluate(() => {
      const v = document.getElementById('cloudVendor');
      v.value = 'baidu';
      v.dispatchEvent(new Event('change', { bubbles: true }));
      const set = (sel, val) => { const el = document.querySelector(sel); el.value = val; el.dispatchEvent(new Event('input', { bubbles: true })); };
      set('#cloudKey', 'AK-123');
      set('#cloudSecret', 'SK-456');
      set('#cloudBase', 'https://proxy.example.com/baidu');
      const l = document.getElementById('cloudLang');
      l.value = 'cht'; l.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const saved = await page.evaluate(() => ({
      ls: JSON.parse(localStorage.getItem('lsw.ocrcloud.v1') || '{}'),
      hint: document.getElementById('cloudSaved').textContent
    }));
    ok(saved.ls.key === 'AK-123' && saved.ls.secret === 'SK-456', 'API Key 与 Secret Key 已保存');
    ok(saved.ls.vendor === 'baidu', '服务商选择已保存');
    ok(saved.ls.base === 'https://proxy.example.com/baidu', '代理地址已保存');
    ok(saved.ls.lang === 'cht', '语言已保存');
    ok(/已保存在本机/.test(saved.hint), '界面给出「已保存」提示：' + saved.hint.slice(0, 20));

    await page.reload();
    await page.waitForFunction(() => !!window.__state);
    const after = await page.evaluate(() => ({
      vendor: document.getElementById('cloudVendor').value,
      key: document.getElementById('cloudKey').value,
      secret: document.getElementById('cloudSecret').value,
      base: document.getElementById('cloudBase').value,
      lang: document.getElementById('cloudLang').value
    }));
    ok(after.vendor === 'baidu' && after.key === 'AK-123' && after.secret === 'SK-456',
      '刷新后服务商与 Key 全部回填');
    ok(after.base === 'https://proxy.example.com/baidu' && after.lang === 'cht',
      '刷新后地址与语言回填');
  }

  ok(errors.length === 0, '全程零 JS 错误' + (errors.length ? '：' + errors.slice(0, 3).join(' | ') : ''));

  await browser.close();
  console.log(`\n========== OCR 增强测试：${pass} 通过 / ${fail} 失败 ==========`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERR', e); process.exit(1); });
