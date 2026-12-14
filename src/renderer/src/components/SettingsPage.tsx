import { useEffect, useRef, useState } from 'react'
import { sensitivePhrases, type KernelState } from '../../../shared/kernel'
import { settings, type SettingId } from '../settings/catalog'

const fieldClass = 'mt-2 h-9 w-full rounded-[6px] border border-line bg-[#f7fbfc] px-3 text-[15px] text-ink placeholder:text-muted'

export function SettingsPage({ settingId, onApiSaved }: { settingId: SettingId; onApiSaved?: (state: KernelState) => void }) {
  const item = settings.find((entry) => entry.id === settingId) ?? settings[0]
  const [baseUrl, setBaseUrl] = useState('https://api.deepseek.com')
  const [model, setModel] = useState('deepseek-chat')
  const [keyDraft, setKeyDraft] = useState('')
  const [hasKey, setHasKey] = useState(false)
  const [notice, setNotice] = useState('')
  const baseUrlRef = useRef(baseUrl)
  const modelRef = useRef(model)

  useEffect(() => {
    const bridge = window.guai
    if (!bridge) return
    void bridge.getState().then((state) => {
      baseUrlRef.current = state.baseUrl
      modelRef.current = state.model
      setBaseUrl(state.baseUrl)
      setModel(state.model)
      setHasKey(state.hasKey)
    })
  }, [])

  function commit(next: { baseUrl?: string; model?: string; key?: string }) {
    const bridge = window.guai
    if (!bridge) return
    const url = next.baseUrl ?? baseUrlRef.current
    const modelName = next.model ?? modelRef.current
    baseUrlRef.current = url
    modelRef.current = modelName
    setBaseUrl(url)
    setModel(modelName)
    void bridge
      .saveApi({
        baseUrl: url,
        model: modelName,
        key: next.key
      })
      .then((result) => {
        if (!result.ok) {
          setNotice(result.message)
          return
        }
        if (next.key) setKeyDraft('')
        setNotice('')
        setHasKey(result.state.hasKey)
        onApiSaved?.(result.state)
      })
  }

  if (item.id === 'sensitive') return <SensitiveSettings />
  if (item.id === 'skills') return <SkillSettings />
  if (item.id !== 'api') return <Unavailable label={item.label} />

  return (
    <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-8 pt-6 pb-10">
      <h1 className="text-[22px] font-bold">API 设置</h1>
      <p className="mt-3 max-w-[65ch] text-[15px] leading-[1.85]">
        地址和模型会在离开输入框时保存。密钥只保存在这台电脑上，保存之后不再显示。
      </p>
      {notice ? <p className="mt-3 max-w-[65ch] text-[15px] leading-[1.85] text-coral">{notice}</p> : null}
      <div className="mt-6 flex max-w-[640px] flex-col gap-4">
        <label className="block">
          <span className="text-[15px]">接口地址</span>
          <input
            value={baseUrl}
            placeholder="https://api.deepseek.com"
            onChange={(event) => {
              baseUrlRef.current = event.target.value
              setBaseUrl(event.target.value)
            }}
            onBlur={(event) => commit({ baseUrl: event.target.value })}
            className={fieldClass}
          />
        </label>
        <label className="block">
          <span className="text-[15px]">主模型</span>
          <input
            value={model}
            onChange={(event) => {
              modelRef.current = event.target.value
              setModel(event.target.value)
            }}
            onBlur={(event) => commit({ model: event.target.value })}
            className={fieldClass}
          />
        </label>
        <label className="block">
          <span className="text-[15px]">密钥</span>
          {hasKey ? <span className="mt-1 block text-[13px] leading-6 text-muted">密钥已保存在这台电脑上。留空则不改。</span> : null}
          <input
            type="password"
            value={keyDraft}
            placeholder="sk-…"
            onChange={(event) => setKeyDraft(event.target.value)}
            onBlur={(event) => {
              const key = event.target.value.trim()
              if (key) commit({ key })
            }}
            className={fieldClass}
          />
        </label>
      </div>
    </div>
  )
}

function SensitiveSettings() {
  const [phrases, setPhrases] = useState(sensitivePhrases.join('\n'))
  const [notice, setNotice] = useState('')
  useEffect(() => {
    const bridge = window.guai
    if (!bridge) return
    void bridge.getState().then((state) => setPhrases(state.sensitivePhrases.join('\n')))
  }, [])
  return (
    <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-8 pt-6 pb-10">
      <h1 className="text-[22px] font-bold">敏感命令</h1>
      <p className="mt-3 max-w-[65ch] text-[15px] leading-[1.85]">
        每条命令执行前都会先问你。命中下面字样后，点了运行还会再确认一次。每行一条，离开输入框时保存。清空则恢复默认的三条。
      </p>
      {notice ? <p className="mt-3 text-[15px] text-coral">{notice}</p> : null}
      <textarea
        value={phrases}
        rows={6}
        onChange={(event) => setPhrases(event.target.value)}
        onBlur={() => {
          void window.guai?.saveSensitive(phrases).then((result) => {
            if (!result) return
            if (!result.ok) {
              setNotice(result.message)
              return
            }
            setNotice('')
            setPhrases(result.state.sensitivePhrases.join('\n'))
          })
        }}
        className="mt-6 max-w-[640px] w-full rounded-[6px] border border-line bg-[#f7fbfc] px-3 py-2 font-mono text-[13px] text-coral"
      />
    </div>
  )
}

function SkillSettings() {
  const [dir, setDir] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => {
    const bridge = window.guai
    if (!bridge) return
    void bridge.getState().then((state) => setDir(state.skillDir))
  }, [])
  return (
    <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-8 pt-6 pb-10">
      <h1 className="text-[22px] font-bold">Skills 设置</h1>
      <p className="mt-3 max-w-[65ch] text-[15px] leading-[1.85]">
        会话开始时只放入技能的名字和说明。工作区里的 SKILL.md 也会被扫到。正文要等模型点名再读。
      </p>
      {notice ? <p className="mt-3 text-[15px] text-coral">{notice}</p> : null}
      <label className="mt-6 block max-w-[640px]">
        <span className="text-[15px]">技能目录</span>
        <input
          value={dir}
          placeholder="例如 D:\Work\guai\skills"
          onChange={(event) => setDir(event.target.value)}
          onBlur={() => {
            void window.guai?.saveSkillDir(dir).then((result) => {
              if (!result) return
              if (!result.ok) {
                setNotice(result.message)
                return
              }
              setNotice('')
              setDir(result.state.skillDir)
            })
          }}
          className={fieldClass}
        />
      </label>
    </div>
  )
}

function Unavailable({ label }: { label: string }) {
  return (
    <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-8 pt-6 pb-10">
      <h1 className="text-[22px] font-bold">{label}</h1>
      <p className="mt-3 max-w-[65ch] text-[15px] leading-[1.85]">这一项还不能用。</p>
    </div>
  )
}
