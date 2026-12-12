# Android 健康同步伴侣

这个独立应用把系统健康中心的只读聚合摘要同步到 PC 和手机网页共用的档案。练习、反馈和设备接续使用网页。上游手环应用需要支持向 Health Connect 写入记录。

## 构建和安装

使用 Android Studio 打开本目录，或准备 JDK 17／21、Gradle 8.11.1、Android SDK Platform 36、Build-Tools 35.0.0，设置 `ANDROID_HOME` 后在本目录运行下列命令。

```sh
gradle :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

调试包名为 `cn.chuease.health`。应用最低支持 Android 9。设备需要能使用 Health Connect；Android 13 及以下通常还需独立安装健康中心。[Health Connect 可用性](https://developer.android.com/health-and-fitness/health-connect/availability)

## 操作与验收

1. 在 PC 或手机网页中使用真实档案，打开“连接设备”并复制一次性配对码。手机需要能访问同一服务，使用受设备信任的 HTTPS 根地址，例如 `https://campus.example.org`。应用禁止明文和自动重定向。
2. 在伴侣端输入地址和配对码，点“确认配对并切换档案”。系统生成的 Android 凭证保存在 Android Keystore 加密的本机私有存储中。配对到演示档案时禁用读取和上传。
3. 勾选需要的步数、睡眠记录时段、心率样本均值，阅读并确认用途后申请系统权限。允许部分指标即可。点击“同步近 24 小时摘要”时仅读取本次勾选且当前获准的项目。缺少记录时不填零，不在后台同步。
4. 到网页复盘页核对来源和时间。每项按最近完整整点往前计算 24 小时，单独调用系统聚合，保留来源应用包名。多来源以平台聚合口径为准。相同时间窗与来源重复上传覆盖同一记录，中断后可重试。移动窗口之间的步数不可求和。
5. 在伴侣中撤回读取权限。再次同步时应要求重新授权。在网页确认清档后，伴侣下次发起受保护的同步请求应提示配对失效。网页清档不会删除系统健康中心的源记录。

真机验证须记录 Android 和 Health Connect 版本、上游数据是否存在、三项权限分别允许与拒绝时的结果，以及跨端时间线截图。APK 静态检查只能确认权限声明和签名。
