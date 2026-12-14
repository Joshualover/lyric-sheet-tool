/**
 * 本地 data 文件夹专项测试（File System Access API）
 * 覆盖：连接并在所选位置下新建 data 子目录 / 每个项目写成同名 .json /
 *      新建与更新自动写文件 / 立即同步全部 / 从 data 读入 / 删除时清文件 /
 *      浏览器不支持时的降级提示 / 刷新后句柄恢复
 * 说明：用假的 showDirectoryPicker 替身模拟目录句柄（真实 API 需人工授权，自动化无法点）。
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

  // 注入假的文件系统 API：一个内存目录
  await page.evaluate(() => {
    window.__FSMOCK = { dirs:{}, files:{} };
    const makeDir = (name) => ({
      kind: 'directory', name,
      async getDirectoryHandle(sub, opts){
        if(!window.__FSMOCK.dirs[sub]){
          if(!opts || !opts.create){ throw new Error('NotFoundError'); }
          window.__FSMOCK.dirs[sub] = makeDir(sub);
          window.__FSMOCK.files[sub] = {};
        }
        return window.__FSMOCK.dirs[sub];
      },
      async getFileHandle(fname, opts){
        const dir = window.__FSMOCK.files[this.name] || (window.__FSMOCK.files[this.name] = {});
        if(!dir[fname]){
          if(!opts || !opts.create){ throw new Error('NotFoundError'); }
          dir[fname] = { text:'' };
        }
        const rec = dir[fname];
        return {
          kind:'file', name:fname,
          async getFile(){ return new Blob([rec.text]).text ? { text: async()=>rec.text } : { text: async()=>rec.text }; },
          async createWritable(){
            return { async write(b){ rec.text = typeof b === 'string' ? b : await b.text(); }, async close(){} };
          }
        };
      },
      async removeEntry(n){ delete (window.__FSMOCK.files[this.name]||{})[n]; },
      async *values(){
        for(const [n, rec] of Object.entries(window.__FSMOCK.files[this.name] || {})){
          yield { kind:'file', name:n, async getFile(){ return { text: async()=>rec.text }; } };
        }
      },
      async queryPermission(){ return 'granted'; },
      async requestPermission(){ return 'granted'; }
    });
    window.showDirectoryPicker = async () => {
      window.__FSMOCK.picked = true;
      return makeDir('用户选择的目录');
    };
  });

  console.log('\n[1] 项目面板里的本地文件夹入口');
  {
    const s = await page.evaluate(() => ({
      box: !!document.getElementById('projFsBox'),
      btn: !!document.getElementById('btnFsConnect'),
      state: document.getElementById('fsState').textContent,
      tip: document.getElementById('fsTip').textContent,
      syncDisabled: document.getElementById('btnFsSync').disabled
    }));
    ok(s.box && s.btn, '面板里有「本地文件夹」区块与连接按钮');
    ok(s.state === '未连接', '初始状态=未连接');
    ok(/data/.test(s.tip) && /\.json/.test(s.tip), '说明写明 data 文件夹与 .json 文件');
    ok(s.syncDisabled, '未连接时同步/读入按钮禁用');
  }

  console.log('\n[2] 连接：在所选位置下自动新建 data 子目录');
  {
    const r = await page.evaluate(async () => {
      const okConn = await window.__fsConnect();
      return {
        okConn,
        picked: !!window.__FSMOCK.picked,
        hasData: !!window.__FSMOCK.dirs['data'],
        state: document.getElementById('fsState').textContent,
        on: document.getElementById('fsState').className.includes('on'),
        syncDisabled: document.getElementById('btnFsSync').disabled,
        msg: document.getElementById('projMsg').textContent
      };
    });
    ok(r.picked === true, '调用了目录选择器');
    ok(r.hasData === true, '在所选目录下自动创建了 data 子目录');
    ok(r.okConn === true, '连接成功');
    ok(/已连接/.test(r.state) && r.on, '状态显示「已连接：data」');
    ok(r.syncDisabled === false, '连接后「立即同步全部」可用');
  }

  console.log('\n[3] 新建项目自动写成同名 .json 文件');
  {
    const r = await page.evaluate(async () => {
      window.drawSample();
      await new Promise(r => setTimeout(r, 600));
      const p = await window.__projCreate('有主在我船上');
      await new Promise(r => setTimeout(r, 400));
      const files = window.__FSMOCK.files['data'] || {};
      const names = Object.keys(files);
      let content = null;
      if(names[0]) content = JSON.parse(files[names[0]].text);
      return {
        name: p && p.name,
        files: names,
        content: content && { kind: content.kind, rows: content.rows.length, hasImg: /data:image/.test(content.img.url || '') }
      };
    });
    ok(r.files.length === 1 && r.files[0] === '有主在我船上.json', 'data 里生成了同名 .json：' + r.files.join(','));
    ok(r.content && r.content.kind === 'lyric-sheet-project', '文件内容是项目格式');
    ok(r.content && r.content.rows === 2, '文件里含歌词行');
    ok(r.content && r.content.hasImg, '文件里含原图（base64）');
  }

  console.log('\n[4] 更新项目会同步刷新文件');
  {
    const r = await page.evaluate(async () => {
      window.__state.rows[0].text = '改过词的第一行';
      window.__state.rows[0].mode = 'replace';
      window.__render();
      await new Promise(r => setTimeout(r, 3000));   // 等自动保存（debounce 1.5s）
      const files = window.__FSMOCK.files['data'] || {};
      const key = Object.keys(files)[0];
      const c = key ? JSON.parse(files[key].text) : null;
      // 同时看 IndexedDB 里的内容，区分「没自动保存」还是「没写文件」
      const idbText = await new Promise(res => {
        const req = indexedDB.open('lyric-sheet-projects', 2);
        req.onsuccess = () => {
          const db = req.result;
          const g = db.transaction('meta','readonly').objectStore('meta').get(window.__proj.list[0].id);
          g.onsuccess = ()=> res(g.result ? g.result.rows[0].text : 'NO-META');
          g.onerror = ()=> res('ERR');
        };
        req.onerror = ()=> res('OPEN-ERR');
      });
      return { fileText: c && c.rows[0].text, idbText, fsName: window.__proj.list[0].fsName };
    });
    ok(r.idbText === '改过词的第一行', '自动保存已写回 IndexedDB：' + r.idbText);
    ok(r.fileText === '改过词的第一行', 'data 里的文件内容同步更新（实际：' + r.fileText + '）');
  }

  console.log('\n[5] 立即同步全部 + 从 data 读入');
  {
    const r = await page.evaluate(async () => {
      // 再建一个项目（不触发自动写入的场景：先断开再连）
      const n = await window.__fsSyncAll(false);
      const msg = document.getElementById('projMsg').textContent;
      // 清空列表后再从 data 读回
      window.__proj.list.length = 0;
      window.__projRenderList();
      const read = await window.__fsImportAll();
      return { n, msg, read, count: window.__proj.list.length, names: window.__proj.list.map(x=>x.name) };
    });
    ok(r.n >= 1, `同步了 ${r.n} 个项目`);
    ok(/同步/.test(r.msg), '同步结果有提示：' + r.msg.slice(0, 24));
    ok(r.read >= 1, `从 data 读回 ${r.read} 个项目`);
    ok(r.count >= 1 && r.names.includes('有主在我船上'), '读回的项目在列表里');
  }

  console.log('\n[6] 删除项目时清理 data 里的文件');
  {
    const r = await page.evaluate(async () => {
      window.confirm = () => true;
      const id = window.__proj.list[0].id;
      const before = Object.keys(window.__FSMOCK.files['data'] || {}).length;
      await window.__projDelete(id);
      await new Promise(r => setTimeout(r, 300));
      return { before, after: Object.keys(window.__FSMOCK.files['data'] || {}).length };
    });
    ok(r.after < r.before, `data 里的孤儿文件被清理：${r.before} → ${r.after}`);
  }

  console.log('\n[7] 降级：浏览器不支持时的提示');
  {
    const r = await page.evaluate(async () => {
      const real = window.showDirectoryPicker;
      window.showDirectoryPicker = undefined;
      const okConn = await window.__fsConnect();
      const msg = document.getElementById('projMsg').textContent;
      window.showDirectoryPicker = real;
      return { okConn, msg };
    });
    ok(r.okConn === false, '不支持时连接失败但不报错崩溃');
    ok(/导出项目文件|data 文件夹/.test(r.msg), '给出替代方案：' + r.msg.slice(0, 40));
  }

  console.log('\n[8] 目录句柄的持久化与恢复');
  {
    // 连接时应把目录句柄写进 IndexedDB（真实句柄可结构化克隆，刷新后可续用；
    // 测试用的假句柄含函数无法克隆，所以这里只验证「尝试持久化」这一步）
    const stored = await page.evaluate(async () => {
      const calls = [];
      const orig = window.idbPut;
      window.idbPut = (store, id, val) => { calls.push(store + ':' + id); return orig(store, id, val); };
      await window.__fsConnect();
      window.idbPut = orig;
      return { calls };
    });
    ok(stored.calls.some(c => c === 'meta:__fsdir__'),
      '连接时把目录句柄写入 IndexedDB（刷新后可续用）：' + stored.calls.join(','));

    // 恢复流程不报错，状态始终可读
    const r = await page.evaluate(async () => {
      await window.__fsRestore();
      return { state: document.getElementById('fsState').textContent };
    });
    ok(/未连接|浏览器不支持|需重新授权|已连接/.test(r.state), '恢复流程不报错，状态可读：' + r.state);
  }

  ok(errors.length === 0, '全程零 JS 错误' + (errors.length ? '：' + errors.slice(0, 3).join(' | ') : ''));

  await browser.close();
  console.log(`\n========== 本地 data 文件夹测试：${pass} 通过 / ${fail} 失败 ==========`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERR', e); process.exit(1); });
