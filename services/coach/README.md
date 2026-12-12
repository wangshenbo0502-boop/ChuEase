# 可选的实时中文语音陪练

工作进程通过 LiveKit 接入麦克风音轨，使用 Silero VAD 检测说话、OpenAI 流式中文转写与语音合成。语音服务会收到音频，合成服务会收到预设文字。部署前将实际服务商和用途告诉使用者，并在用户同意后再开启。浏览器相机预览始终在本机处理。没有通话服务时可直接用字幕与浏览器语音。

## 在仓库根目录启动

使用 Python 3.11～3.13 独立虚拟环境。先配置一个启用 LiveKit Agents 自动调度的独立项目。API 和本进程使用同一组 `LIVEKIT_URL`、`LIVEKIT_API_KEY`、`LIVEKIT_API_SECRET` 环境变量，语音工作进程另需 `OPENAI_API_KEY`。这些密钥只放在服务端。可选 `ASR_MODEL`、`TTS_MODEL` 和 `TTS_VOICE` 的默认值分别是 `gpt-4o-mini-transcribe`、`gpt-4o-mini-tts` 和 `coral`。替换时确认所选模型支持实时转写或语音指令。

```sh
python -m pip install -r services/coach/requirements.txt
python -m services.coach.worker start
```

只接受 `chuease-` 前缀的练习房间，自动调度的工作进程身份固定为 `chuease-coach`。首位用户票据中的 `plan_id`、`mode`、`elapsed_ms` 和 `issued_at` 决定是否加入及从哪一段接续。服务器时钟须同步。Web 和语音工作进程共用 [跟练脚本](cues.json)，开始时间为第 0、20、60、100、150 秒。

## 通话验收

在 HTTPS 或 localhost 上用语音模式开始练习。中途选择实时陪练，确认同意后应订阅到陪练音轨，并从当前段开始听到引导。说“还剩多久”“再说一遍”可测试回复。说“结束”或“我现在头晕”时，语音端停止继续播报，以可靠数据消息向当前设备发送 `chuease.control` 主题、正文 `stop` 或 `risk_stop`。页面接收后走与按钮一致的业务停止流程。保留本地停止按钮，语音识别存在延迟和误判可能。挂断、交接、暂停和清档后检查麦克风指示及房间断开情况。

项目关闭 Agent 会话录制和文本轨道。生产环境使用 `start`，在部署侧另行核对 LiveKit、语音提供商日志与保留设置。部署前需在真实网络上验证音轨、转写延迟和数据消息，单元测试无法替代在线通话验收。
