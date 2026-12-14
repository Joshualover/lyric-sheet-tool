/**
 * 项目管理专项测试（新建 / 打开 / 更新 / 改名 / 删除 / 导出 / 导入 / 快捷键 / 存储分层）
 * 关键断言：
 *  1) 打开项目**不重跑 detect**（已改好的歌词必须原样恢复）；
 *  2) 图片存 IndexedDB、localStorage 只留元数据（不再被 5MB 卡住）；
 *  3) 旧版 dataURL 存档启动时自动迁移到 IndexedDB，释放 localStorage。
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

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
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });

  await page.goto(FILE);
  await page.waitForFunction(() => !!window.__state);

  console.log('\n[1] 弹层与入口');
  {
    const s = await page.evaluate(() => ({
      hidden: document.getElementById('projModal').hidden,
      entry: !!document.getElementById('btnProjOpen'),
      list: typeof window.__projCreate === 'function',
      key: localStorage.getItem('lsw.projects.v1')
    }));
    ok(s.hidden === true, '项目弹层默认关闭');
    ok(s.entry, '顶栏存在「项目」入口');
    ok(s.list, '项目管理钩子已挂载');
    ok(s.key === null, '首次访问没有遗留项目数据');
  }

  console.log('\n[2] 新建项目向导：先起名 + 选图 → 创建并进入编辑');
  {
    await page.evaluate(() => window.drawSample());
    await page.waitForFunction(() => window.__state.rows.length === 2);
    await page.evaluate(() => {
      window.__state.rows[0].text = '这是我改过的第一行歌词';
      window.__state.rows[0].mode = 'replace';
      window.__state.rows[1].text = '第二行也改了';
      window.__state.rows[1].mode = 'replace';
      document.querySelector('#pSize').value = 40;
      document.querySelector('#pSize').dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#pBold').value = 4;
      document.querySelector('#pBold').dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#pColor').value = '#ff0000';
      document.querySelector('#pColor').dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForTimeout(200);

    // 走真实用户路径：顶栏「项目」→ 新建项目 → 填名 → 创建
    await page.click('#btnProjOpen');
    await page.waitForTimeout(250);
    await page.click('#btnProjNew');
    await page.waitForTimeout(250);
    const form = await page.evaluate(() => ({
      visible: !document.getElementById('projForm').hidden,
      name: document.getElementById('projNameInput').value,
      hint: document.getElementById('projPickInfo').textContent,
      drop: document.getElementById('projDropBig').textContent
    }));
    ok(form.visible, '点「新建项目」展开向导（项目名 + 选图）');
    ok(/项目|未命名/.test(form.name), '自动填好默认项目名：' + form.name);
    ok(/当前画布/.test(form.hint), '已有画布时提示将沿用它：' + form.hint);
    ok(/另一张|改用/.test(form.drop), '可改选其它图片');

    await page.fill('#projNameInput', '测试项目A');
    await page.click('#btnProjSave');
    await page.waitForTimeout(1800);

    const r = await page.evaluate(async () => {
      const p = window.__proj.list[0];
      const lsRaw = localStorage.getItem('lsw.projects.v1') || '';
      // 读 IndexedDB 的两个仓库
      const idb = await new Promise(res => {
        const req = indexedDB.open('lyric-sheet-projects', 2);
        req.onsuccess = () => {
          const db = req.result;
          const t1 = db.transaction('images','readonly').objectStore('images').get(p.id);
          const t2 = db.transaction('meta','readonly').objectStore('meta').get(p.id);
          let blob = null, meta = null;
          t1.onsuccess = ()=>{ blob = t1.result || null; };
          t2.onsuccess = ()=>{ meta = t2.result || null; };
          setTimeout(()=> res({ blob: blob ? blob.size : 0, meta }), 300);
        };
        req.onerror = () => res(null);
      });
      return {
        count: window.__proj.list.length,
        cur: window.__proj.curId,
        modalHidden: document.getElementById('projModal').hidden,
        tag: document.getElementById('curProjTag').textContent,
        tagHidden: document.getElementById('curProjTag').hidden,
        name: p && p.name,
        nRows: p && p.nRows, nChars: p && p.nChars,
        size: p && p.size,
        hasThumb: !!(p && p.thumb && p.thumb.startsWith('data:image')),
        idbBlob: idb && idb.blob,
        idbRows: idb && idb.meta && idb.meta.rows.length,
        idbBands: idb && idb.meta && idb.meta.bands.length,
        idbOpts: idb && idb.meta && idb.meta.opts && idb.meta.opts.size,
        lsBytes: lsRaw.length,
        lsHasBigImage: /data:image\/(webp|png);base64,[A-Za-z0-9+/]{2000,}/.test(lsRaw),
        lsHasCoords: /"bands"|"chars"|"x0"/.test(lsRaw)
      };
    });
    ok(r.count === 1 && r.name === '测试项目A', '项目创建成功并记名');
    ok(r.modalHidden === true, '创建后自动关闭项目面板，直接进入编辑');
    ok(r.cur === (await page.evaluate(() => window.__proj.list[0].id)), '当前工作区已归属该项目');
    ok(r.tagHidden === false && /测试项目A/.test(r.tag), '顶栏徽标显示当前项目：' + r.tag);
    ok(r.nRows === 2 && r.nChars > 0, `索引记下 ${r.nRows} 行 / ${r.nChars} 字`);
    ok(r.hasThumb, '索引里带小缩略图（列表不用读数据库）');
    ok(r.idbBlob > 0, '图片存在 IndexedDB（' + r.idbBlob + ' 字节）');
    ok(r.idbRows === 2 && r.idbBands > 0, '检测产物与歌词行存在 IndexedDB 的 meta 仓库');
    ok(r.idbOpts === 40, '排版参数存在 IndexedDB');
    ok(r.lsHasBigImage === false, 'localStorage 里没有图片二进制');
    ok(r.lsHasCoords === false, 'localStorage 里没有字位坐标（不再被 5MB 限制）');
    ok(r.lsBytes < 8000, `索引极小：${r.lsBytes} 字节`);
  }

  console.log('\n[3] 打乱工作区后打开项目：原样恢复（不重跑 detect）');
  {
    await page.evaluate(() => {
      window.__state.rows.forEach(r => { r.text = ''; r.mode = 'keep'; });
      document.querySelector('#pSize').value = 16;
      document.querySelector('#pSize').dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#pColor').value = '#0000ff';
      document.querySelector('#pColor').dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForTimeout(150);

    const r = await page.evaluate(async () => {
      const id = window.__proj.list[0].id;
      await window.__projOpen(id);
      await new Promise(r => setTimeout(r, 700));
      return {
        t0: window.__state.rows[0] && window.__state.rows[0].text,
        t1: window.__state.rows[1] && window.__state.rows[1].text,
        modes: window.__state.rows.map(x => x.mode),
        size: document.querySelector('#pSize').value,
        bold: document.querySelector('#pBold').value,
        color: document.querySelector('#pColor').value,
        vColor: document.querySelector('#vColor').value,
        rows: window.__state.rows.length,
        bands: window.__state.bands.length,
        imgW: window.__state.IW
      };
    });
    ok(r.t0 === '这是我改过的第一行歌词' && r.t1 === '第二行也改了',
      '歌词原样恢复（未被 detect 覆盖）：' + JSON.stringify([r.t0, r.t1]));
    ok(r.modes.every(m => m === 'replace'), '处理方式恢复为「替换」');
    ok(r.size === '40' && r.bold === '4', '字号/粗细恢复');
    ok(r.color === '#ff0000' && r.vColor === '#FF0000', '字体颜色恢复（选色盘 + hex 文本框同步）');
    ok(r.rows === 2 && r.bands > 0, '检测产物一并恢复');
    ok(r.imgW > 0, '歌谱图已从 IndexedDB 载入（' + r.imgW + 'px 宽）');
  }

  console.log('\n[4] 弹层交互：列表、容量显示、改名、删除确认');
  {
    await page.click('#btnProjOpen');
    await page.waitForTimeout(300);
    const opened = await page.evaluate(() => ({
      hidden: document.getElementById('projModal').hidden,
      focused: document.activeElement && document.activeElement.id,
      count: document.getElementById('projCount').textContent,
      items: document.querySelectorAll('.projitem').length,
      thumb: !!document.querySelector('.projthumb'),
      thumbSrc: document.querySelector('.projthumb') ? document.querySelector('.projthumb').src.slice(0, 15) : '',
      empty: document.getElementById('projEmpty').style.display,
      usage: document.getElementById('projUsage').textContent
    }));
    ok(opened.hidden === false, '点「项目」打开弹层');
    ok(opened.focused === 'btnProjNew', '焦点落在第一个可交互元素');
    ok(opened.count === '1 个' && opened.items === 1, '列表显示 1 个项目');
    ok(opened.thumb && opened.thumbSrc.startsWith('data:image'), '项目项带缩略图');
    ok(opened.empty === 'none', '有项目时隐藏空态提示');
    ok(/KB|MB/.test(opened.usage) && /IndexedDB/.test(opened.usage), '显示占用容量与存储说明：' + opened.usage.slice(0, 40));

    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    ok(await page.evaluate(() => document.getElementById('projModal').hidden) === true, 'Esc 可关闭弹层');

    await page.click('#btnProjOpen');
    await page.waitForTimeout(200);
    await page.fill('.projname', '改过名的项目');
    await page.locator('.projname').press('Enter');
    await page.waitForTimeout(300);
    const renamed = await page.evaluate(() => ({
      inMem: window.__proj.list[0].name,
      inLS: JSON.parse(localStorage.getItem('lsw.projects.v1'))[0].name
    }));
    ok(renamed.inMem === '改过名的项目' && renamed.inLS === '改过名的项目', '改名已同步内存与 localStorage');

    await page.evaluate(() => { window.confirm = () => true; });
    await page.click('.projitem button[data-act="del"]');
    await page.waitForTimeout(600);
    const after = await page.evaluate(async () => ({
      n: window.__proj.list.length,
      ls: JSON.parse(localStorage.getItem('lsw.projects.v1') || '[]').length,
      empty: document.getElementById('projEmpty').style.display,
      idbLeft: await new Promise(res => {
        const req = indexedDB.open('lyric-sheet-projects', 2);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['images','meta'], 'readonly');
          const c1 = tx.objectStore('images').count();
          const c2 = tx.objectStore('meta').count();
          let n1 = -1, n2 = -1;
          c1.onsuccess = ()=>{ n1 = c1.result; };
          c2.onsuccess = ()=>{ n2 = c2.result; };
          tx.oncomplete = ()=> res(n1 + n2);
          tx.onerror = ()=> res(-1);
        };
        req.onerror = () => res(-1);
      })
    }));
    ok(after.n === 0 && after.ls === 0, '删除项目并同步落盘');
    ok(after.empty === 'block', '删空后显示空态引导');
    ok(after.idbLeft === 0, 'IndexedDB 里的图片也一并清除（不留垃圾）');
    await page.click('#projClose');
  }

  console.log('\n[5] 更新项目：用当前画布覆盖');
  {
    await page.evaluate(() => window.drawSample());
    await page.waitForFunction(() => window.__state.rows.length === 2);
    const r = await page.evaluate(async () => {
      window.__state.rows[0].text = '更新后的第一行';
      window.__state.rows[0].mode = 'replace';
      window.__state.rows[1].text = '更新后的第二行';
      window.__state.rows[1].mode = 'replace';
      const p = await window.__projCreate('待更新项目');
      window.__state.rows[0].text = '又改了第一行';
      window.__state.rows[1].text = '又改了第二行';
      await window.__projUpdate(p.id);
      // 从 IndexedDB 读回内容核对
      const got = await new Promise(res => {
        const req = indexedDB.open('lyric-sheet-projects', 2);
        req.onsuccess = () => {
          const db = req.result;
          const g = db.transaction('meta','readonly').objectStore('meta').get(p.id);
          g.onsuccess = ()=> res(g.result || null);
          g.onerror = ()=> res(null);
        };
        req.onerror = ()=> res(null);
      });
      const q = window.__proj.list[0];
      return { t0: got && got.rows[0].text, t1: got && got.rows[1].text,
               updated: q.updatedAt > q.createdAt, size: q.size, nRows: q.nRows };
    });
    ok(r.t0 === '又改了第一行' && r.t1 === '又改了第二行', '项目内容已用当前画布更新');
    ok(r.updated, '更新时间戳已刷新');
    ok(r.size > 0 && r.nRows === 2, '索引里的体积与行数同步更新');
  }

  console.log('\n[6] 导出项目文件（含原图，可再导入）');
  {
    const dl = page.waitForEvent('download');
    await page.evaluate(async () => {
      const id = window.__proj.list[0].id;
      await window.__projExportFile(id);
    });
    const download = await dl;
    const path1 = await download.path();
    const raw = JSON.parse(fs.readFileSync(path1, 'utf8'));
    ok(raw.kind === 'lyric-sheet-project', '导出文件结构正确');
    ok(raw.name && raw.img && raw.img.url, '含项目名与图片');
    ok(raw.rows.length === 2 && raw.rows[0].text === '又改了第一行', '含歌词行内容');
    ok(raw.opts && typeof raw.opts.size === 'number', '含排版参数');
    ok(/^data:image\//.test(raw.img.url), '导出图为 PNG 原图（无损）');
    ok(/歌谱项目_/.test(download.suggestedFilename()), '文件名可读：' + download.suggestedFilename());

    const n0 = await page.evaluate(() => window.__proj.list.length);
    await page.setInputFiles('#projFile', path1);
    await page.waitForTimeout(900);
    const n1 = await page.evaluate(() => ({
      n: window.__proj.list.length,
      top: window.__proj.list[0].name,
      nRows: window.__proj.list[0].nRows,
      lsHasBig: /data:image\/(webp|png);base64,[A-Za-z0-9+/]{2000,}/.test(localStorage.getItem('lsw.projects.v1') || '')
    }));
    ok(n1.n === n0 + 1, '导入后项目数 +1');
    ok(n1.top === raw.name && n1.nRows === 2, '导入的项目内容与导出时一致');
    ok(n1.lsHasBig === false, '导入的图片也落进 IndexedDB（不再撑爆 localStorage）');
  }

  console.log('\n[7] 旧存档迁移：dataURL 图片自动搬进 IndexedDB');
  {
    await page.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 300; c.height = 120;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, 300, 120);
      g.fillStyle = '#000'; g.font = '24px "SimSun",serif';
      g.fillText('旧版存档', 20, 60);
      const list = JSON.parse(localStorage.getItem('lsw.projects.v1') || '[]');
      list.push({
        v:1, id:'legacy1', name:'旧版存档', createdAt:Date.now(), updatedAt:Date.now(),
        img:{ w:300, h:120, k:1, url:c.toDataURL('image/png') },
        bands:[], rows:[{ bidx:0, y0:0, y1:10, chars:[], mode:'replace', text:'旧歌词', prefix:'', headMode:'auto' }],
        opts:{}
      });
      localStorage.setItem('lsw.projects.v1', JSON.stringify(list));
    });
    const before = await page.evaluate(() => (localStorage.getItem('lsw.projects.v1') || '').length);
    await page.reload();
    await page.waitForFunction(() => !!window.__state);
    await page.waitForFunction(() => window.__proj && window.__proj.list.length > 0);
    await page.waitForTimeout(1200);
    const after = await page.evaluate(() => ({
      lsLen: (localStorage.getItem('lsw.projects.v1') || '').length,
      legacy: (() => { const p = window.__proj.list.find(x => x.id === 'legacy1'); return p ? { hasImg: p.hasImg, nRows: p.nRows, hasUrl: !!p.img, hasInline: !!p.inline } : null; })()
    }));
    ok(after.legacy !== null, '旧项目仍在列表中');
    ok(after.legacy.hasImg === true && after.legacy.nRows === 1, '旧项目的摘要已搬进精简索引');
    ok(after.legacy.hasUrl === false && after.legacy.hasInline === false, 'localStorage 里不再留图片副本（空间已释放）');
    ok(after.lsLen < before, `localStorage 占用下降：${before} → ${after.lsLen} 字节`);

    const opened = await page.evaluate(async () => {
      await window.__projOpen('legacy1');
      await new Promise(r => setTimeout(r, 700));
      return { imgW: window.__state.IW, text: window.__state.rows[0] && window.__state.rows[0].text };
    });
    ok(opened.imgW === 300 && opened.text === '旧歌词', '迁移后的项目可正常打开，歌词保留');
  }

  console.log('\n[8] 先建项目 → 改词 → 自动保存 → 刷新后仍在');
  {
    // 从零开始：新建一个空项目（还没载入歌谱）
    await page.evaluate(async () => {
      localStorage.removeItem('lsw.projects.v1');
      window.__proj.list.length = 0;
      window.__proj.curId = null;
    });
    await page.reload();
    await page.waitForFunction(() => !!window.__state);
    await page.waitForTimeout(500);

    // 空状态引导里有「新建项目」入口
    const guide = await page.evaluate(() => ({
      btn: !!document.getElementById('btnGuideProject'),
      steps: document.querySelectorAll('#emptyGuide .step').length,
      tag: document.getElementById('curProjTag').textContent
    }));
    ok(guide.btn, '空状态引导提供「新建项目」入口');
    ok(guide.steps === 3, '主路径仍是 3 步（未破坏原有引导结构）');
    ok(/未归属/.test(guide.tag), '顶栏提示当前未归属项目：' + guide.tag);

    // 新建空项目
    await page.click('#btnGuideProject');
    await page.waitForTimeout(300);
    await page.fill('#projNameInput', '先建后改');
    await page.click('#btnProjSave');
    await page.waitForTimeout(800);
    const created = await page.evaluate(() => ({
      n: window.__proj.list.length,
      cur: !!window.__proj.curId,
      hasImg: !!(window.__proj.list[0] && window.__proj.list[0].hasImg),
      tag: document.getElementById('curProjTag').textContent,
      modalHidden: document.getElementById('projModal').hidden
    }));
    ok(created.n === 1 && created.cur, '空项目也能先建起来（先立项、后载图）');
    ok(created.hasImg === false, '空项目标记为「还没有歌谱图片」');
    ok(/先建后改/.test(created.tag), '顶栏徽标切换为当前项目：' + created.tag);
    ok(created.modalHidden, '创建后回到工作区');

    // 载入歌谱（图片归属当前项目）
    await page.evaluate(() => window.drawSample());
    await page.waitForFunction(() => window.__state.rows.length === 2);
    await page.waitForTimeout(500);

    // 改歌词 → 自动保存
    await page.evaluate(() => {
      window.__state.rows[0].text = '先建项目后改的第一行';
      window.__state.rows[0].mode = 'replace';
      window.__render();
    });
    await page.waitForTimeout(3000);
    const saved = await page.evaluate(async () => {
      const p = window.__proj.list[0];
      const got = await new Promise(res => {
        const req = indexedDB.open('lyric-sheet-projects', 2);
        req.onsuccess = () => {
          const db = req.result;
          const g = db.transaction('meta','readonly').objectStore('meta').get(p.id);
          g.onsuccess = ()=> res(g.result || null);
          g.onerror = ()=> res(null);
        };
        req.onerror = ()=> res(null);
      });
      const hasImg = await new Promise(res => {
        const req = indexedDB.open('lyric-sheet-projects', 2);
        req.onsuccess = () => {
          const db = req.result;
          const g = db.transaction('images','readonly').objectStore('images').get(p.id);
          g.onsuccess = ()=> res(!!g.result);
          g.onerror = ()=> res(false);
        };
        req.onerror = ()=> res(false);
      });
      return { text: got && got.rows[0].text, hasImg, updated: p.updatedAt > p.createdAt };
    });
    ok(saved.text === '先建项目后改的第一行', '改词后自动写回项目（无需手动保存）');
    ok(saved.hasImg, '载入的歌曲图也存进了该项目');
    ok(saved.updated, '更新时间戳已刷新');

    // 刷新后仍在
    await page.reload();
    await page.waitForFunction(() => !!window.__state);
    await page.waitForTimeout(700);
    const reopened = await page.evaluate(async () => {
      await window.__projOpen(window.__proj.list[0].id);
      await new Promise(r => setTimeout(r, 700));
      return { text: window.__state.rows[0].text, tag: document.getElementById('curProjTag').textContent };
    });
    ok(reopened.text === '先建项目后改的第一行', '刷新后重新打开项目，歌词还在：' + reopened.text);
    ok(/先建后改/.test(reopened.tag), '顶栏徽标恢复为该项目');
  }

  console.log('\n[9] 存储健壮性：旧数据清空 + 连续建项目不报「空间已满」');
  {
    // 模拟「上一版把大图与坐标堆在 localStorage」的老存档（约 1.2MB）
    await page.evaluate(() => {
      const big = 'A'.repeat(900 * 1024);
      const list = [{
        v:1, id:'fat1', name:'胖旧项目', createdAt:Date.now(), updatedAt:Date.now(),
        img:{ w:600, h:300, k:1, url:'data:image/png;base64,' + big },
        bands:[{ idx:0, y0:0, y1:20, slots:[{x0:1,x1:9,y0:0,y1:20,w:8,h:20,isChar:true}] }],
        rows:[{ bidx:0, y0:0, y1:20, chars:[{x0:1,x1:9,y0:0,y1:20,w:8,h:20,isChar:true}], mode:'replace', text:'旧歌词', prefix:'', headMode:'auto' }],
        opts:{ size:32 }
      }];
      localStorage.setItem('lsw.projects.v1', JSON.stringify(list));
    });
    const before = await page.evaluate(() => (localStorage.getItem('lsw.projects.v1') || '').length);
    await page.reload();
    await page.waitForFunction(() => !!window.__state);
    await page.waitForTimeout(1500);
    const after = await page.evaluate(() => ({
      lsLen: (localStorage.getItem('lsw.projects.v1') || '').length,
      n: window.__proj.list.length,
      fat: !!window.__proj.list.find(x => x.id === 'fat1')
    }));
    ok(after.fat, '胖旧项目仍在列表中（没丢数据）');
    ok(after.lsLen < before / 2, `localStorage 占用大幅下降：${before} → ${after.lsLen} 字节`);

    // 连续建 30 个项目，索引始终很小，不会触发「空间已满」
    const bulk = await page.evaluate(async () => {
      const msgs = [];
      for (let i = 0; i < 30; i++) {
        const p = await window.__projCreate('批量' + i);
        if (!p) { msgs.push('fail@' + i); break; }
      }
      return {
        n: window.__proj.list.length,
        lsLen: (localStorage.getItem('lsw.projects.v1') || '').length,
        failed: msgs
      };
    });
    ok(bulk.failed.length === 0, '连续新建 30 个项目全部成功（无「空间已满」）');
    ok(bulk.n >= 30, `项目数达到 ${bulk.n}`);
    ok(bulk.lsLen < 60 * 1024, `索引占用仍很小：${bulk.lsLen} 字节（30 个项目）`);
  }

  console.log('\n[10] 快捷键与空态守卫');
  {
    await page.keyboard.press('Control+Shift+S');
    await page.waitForTimeout(300);
    const s = await page.evaluate(() => ({
      hidden: document.getElementById('projModal').hidden,
      form: document.getElementById('projForm').hidden
    }));
    ok(s.hidden === false, 'Ctrl+Shift+S 打开项目面板');
    ok(s.form === false, '快捷键同时进入新建表单');
    await page.click('#btnProjCancel');
    await page.click('#projClose');
  }

  ok(errors.length === 0, '全程零 JS 错误' + (errors.length ? '：' + errors.slice(0, 3).join(' | ') : ''));

  await browser.close();
  console.log(`\n========== 项目管理测试：${pass} 通过 / ${fail} 失败 ==========`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERR', e); process.exit(1); });
