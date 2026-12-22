# 开发与测试

感谢愿意改进这个用户脚本。这里记录当前仓库的开发方式；面向使用者的功能说明在 [README](README.md)。

## 项目文件

| 路径 | 用途 |
| --- | --- |
| `bili-history-batch-toggle.user.js` | 可直接安装的单文件用户脚本，不依赖构建步骤 |
| `test/run-tests.mjs` | Playwright 真实 Chromium 交互测试 |
| `test/fixture.html` | 不联网、不登录的历史记录页复刻与原生勾选模拟 |
| `test/capture.mjs` | 生成界面预览图到 `test/artifacts/`（该目录不提交） |
| `assets/preview.png` | README 中使用的界面预览 |

## 运行测试

需要 Node.js 20 或更高版本，以及本机已安装的 Chrome 或 Edge。

```powershell
npm install
npm test
```

默认查找 Windows 上常见位置的 Chrome/Edge。其他系统或自定义安装位置可设置环境变量 `BHBT_BROWSER` 指向浏览器可执行文件：

```powershell
$env:BHBT_BROWSER = 'C:\path\to\chrome.exe'
npm test
```

测试会启动一个本机临时 HTTP 服务和无头 Chromium，不会访问 B 站或使用任何账号。当前共 16 个用例，覆盖：

- 矩形拖拽的实时预览、回缩撤销、最终只切换仍保留预览的卡片；
- 矩形自动滚动时起点锚定文档坐标、新加载记录纳入预览、失焦与离开热区停滚；
- 首尾预览、双向区间、多段操作、端点撤回和外部修改保护；
- 首次与后续默认模式、面板拖动/位置持久化/视口限制、收起与展开；
- 停止和 `Esc` 清空手动预选与脚本切换混合的全部已加载勾选，清空后可原生重选；
- 扩大后的矩形光标与起框区域，脚本面板和原生操作按钮仍可点击；
- 收起状态下的操作、尾随点击抑制，以及脚本绝不代替用户点击原生全选/删除/退出。

## 重新生成界面预览

```powershell
npm run capture
```

截图输出到 `test/artifacts/`。选择要随仓库交付的预览，更新 `assets/preview.png` 后一起提交。

## 修改脚本时

- 脚本元数据的版本号与 `package.json` 保持一致；行为或元数据有变更时更新版本号。
- `@downloadURL` 和 `@updateURL` 指向 `main` 分支上的 `bili-history-batch-toggle.user.js`；发布到 `main` 后更新源即可获取新版本。
- 匹配规则按路径收窄到 `bilibili.com` 的 `/history` 页面，避免在 API、投稿、直播等其他 B 站页面注入脚本。
- 所有自动点击只允许发生在历史卡片的 `.checkbox-mask`；不要增加代替用户点击“全选”“删除”“退出管理”的逻辑。
- 原生勾选更新是异步的。新增勾选操作时，复用等待真实 `.bili-card-checkbox--checked` 状态翻转和仅重试未变化卡片的事务方式，避免对 Vue 尚未更新的 DOM 连点两次。
- 不要提交 `node_modules/`、`test/artifacts/` 或测试日志；`.gitignore` 已包含这些路径。

提交改动前请运行：

```powershell
node --check bili-history-batch-toggle.user.js
npm test
```

如果改动涉及界面或交互，也请同步更新 README 中的使用方法与 `assets/preview.png`。
