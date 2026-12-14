# 运行 SubQ Synth（最短路径）

你需要两样东西：

1. **Node.js 20 或更新版本**：到 https://nodejs.org 下载 LTS 版，一路下一步安装。
2. **一个模型 API Key**：SubQ（https://console.subq.ai）或任意 OpenAI 兼容服务（OpenAI、DeepSeek、Ollama 等）。

## macOS

1. 解压 zip。
2. 双击 `start.command`。第一次会自动安装依赖并构建，可能需要几分钟，请等终端里出现地址。
3. 浏览器会自动打开 http://127.0.0.1:3250 。点右上角「设置」，粘贴 API Key，保存。
4. 右侧「工作区」里选择或拖入一个代码文件夹，点「自动合成」。

如果双击没反应或被系统拦截：右键 `start.command` →「打开」；或在终端里：

```bash
cd 解压后的目录
./start.command
```

## Windows

1. 解压 zip。
2. 双击 `start.bat`，等待浏览器打开 http://127.0.0.1:3250 。
3. 在「设置」里填 API Key，右侧导入文件夹。

## 手动方式（任何系统）

```bash
npm install
npm run dev
# 打开 http://127.0.0.1:3250
```

没有 API Key 也能打开界面、浏览文件、看主题和设置，只是不能真正调用模型。

## English (short)

1. Install Node.js 20+.
2. Unzip, then double-click `start.command` (macOS) or `start.bat` (Windows), or run `npm install && npm run dev`.
3. Open http://127.0.0.1:3250, paste a model API key in Settings, import a folder on the right, and press Auto-synthesize.
