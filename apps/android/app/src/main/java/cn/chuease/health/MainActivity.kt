package cn.chuease.health

import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.text.InputType
import android.view.View
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private const val PRIVACY = "仅在你主动点击同步时，读取所选指标截至最近整点的 24 小时摘要和来源应用，" +
    "发送到你配对的杵韵轻养服务器，供关联设备复盘。手机不缓存健康记录。可随时撤回读取权限，" +
    "已同步的数据可在网页设置中清档。原始数据由系统健康中心管理。"

class PrivacyActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(TextView(this).apply {
            text = "健康数据使用说明\n\n$PRIVACY"
            textSize = 18f
            setPadding(48, 150, 48, 64)
        })
    }
}

class MainActivity : ComponentActivity() {
    private lateinit var sync: SyncClient
    private lateinit var notice: TextView
    private lateinit var address: EditText
    private lateinit var code: EditText
    private lateinit var consent: CheckBox
    private val choices = linkedMapOf<String, CheckBox>()
    private val controls = mutableListOf<View>()
    private val permissionRequest = registerForActivityResult(
        PermissionController.createRequestPermissionResultContract()
    ) { granted ->
        notice.text = if (granted.isEmpty()) "未授权读取。可在系统健康中心查看权限。"
            else "已授予 ${granted.size} 项权限，点击同步后才会发送数据。"
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        sync = SyncClient(this)
        val gap = (resources.displayMetrics.density * 22).toInt()
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(gap, gap, gap, gap)
        }
        val page = ScrollView(this).apply {
            setBackgroundColor(Color.rgb(247, 250, 247))
            addView(content)
            ViewCompat.setOnApplyWindowInsetsListener(this) { view, insets ->
                val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                insets
            }
        }
        fun label(title: String, size: Float = 16f) = TextView(this).apply {
            text = title
            textSize = size
            setTextColor(Color.rgb(23, 72, 64))
            setPadding(0, gap / 2, 0, gap / 2)
            content.addView(this)
        }
        fun action(title: String, block: () -> Unit) = Button(this).apply {
            text = title
            setOnClickListener { block() }
            controls.add(this)
            content.addView(this)
        }
        label("杵韵轻养 · 健康同步", 25f)
        label("在网页「连接设备」中复制配对码。配对后，本机将与该档案共享健康摘要。", 15f)
        address = EditText(this).apply {
            hint = "HTTPS 服务器地址"
            setText(sync.server)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            content.addView(this)
        }
        code = EditText(this).apply {
            hint = "一次性配对码"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            isSaveEnabled = false
            content.addView(this)
        }
        action("确认配对并切换档案") {
            val target = address.text.toString()
            val token = code.text.toString()
            consent.isChecked = false
            perform {
                sync.pair(target, token)
                "已连接 ${sync.server}。请勾选要同步的指标。"
            }
            code.text.clear()
        }
        label("选择同步项目", 20f)
        mapOf(readSteps to "步数", readSleep to "睡眠记录时段", readHeart to "心率样本均值")
            .forEach { (permission, title) ->
                choices[permission] = CheckBox(this).apply {
                    text = title
                    content.addView(this)
                }
            }
        label(PRIVACY, 15f)
        consent = CheckBox(this).apply {
            text = "同意将勾选的摘要和来源发送给配对服务器"
            isSaveEnabled = false
            content.addView(this)
        }
        notice = label(if (sync.canSync()) "已配对 ${sync.server}" else "请先配对真实档案。")
        action("申请所选读取权限") {
            val selected = selectedPermissions()
            if (selected.isNotEmpty()) permissionRequest.launch(selected)
        }
        action("同步近 24 小时摘要") {
            val selected = selectedPermissions()
            if (selected.isNotEmpty()) perform {
                val labels = sync.sync(HealthConnectClient.getOrCreate(applicationContext), selected)
                if (labels.isEmpty()) "上游暂无可读取记录，请确认手环应用已同步。"
                else "已同步${labels.joinToString("、")}。请在网页复盘页查看。"
            }
        }
        action("撤回全部健康读取权限") {
            consent.isChecked = false
            perform {
                HealthConnectClient.getOrCreate(applicationContext).permissionController.revokeAllPermissions()
                "本应用的健康读取权限已撤回。"
            }
        }
        controls.addAll(choices.values)
        controls.addAll(listOf(address, code, consent))
        setContentView(page)
    }

    private fun selectedPermissions(): Set<String> {
        val selected = choices.filterValues { it.isChecked }.keys
        notice.text = when {
            !sync.canSync() || sync.server != address.text.toString().trim().trimEnd('/') ->
                "请先配对上方地址的真实档案。"
            HealthConnectClient.getSdkStatus(this) != HealthConnectClient.SDK_AVAILABLE ->
                "当前设备的 Health Connect 不可用，请安装或更新服务。"
            selected.isEmpty() -> "请至少选择一项数据。"
            !consent.isChecked -> "请先阅读并确认健康数据使用说明。"
            else -> return selected
        }
        return emptySet()
    }

    private fun perform(task: suspend () -> String) {
        lifecycleScope.launch {
            controls.forEach { it.isEnabled = false }
            notice.text = "正在处理…"
            try {
                notice.text = withContext(Dispatchers.IO) { task() }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                notice.text = when (error) {
                    is IllegalArgumentException, is IllegalStateException -> error.message
                    is SecurityException -> "健康读取权限已变化，请重新授权。"
                    else -> "操作未完成。请核对网络、服务器地址和健康中心状态后重试。"
                }
            } finally {
                controls.forEach { it.isEnabled = true }
            }
        }
    }
}
