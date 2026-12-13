# 杵韵·轻养

给大学生的三分钟中式轻养生系统。电脑与手机浏览器使用同一套界面，扫码配对后能把正在进行的休息交给另一端，在原来的阶段继续。所有练习都可以静音完成。

| 杵针轻养 | 太极轻养 | 八段锦轻养 |
| --- | --- | --- |
| ![杵针文化插画](apps/web/public/art/chu.webp) | ![太极文化插画](apps/web/public/art/taiji.webp) | ![八段锦文化插画](apps/web/public/art/ba.webp) |
| **空中点叩**，指尖轻点、停顿和绕圈，适合课桌旁的小空间 | **坐姿云手**，在身前交替划弧，按自己的节奏缓慢移动 | **坐姿托举**，轻托双掌再缓缓放下，自由调整幅度 |

三项均为校园场景自编短练习。文化小馆提供传统出处。首页还可选择静默休息和睡前放松。用户能随时停止，出现不适时可点“我不舒服，立即停止”。

## 从仓库启动

建议使用 Python 3.13 和 Node.js 24，在仓库根目录打开 PowerShell。命令按顺序执行。

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r services/api/requirements.txt
npm.cmd --prefix apps/web ci
npm.cmd --prefix apps/web run build
.\.venv\Scripts\python.exe -m uvicorn services.api.main:app --port 8765
```

打开[本机首页](http://127.0.0.1:8765/)。首次访问自动建档，SQLite 保存记录。若要试用模拟数据，在独立浏览器配置文件中打开[演示入口](http://127.0.0.1:8765/?mode=demo)，进入“专注计时”，选择“模拟专注 90 分钟”。已有档案优先按当前设备 Cookie 恢复。

## 试一次双端接续

1. 按[双端联网说明](开发文档/02-架构与运行环境.md)让手机与电脑访问同一服务。电脑点击“连接设备”，手机扫码并确认。切换前查看旧档案清除提示。
2. 电脑打开太极轻养，选择字幕或语音。点击“换设备”，选手机浏览器并确认转交。手机点击“接续本次练习”，确认进度后继续。
3. 手机结束并自评，电脑打开“轻养记录”核对时间线。页面同时支持手动健康摘要、来源标记、上课免打扰与清除档案。

## 接入与验证

- [前端与媒体](apps/web/src/)负责页面、练习控制、浏览器语音、可选振动、手部预览和素材播放器。相机须通过可信 HTTPS 或 localhost 访问。构建脚本将模型和 WASM 放在本地，模型下载受限时见运行说明。
- [业务 API](services/api/)负责推荐、设备配对、进度、停止、数据隔离与自评。[HTTP 契约](开发文档/openapi.json)含 19 个操作。运行 `python -m unittest services.api.test_api -v` 可用隔离数据库回归。
- [双端浏览器回归](apps/web/tests/flows.mjs)用两个独立浏览器上下文验证三路线接续、复盘和异常回退。按[隔离验收说明](开发文档/07-开发迭代与验收.md#在本机复现双端回归)启动专用测试服务，运行 `npm.cmd --prefix apps/web run test:e2e -- --timed`。
- [实时语音工作进程](services/coach/README.md)需另行配置 LiveKit、语音识别与合成服务。网页基础功能无需这些密钥。摄像头掌部参考区仅在本机处理。
- [Android 健康同步端](apps/android/README.md)面向 Health Connect，需真实档案、受信任的 HTTPS 服务和用户授权。练习在手机浏览器中进行。
- 项目方确认的白模可按[素材清单约定](开发文档/06-双端接入与素材接口.md)导入。当前随附的水墨插画仅作栏目封面。

完整开发说明从[工作 AI 入口](开发文档/00-工作AI从这里开始.md)开始，逐项测试见[验收与演示](开发文档/07-开发迭代与验收.md)。
