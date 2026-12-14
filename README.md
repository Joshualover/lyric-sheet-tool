# 歌谱歌词替换工具

在歌谱截图上**逐行替换歌词**的纯前端工具。整个应用是**单个 HTML 文件**——双击即用，不需要安装、不需要服务器、不联网也能跑。

![界面](docs/preview.png)

## 能做什么

- **载入歌谱图片**：拖拽 / 粘贴（Ctrl+V）/ 选择文件，或一键载入内置示例歌谱
- **自动切分歌词行**：按行检测并切分，配合逐行识别
- **三种识别通道**
  - 本地 OCR（Tesseract.js，浏览器内运行）
  - 云端 OCR（OCR.space / 百度 / 阿里等）
  - AI 大模型识别（OpenAI 兼容接口）
- **逐行替换歌词**：每行可单独设置「替换 / 保留」模式、行首去留、段号增删
- **排版微调**：字体、字号、颜色、字间距、行间距、背景处理（擦除 / 净化 / 二值化）
- **导出成果**：导出 PNG，或直接复制到系统剪贴板（可直接粘进微信 / 文档 / PPT）
- **项目管理**：项目存成本地 JSON 文件，可导出 / 导入跨设备继续改

## 快速开始

```bash
# 直接打开（推荐，无需任何依赖）
open 歌谱歌词替换工具.html        # macOS
start 歌谱歌词替换工具.html       # Windows
xdg-open 歌谱歌词替换工具.html    # Linux
```

也可以起个本地静态服务器：

```bash
python -m http.server 8000
# 浏览器访问 http://localhost:8000/歌谱歌词替换工具.html
```

> 用 `file://` 直接打开即可完整使用。项目文件夹（本地 data）依赖 File System Access API，
> Chrome / Edge 支持，Firefox / Safari 会自动降级为「导出项目文件」。

## 快捷键

| 快捷键 | 功能 |
|---|---|
| `Ctrl+O` | 选择歌谱图片 |
| `Ctrl+V` | 粘贴剪贴板里的图片 |
| `Ctrl+C` | 复制处理后的图片到剪贴板 |
| `Ctrl+S` | 导出 PNG |
| `Ctrl+Shift+S` | 打开项目管理 |
| `Ctrl+Z` / `Ctrl+Shift+Z` | 撤销 / 重做 |

## 识别功能需要联网

本地 OCR 引擎在**首次使用**时需要从 CDN 下载约 19MB 的中文语言包；云端 OCR 与 AI 识别同样需要联网。
**歌谱处理、歌词替换、排版、导出、项目管理这些核心功能全部离线可用**——识别只是省事的入口，歌词完全可以手填。

## 项目结构

```
歌谱歌词替换工具.html   # 应用本体（单文件，含 HTML/CSS/JS）
run_all.sh              # 全量回归批跑脚本
*_test.js               # 23 套 Playwright 回归测试
UI重设计方案.md          # 界面设计方案
```

## 回归测试

测试基于 Playwright，覆盖布局、快捷键、复制、OCR 交互、项目管理、响应式等 23 个方面。

```bash
# 需要 Node.js + Playwright
npm i -g playwright && npx playwright install chromium

# 跑全部
bash run_all.sh

# 跑单个
node regression_test.js
```

> `run_all.sh` 里的 Node 路径会自动挑选本机最新版本；若你用 Windows 且没有 `bash`，
> 可直接 `node xxx_test.js` 逐个执行。

## 隐私

所有处理都在本地浏览器里完成，图片不会上传到任何服务器（除非你主动使用云端 OCR / AI 识别）。
项目数据也存在你自己的机器上。

## License

MIT
