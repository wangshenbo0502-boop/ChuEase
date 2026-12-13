import { useEffect, useState } from 'react'
import { Check, ChevronRight, MessageCircle, Volume2, VolumeX } from 'lucide-react'
import { describe, request } from './api'
import { Dialog } from './ui'
import { RecentSignals } from './Records'
import { clock, lessons, moods, stages, type Plan, type Recommendation, type Session } from './model'

type Props = {
  guidance: 'silent' | 'voice'
  plan?: Plan
  initial: string[]
  close: () => void
  started: (s: Session) => void
}
export function Setup({ plan, guidance, initial, close, started }: Props) {
  const [feelings, setFeelings] = useState(initial)
  const [scene, setScene] = useState('unknown')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<Recommendation>()
  const [mode, setMode] = useState(guidance)
  const [chosen, setChosen] = useState<Plan | undefined>(plan)
  const selected = chosen && lessons[chosen]
  const choice = result?.choices.find((x) => x.plan_id === chosen)
  const [turn, setTurn] = useState(1)
  function fetchChoices(preferred?: Plan, text = note) {
    return request<Recommendation>('/recommendations', 'POST', {
      feelings,
      scene,
      tool: text.includes('笔帽') ? 'cap' : 'none',
      sound_ok: mode === 'voice' ? 'yes' : 'no',
      turn,
      route: preferred ? lessons[preferred].route : 'any',
      space: 'seat',
      preferred_plan: preferred,
      utterance: text,
    })
  }
  async function recommend(preferred?: Plan, text = note) {
    setBusy(true)
    setError('')
    try {
      const rec = await fetchChoices(preferred, text)
      setResult(rec)
      if (rec.decision === 'clarify') setTurn(2)
      if (preferred && !rec.choices.some((c) => c.plan_id === preferred)) setChosen(undefined)
    } catch (e) {
      setError(describe(e))
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (plan) void recommend(plan)
  }, [plan])
  async function start() {
    if (!choice || !result) return
    setBusy(true)
    setError('')
    try {
      let approved = result
      if (!choice.modes.includes(mode)) {
        approved = await fetchChoices(choice.plan_id)
        setResult(approved)
        if (!approved.choices.some((c) => c.plan_id === choice.plan_id && c.modes.includes(mode))) {
          setMode('silent')
          setBusy(false)
          setError('当前条件适合静音练习，请确认后开始。')
          return
        }
      }
      const session = await request<Session>('/sessions', 'POST', {
        recommendation_id: approved.id,
        plan_id: choice.plan_id,
        mode,
      })
      started(session)
    } catch (e) {
      setError(describe(e))
      setBusy(false)
    }
  }
  function soundSwitch() {
    return (
      <div className="mode-row">
        {(['silent', 'voice'] as const).map((m) => (
          <button className="selector" key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
            {m === 'silent' ? <VolumeX /> : <Volume2 />}
            {m === 'silent' ? '静音字幕' : '语音引导'}
          </button>
        ))}
      </div>
    )
  }
  if (result?.decision === 'stop' || result?.decision === 'skip')
    return (
      <Dialog title={result.decision === 'stop' ? '先停下来' : '休息一下'} close={close}>
        <p>{result.message}</p>
        <button className="primary full" onClick={close}>
          我知道了
        </button>
      </Dialog>
    )
  return (
    <Dialog
      title={selected ? selected.title : result?.decision === 'choices' ? '为你推荐' : '选择此刻的状态'}
      close={busy ? undefined : close}
    >
      {selected ? (
        <div className="detail">
          <img className="detail-img" alt="" src={selected.image} />
          <h3>{selected.name} · 3 分钟</h3>
          <p>{choice?.reason ?? selected.description}</p>
          <details className="outline">
            <summary>预览五段{selected.route === 'any' ? '休息' : '练习'}</summary>
            <ol>
              {selected.steps.map(([title, detail], index) => (
                <li key={title}>
                  <time>{clock(stages[index])}</time>
                  <div>
                    <b>{title}</b>
                    <p>{detail}</p>
                  </div>
                </li>
              ))}
            </ol>
            <small>预览不计时，开始后可随时暂停或结束。</small>
          </details>
          <p className="note">
            {selected.route === 'any' ? '选一个有支撑的舒服姿势。' : '坐在稳固的椅子上，量力而行。'}
            出现疼痛、头晕等不适请立即停止。
          </p>
          {soundSwitch()}
          <button className="primary full" disabled={busy || !choice} onClick={start}>
            开始练习
          </button>
          {result && !plan && (
            <button className="text-button full" onClick={() => setChosen(undefined)}>
              换一项练习
            </button>
          )}
          {error && (
            <button className="text-button full" onClick={() => recommend(chosen)}>
              重新获取方案
            </button>
          )}
        </div>
      ) : result?.decision === 'choices' ? (
        <>
          <div className="rows">
            {result.choices.map(({ plan_id, reason }) => (
              <button className="choice" key={plan_id} onClick={() => setChosen(plan_id)}>
                <img alt="" src={lessons[plan_id].image} />
                <div>
                  <b>{lessons[plan_id].title}</b>
                  <p>{reason}</p>
                </div>
                <ChevronRight />
              </button>
            ))}
          </div>
          <button
            className="text-button full"
            onClick={() => {
              setResult(undefined)
              setTurn(1)
            }}
          >
            调整状态
          </button>
        </>
      ) : (
        <>
          <RecentSignals />
          <div className="options">
            {moods.map(({ id, label }) => (
              <button
                className="selector"
                key={id}
                aria-pressed={feelings.includes(id)}
                onClick={() =>
                  setFeelings(
                    feelings.includes(id) ? feelings.filter((v) => v !== id) : [...feelings, id],
                  )
                }
              >
                {label}
              </button>
            ))}
          </div>
          <h4>你现在在哪里？</h4>
          <div className="options">
            {Object.entries({ library: '图书馆', dorm: '宿舍', bedside: '床边', other: '其他' }).map(
              ([key, text]) => (
                <button
                  key={key}
                  className="selector"
                  aria-pressed={scene === key}
                  onClick={() => {
                    setScene(key)
                    if (key === 'library') setMode('silent')
                  }}
                >
                  {text}
                </button>
              ),
            )}
          </div>
          <h4>陪练方式</h4>
          {soundSwitch()}
          <label className="note-field">
            <MessageCircle size={18} />
            还有什么想说的？
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="比如，在自习室，只想动动手指"
              maxLength={500}
            />
          </label>
          {result?.decision === 'clarify' ? (
            <div className="note">
              <p role="status">{result.message}</p>
              <div className="options">
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => {
                    setNote('')
                    void recommend(undefined, '')
                  }}
                >
                  本人没有不适
                </button>
                <button
                  className="danger"
                  disabled={busy}
                  onClick={() => recommend(undefined, '我不舒服')}
                >
                  有不适，停止
                </button>
              </div>
            </div>
          ) : (
            <button className="primary full" onClick={() => recommend()} disabled={busy}>
              <Check size={18} />
              查看推荐
            </button>
          )}
          <button className="text-button full" onClick={close}>
            暂时不用
          </button>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  )
}
