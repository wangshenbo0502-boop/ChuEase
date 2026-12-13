import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Laptop, Smartphone, RefreshCw } from 'lucide-react'
import { request, describe } from './api'
import { type Device, type Identity, type Session } from './model'
import { Dialog } from './ui'
import { send, isActive } from './Practice'

export function Pairing({
  user,
  token,
  session,
  close,
  onTransfer,
}: {
  user: Identity
  token: string
  session: Session | null
  close: () => void
  onTransfer: (s: Session) => void
}) {
  const [code, setCode] = useState('')
  const [entry, setEntry] = useState(token)
  const [devices, setDevices] = useState<Device[]>([])
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(!!token)
  const [busy, setBusy] = useState(false)
  const [expires, setExpires] = useState('')
  const [target, setTarget] = useState<Device>()
  async function generate() {
    setError('')
    try {
      const data = await request<{ token: string; expires_at: string }>('/pairings', 'POST')
      setExpires(new Date(data.expires_at).toLocaleTimeString())
      setCode(data.token)
    } catch (e) {
      setError(describe(e))
    }
  }
  useEffect(() => {
    if (token) return
    void generate()
    const load = () =>
      request<Device[]>('/devices')
        .then(setDevices)
        .catch((e) => setError(describe(e)))
    void load()
    const timer = setInterval(load, 1800)
    return () => clearInterval(timer)
  }, [token])
  async function join() {
    if (!confirm) {
      setConfirm(true)
      return
    }
    setBusy(true)
    try {
      await request('/pairings/redeem', 'POST', { token: entry.trim(), confirm_switch: true })
      location.replace(location.pathname)
    } catch (e) {
      setError(describe(e))
      setBusy(false)
    }
  }
  async function transfer(d: Device) {
    if (!session) return
    setBusy(true)
    try {
      onTransfer(await send(session, 'handoff', { target_device_id: d.id }))
    } catch (e) {
      setError(describe(e))
      setBusy(false)
    }
  }
  return (
    <Dialog title={confirm ? '确认加入设备档案' : '连接设备'} close={close}>
      {confirm ? (
        <p className="note">
          加入后，这台设备将切换到对方的档案，共享练习和健康记录。原档案不会合并。已注册账号可以重新登录找回。访客档案若没有其他设备，原记录将被清除。
        </p>
      ) : (
        <>
          {devices
            .filter((d) => d.id !== user.device.id)
            .map((d) => (
              <div className="line" key={d.id}>
                {d.type === 'pc_web' ? <Laptop /> : <Smartphone />}
                <span>
                  {d.name} · {d.id.slice(0, 4)}
                </span>
                {d.type !== 'android' &&
                  session &&
                  isActive(session) &&
                  user.device.id === session.owner_device && (
                    <button className="secondary" onClick={() => setTarget(d)}>
                      移交练习
                    </button>
                  )}
              </div>
            ))}
          {target && (
            <div className="note">
              <p>
                确认转交给 {target.name} · {target.id.slice(0, 4)}？练习将在对方设备上暂停，等待继续。
              </p>
              <button className="primary" disabled={busy} onClick={() => transfer(target)}>
                确认转交
              </button>
            </div>
          )}
          <div className="qr">
            {code && <QRCodeSVG size={154} marginSize={2} value={location.origin + '/#pair=' + code} />}
            <div>
              <b>用另一台设备扫码</b>
              <p>配对码仅使用一次，有效至 {expires}。</p>
              <button className="text-button" onClick={generate}>
                <RefreshCw size={16} />
                刷新配对码
              </button>
            </div>
          </div>
          {['localhost', '127.0.0.1'].includes(location.hostname) && (
            <p className="note">
              本机地址仅供本机使用。手机配对时，请先让两端打开同一个可访问的局域网或 HTTPS 地址。
            </p>
          )}
          <label>
            本机配对码
            <input readOnly value={code} onFocus={(e) => e.target.select()} />
          </label>
        </>
      )}
      <label>
        另一台设备的配对码
        <input
          value={entry}
          onChange={(e) => setEntry(e.target.value)}
          placeholder="粘贴配对码"
          maxLength={256}
        />
      </label>
      <button className="primary full" disabled={!entry.trim() || busy} onClick={join}>
        {confirm ? '确认切换并配对' : '加入另一台设备'}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  )
}
