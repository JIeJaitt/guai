import { useEffect, useRef, useState } from 'react'
import { Bot, BrainCircuit, ChevronRight, Image, ListOrdered, Network, RotateCcw, type LucideIcon } from 'lucide-react'
import { activeProfile, apiKinds, defaultLlmId, defaultRetry, httpUrl, type ApiKind, type ApiProfile } from '../../../shared/apis'
import { defaultLocalAgents, localAgentCatalog, type LocalAgentId, type LocalAgentProfile } from '../../../shared/agents'
import { sensitivePhrases, type KernelState } from '../../../shared/kernel'
import { settings, type SettingId } from '../settings/catalog'

const fieldClass = 'mt-2 h-9 w-full rounded-[6px] border border-line bg-[#f7fbfc] px-3 text-[15px] text-ink placeholder:text-muted'
const pageClass = 'min-h-0 min-w-0 flex-1 overflow-y-auto px-5 pt-6 pb-10 sm:px-8'
const groupClass = 'overflow-hidden rounded-[14px] border border-[#e6e6e6] bg-card'

type ApiTabId = 'llm' | 'image' | 'decision' | 'embedding' | 'rerank' | 'retry'

const apiTabs: { id: ApiTabId; label: string; icon: LucideIcon; note: string }[] = [
  { id: 'llm', label: 'LLM 模型', icon: Bot, note: '会话里的对话走这里。可以并存多份，只有使用中的那一份会被调用。' },
  { id: 'image', label: '生图模型', icon: Image, note: '画图接口可以并存多份。会话接上画图之后，调用使用中的那一份。' },
  { id: 'decision', label: '决策模型', icon: BrainCircuit, note: '用来决定要不要调用工具。可以并存多份，使用中的那一份留给以后的决策步骤。' },
  { id: 'embedding', label: '嵌入模型', icon: Network, note: '用来给工作区做向量索引。可以并存多份，使用中的那一份留给以后的索引。' },
  { id: 'rerank', label: '重排模型', icon: ListOrdered, note: '用来给检索结果重新排序。可以并存多份，使用中的那一份留给以后的重排。' },
  { id: 'retry', label: '重试策略', icon: RotateCcw, note: '一次请求失败后，按这里的次数和间隔再试。已经开始输出的回复不会重来，密钥错误也不会重试。' }
]

const kindLabels: Record<ApiKind, string> = {
  llm: 'LLM',
  image: '生图',
  decision: '决策',
  embedding: '嵌入',
  rerank: '重排'
}

const kindPlaceholders: Record<ApiKind, { url: string; model: string }> = {
  llm: { url: '例如 https://api.example.com', model: '例如模型名' },
  image: { url: '例如 https://api.example.com/v1', model: '例如画图模型' },
  decision: { url: '例如 https://api.example.com', model: '例如模型名' },
  embedding: { url: '例如 https://api.example.com/v1', model: '例如嵌入模型' },
  rerank: { url: '例如 https://api.example.com/v1', model: '例如重排模型' }
}

export function SettingsPage({ settingId, onApiSaved }: { settingId: SettingId; onApiSaved?: (state: KernelState) => void }) {
  const item = settings.find((entry) => entry.id === settingId) ?? settings[0]
  if (item.id === 'general') return <GeneralSettings />
  if (item.id === 'sensitive') return <SensitiveSettings />
  if (item.id === 'skills') return <SkillSettings />
  if (item.id === 'agents') return <AgentSettings />
  if (item.id !== 'api') return <Unavailable label={item.label} />
  return <ApiSettings onApiSaved={onApiSaved} />
}

function GeneralSettings() {
  const [current, setCurrent] = useState('DeepSeek · deepseek-chat')
  const [saved, setSaved] = useState('LLM 1')
  useEffect(() => {
    const bridge = window.guai
    if (!bridge) return
    void bridge.getState().then((state) => {
      const described = describeApis(state.apis ?? [])
      setCurrent(described.current)
      setSaved(described.saved)
    })
  }, [])
  const rows = [
    { title: '界面语言', detail: '窗口里的文字', extra: '中文' },
    { title: '当前对话', detail: current, extra: '使用中' },
    { title: '已保存的接口', detail: saved },
    { title: '关闭窗口', detail: '关闭后 guai 退出' },
    { title: '版本', detail: '这台电脑上的 guai', extra: '0.1.0' }
  ]
  return (
    <div className={pageClass}>
      <h1 className="text-[22px] font-bold tracking-[-0.02em]">通用设置</h1>
      <p className="mt-1 text-[13px] leading-6 text-muted">窗口行为，以及现在正在用的接口。</p>
      <div className={`mt-6 max-w-[720px] ${groupClass}`}>
        {rows.map((row, index) => (
          <div key={row.title} className={`flex items-center gap-4 px-4 py-3.5 ${index > 0 ? 'border-t border-[#ececec]' : ''}`}>
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-semibold leading-5">{row.title}</div>
              <div className="mt-0.5 truncate text-[13px] leading-5 text-muted">{row.detail}</div>
            </div>
            {row.extra ? <span className="shrink-0 text-[13px] text-muted">{row.extra}</span> : null}
          </div>
        ))}
      </div>
    </div>
  )
}

function describeApis(apis: ApiProfile[]): { current: string; saved: string } {
  const active = activeProfile(apis, 'llm')
  const current = active ? `${active.name} · ${active.model}` : '还没有语言模型'
  const parts = apiKinds
    .map((kind) => {
      const count = apis.filter((profile) => profile.kind === kind).length
      return count > 0 ? `${kindLabels[kind]} ${count} 份` : ''
    })
    .filter((part) => part !== '')
  return { current, saved: parts.join(' · ') || '还没有接口' }
}

function ApiSettings({ onApiSaved }: { onApiSaved?: (state: KernelState) => void }) {
  const [tab, setTab] = useState<ApiTabId>('llm')
  const active = apiTabs.find((entry) => entry.id === tab) ?? apiTabs[0]
  return (
    <div className={pageClass}>
      <h1 className="text-[22px] font-bold tracking-[-0.02em]">API 设置</h1>
      <p className="mt-1 max-w-[68ch] text-[13px] leading-6 text-muted">每种模型可以保存多份接口。会话调用 LLM 里使用中的那一份。</p>
      <div role="tablist" aria-label="模型种类" className="mt-5 flex flex-wrap gap-1">
        {apiTabs.map((entry) => {
          const Icon = entry.icon
          const selected = entry.id === tab
          return (
            <button
              key={entry.id}
              type="button"
              role="tab"
              id={`api-tab-${entry.id}`}
              aria-selected={selected}
              aria-controls={`api-panel-${entry.id}`}
              onClick={() => setTab(entry.id)}
              className={`flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[15px] ${
                selected ? 'bg-[#e4e4e4] text-ink' : 'text-muted hover:bg-[#e8e8e8] hover:text-ink'
              }`}
            >
              <Icon size={15} strokeWidth={1.7} />
              {entry.label}
            </button>
          )
        })}
      </div>
      <div role="tabpanel" id={`api-panel-${active.id}`} aria-labelledby={`api-tab-${active.id}`} className="pt-4">
        <p className="max-w-[68ch] text-[15px] leading-7">{active.note}</p>
        {active.id === 'retry' ? (
          <RetrySettings />
        ) : (
          <ProfileList key={active.id} kind={active.id} onApiSaved={active.id === 'llm' ? onApiSaved : undefined} />
        )}
      </div>
    </div>
  )
}

type ProfileRow = ApiProfile & { keyDraft: string }

function starterRow(): ProfileRow {
  return {
    id: defaultLlmId,
    kind: 'llm',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-chat',
    enabled: true,
    hasKey: false,
    keyDraft: ''
  }
}

function profileReady(row: ProfileRow): boolean {
  return row.name.trim() !== '' && row.name.trim().length <= 40 && httpUrl(row.baseUrl) && row.baseUrl.trim().length <= 300 && row.model.trim() !== '' && row.model.trim().length <= 80
}

function ProfileList({ kind, onApiSaved }: { kind: ApiKind; onApiSaved?: (state: KernelState) => void }) {
  const [rows, setRows] = useState<ProfileRow[]>(() => (kind === 'llm' ? [starterRow()] : []))
  const [openId, setOpenId] = useState<string | null>(kind === 'llm' ? defaultLlmId : null)
  const [notice, setNotice] = useState('')
  const [savedLine, setSavedLine] = useState('')
  const rowsRef = useRef(rows)
  const savedIds = useRef(new Set(kind === 'llm' ? [defaultLlmId] : []))
  const saveToken = useRef(0)

  useEffect(() => {
    const bridge = window.guai
    if (!bridge) return
    void bridge.getState().then((state) => {
      const next = (state.apis ?? []).filter((profile) => profile.kind === kind).map((profile) => ({ ...profile, keyDraft: '' }))
      const settled = next.length === 0 && kind === 'llm' ? [starterRow()] : next
      rowsRef.current = settled
      savedIds.current = new Set(settled.map((row) => row.id))
      setRows(settled)
    })
  }, [kind])

  function remember(next: ProfileRow[]) {
    rowsRef.current = next
    setRows(next)
  }

  async function persist(next: ProfileRow[], keyId?: string) {
    const token = ++saveToken.current
    remember(next)
    const broken = next.filter((row) => savedIds.current.has(row.id) && !profileReady(row))
    if (broken.length > 0) {
      setNotice('名称、接口地址和模型都要填写。')
      return
    }
    const ready = next.filter(profileReady)
    if (kind === 'llm' && ready.length === 0) {
      setNotice('至少留一份语言模型。')
      return
    }
    const bridge = window.guai
    if (!bridge?.saveApis) {
      savedIds.current = new Set(ready.map((row) => row.id))
      setNotice('')
      setSavedLine(keyId ? '密钥已保存在这台电脑上。' : '')
      return
    }
    const result = await bridge.saveApis({
      kind,
      profiles: ready.map((row) => ({
        id: row.id,
        name: row.name.trim(),
        baseUrl: row.baseUrl.trim(),
        model: row.model.trim(),
        enabled: row.enabled,
        ...(keyId === row.id && row.keyDraft.trim() ? { key: row.keyDraft.trim() } : {})
      }))
    })
    if (token !== saveToken.current) return
    if (!result.ok) {
      setNotice(result.message)
      return
    }
    const saved = result.state.apis.filter((profile) => profile.kind === kind).map((profile) => ({ ...profile, keyDraft: '' }))
    const pending = rowsRef.current.filter((row) => !profileReady(row))
    const merged = [...saved, ...pending]
    remember(merged)
    savedIds.current = new Set(saved.map((row) => row.id))
    setNotice('')
    setSavedLine(keyId ? '密钥已保存在这台电脑上。' : '')
    if (kind === 'llm') onApiSaved?.(result.state)
  }

  function edit(id: string, patch: Partial<ProfileRow>, commit: boolean, keyId?: string) {
    const next = rowsRef.current.map((row) => (row.id === id ? { ...row, ...patch } : row))
    if (commit) void persist(next, keyId)
    else remember(next)
  }

  function enable(id: string) {
    const target = rowsRef.current.find((row) => row.id === id)
    if (!target || !profileReady(target)) {
      setNotice('先填好名称、接口地址和模型。')
      return
    }
    void persist(rowsRef.current.map((row) => ({ ...row, enabled: row.id === id })))
  }

  function add() {
    const row: ProfileRow = {
      id: crypto.randomUUID(),
      kind,
      name: '',
      baseUrl: '',
      model: '',
      enabled: rowsRef.current.length === 0,
      hasKey: false,
      keyDraft: ''
    }
    remember([...rowsRef.current, row])
    setOpenId(row.id)
    setNotice('')
  }

  function remove(id: string) {
    const next = rowsRef.current.filter((row) => row.id !== id)
    if (kind === 'llm' && next.filter(profileReady).length === 0) {
      setNotice('至少留一份语言模型。')
      return
    }
    if (next.length > 0 && !next.some((row) => row.enabled && profileReady(row))) {
      const fallback = next.find(profileReady) ?? next[0]
      void persist(next.map((row) => ({ ...row, enabled: row.id === fallback.id })))
      return
    }
    void persist(next)
  }

  const active = rows.find((row) => row.enabled && profileReady(row))
  const placeholder = kindPlaceholders[kind]

  return (
    <div className="mt-4 max-w-[720px]">
      {active ? (
        <p className="mb-3 text-[15px] leading-7">
          使用中 <span className="font-semibold">{active.name}</span>
          <span className="text-muted"> · {active.model} · {hostOf(active.baseUrl)}</span>
        </p>
      ) : null}
      {notice ? <p className="mb-3 text-[15px] leading-7 text-coral">{notice}</p> : null}
      {savedLine && !notice ? <p className="mb-3 text-[15px] leading-7">{savedLine}</p> : null}
      <div className="mb-2 flex items-center justify-between gap-3">
        <div className="flex items-baseline gap-2">
          <h2 className="text-[15px] font-semibold">已保存</h2>
          <span className="text-[13px] text-muted">{rows.filter(profileReady).length}</span>
        </div>
        <button type="button" onClick={add} className="rounded-[8px] px-2 py-1 text-[13px] text-ink hover:bg-[#f3f3f3]">
          添加
        </button>
      </div>
      <div className={groupClass}>
        {rows.length === 0 ? (
          <div className="px-4 py-6">
            <p className="text-[15px] leading-7">还没有接口。添加之后可以并存多份，使用中的那一份留给以后调用。</p>
          </div>
        ) : (
          rows.map((row, index) => {
            const open = openId === row.id
            const title = row.name.trim() || '未命名接口'
            return (
              <section key={row.id} className={index > 0 ? 'border-t border-[#ececec]' : ''}>
                <div className="flex items-start gap-3 px-4 py-3.5">
                  <ProfileMark name={title} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-3">
                      <button type="button" onClick={() => setOpenId(open ? null : row.id)} className="min-w-0 flex-1 text-left">
                        <span className="block truncate text-[15px] font-semibold leading-5">{title}</span>
                        <span className="mt-0.5 block truncate text-[13px] leading-5 text-muted">{profileLine(row)}</span>
                      </button>
                      {row.enabled ? (
                        <span className="shrink-0 text-[13px] text-muted">使用中</span>
                      ) : (
                        <button type="button" onClick={() => enable(row.id)} className="shrink-0 rounded-[6px] px-2 py-1 text-[13px] text-ink hover:bg-[#f3f3f3]">
                          使用这份
                        </button>
                      )}
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-label={`${open ? '收起' : '展开'} ${title}`}
                        onClick={() => setOpenId(open ? null : row.id)}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-muted hover:bg-[#f3f3f3]"
                      >
                        <ChevronRight
                          size={16}
                          strokeWidth={1.7}
                          className={`transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
                        />
                      </button>
                    </div>
                    {open ? (
                      <div className="mt-4 pb-1">
                        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                          <Field
                            label="名称"
                            value={row.name}
                            placeholder="例如 DeepSeek"
                            onChange={(name) => edit(row.id, { name }, false)}
                            onBlur={() => void persist(rowsRef.current)}
                          />
                          <Field
                            label="模型"
                            value={row.model}
                            placeholder={placeholder.model}
                            onChange={(model) => edit(row.id, { model }, false)}
                            onBlur={() => void persist(rowsRef.current)}
                          />
                          <div className="sm:col-span-2">
                            <Field
                              label="接口地址"
                              value={row.baseUrl}
                              placeholder={placeholder.url}
                              onChange={(baseUrl) => edit(row.id, { baseUrl }, false)}
                              onBlur={() => void persist(rowsRef.current)}
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <Field
                              label="密钥"
                              type="password"
                              value={row.keyDraft}
                              placeholder="sk-…"
                              hint={row.hasKey ? '密钥已保存在这台电脑上。留空则不改。' : '只保存在这台电脑上，保存之后不再显示。'}
                              onChange={(keyDraft) => edit(row.id, { keyDraft }, false)}
                              onBlur={() => void persist(rowsRef.current, row.id)}
                            />
                          </div>
                        </div>
                        <div className="mt-3 flex items-center justify-between gap-3">
                          <p className="text-[13px] leading-6 text-muted">离开输入框时保存。</p>
                          {kind === 'llm' && rows.filter(profileReady).length <= 1 && profileReady(row) ? null : (
                            <button type="button" onClick={() => remove(row.id)} className="text-[13px] text-coral">
                              删除这份
                            </button>
                          )}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              </section>
            )
          })
        )}
      </div>
    </div>
  )
}

function RetrySettings() {
  const [attempts, setAttempts] = useState(defaultRetry.attempts)
  const [seconds, setSeconds] = useState(defaultRetry.seconds)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    const bridge = window.guai
    if (!bridge) return
    void bridge.getState().then((state) => {
      setAttempts(state.retry?.attempts ?? defaultRetry.attempts)
      setSeconds(state.retry?.seconds ?? defaultRetry.seconds)
    })
  }, [])

  function commit(next: { attempts: number; seconds: number }) {
    setAttempts(next.attempts)
    setSeconds(next.seconds)
    void window.guai?.saveRetry?.(next).then((result) => {
      if (!result) return
      if (!result.ok) {
        setNotice(result.message)
        return
      }
      setNotice('')
      setAttempts(result.state.retry.attempts)
      setSeconds(result.state.retry.seconds)
    })
  }

  return (
    <div className={`mt-4 max-w-[720px] ${groupClass}`}>
      <div className="grid grid-cols-1 gap-4 px-4 py-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-[13px] leading-5 text-ink">失败后再试</span>
          <select
            value={attempts}
            onChange={(event) => commit({ attempts: Number(event.target.value), seconds })}
            className="mt-1.5 h-10 w-full rounded-[10px] border border-[#e4e4e4] bg-card px-3 text-[15px]"
          >
            <option value={0}>不重试</option>
            <option value={1}>1 次</option>
            <option value={2}>2 次</option>
            <option value={3}>3 次</option>
          </select>
        </label>
        <label className="block">
          <span className="text-[13px] leading-5 text-ink">间隔</span>
          <select
            value={seconds}
            disabled={attempts === 0}
            onChange={(event) => commit({ attempts, seconds: Number(event.target.value) })}
            className="mt-1.5 h-10 w-full rounded-[10px] border border-[#e4e4e4] bg-card px-3 text-[15px] disabled:opacity-40"
          >
            <option value={1}>1 秒</option>
            <option value={2}>2 秒</option>
            <option value={5}>5 秒</option>
            <option value={10}>10 秒</option>
          </select>
        </label>
      </div>
      <p className="border-t border-[#ececec] px-4 py-3 text-[13px] leading-6 text-muted">
        {attempts === 0 ? '失败后停在这一步，不会自动再请求。' : `失败后最多再请求 ${attempts} 次，每次隔 ${seconds} 秒。`}
        {notice ? <span className="mt-1 block text-coral">{notice}</span> : null}
      </p>
    </div>
  )
}

function profileLine(row: ProfileRow): string {
  const host = row.baseUrl.trim() ? hostOf(row.baseUrl) : '未填写地址'
  const model = row.model.trim() || '未填写模型'
  const key = row.hasKey ? '密钥已保存' : '未保存密钥'
  return `${host} · ${model} · ${key}`
}

function hostOf(value: string): string {
  try {
    return new URL(value).host
  } catch {
    return value
  }
}

function ProfileMark({ name }: { name: string }) {
  return (
    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-[#ececec] bg-[#fafafa] text-[13px] font-semibold">
      {name.trim().slice(0, 1) || '接'}
    </span>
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

const agentTitles: Record<LocalAgentId, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor'
}

function AgentSettings() {
  const [agents, setAgents] = useState<LocalAgentProfile[]>(defaultLocalAgents())
  const [notice, setNotice] = useState('')
  const [openIds, setOpenIds] = useState<LocalAgentId[]>([])
  const agentsRef = useRef(agents)

  useEffect(() => {
    const bridge = window.guai
    if (!bridge) return
    void bridge.getState().then((state) => {
      agentsRef.current = state.agents
      setAgents(state.agents)
    })
  }, [])

  function persist(next: LocalAgentProfile[]) {
    agentsRef.current = next
    setAgents(next)
    void window.guai?.saveAgents(next).then((result) => {
      if (!result) return
      if (!result.ok) {
        setNotice(result.message)
        return
      }
      agentsRef.current = result.state.agents
      setNotice('')
      setAgents(result.state.agents)
    })
  }

  function edit(id: LocalAgentId, patch: Partial<LocalAgentProfile>, commit: boolean) {
    const next = agentsRef.current.map((agent) => (agent.id === id ? { ...agent, ...patch } : agent))
    agentsRef.current = next
    setAgents(next)
    if (commit) persist(next)
  }

  function toggleOpen(id: LocalAgentId) {
    setOpenIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))
  }

  return (
    <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-5 pt-6 pb-10 sm:px-8">
      <h1 className="text-[22px] font-bold tracking-[-0.02em]">本地代理</h1>
      <p className="mt-1 text-[13px] leading-6 text-muted">本机上可以交给会话调用的程序。</p>
      {notice ? <p className="mt-3 max-w-[65ch] text-[15px] leading-[1.85] text-coral">{notice}</p> : null}
      <div className="mt-6 max-w-[720px]">
        <div className="mb-2 flex items-baseline gap-2">
          <h2 className="text-[15px] font-semibold">可用</h2>
          <span className="text-[13px] text-muted">{agents.length}</span>
        </div>
        <div className="overflow-hidden rounded-[14px] border border-[#e6e6e6] bg-card">
          {agents.map((agent, index) => {
            const program = localAgentCatalog.find((entry) => entry.id === agent.id)?.command ?? ''
            const open = openIds.includes(agent.id)
            return (
              <section key={agent.id} className={index > 0 ? 'border-t border-[#ececec]' : ''}>
                <div className="flex items-start gap-3 px-4 py-3.5">
                  <AgentMark id={agent.id} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-3">
                      <button type="button" onClick={() => toggleOpen(agent.id)} className="min-w-0 flex-1 text-left">
                        <span className="block text-[15px] font-semibold leading-5">{agentTitles[agent.id]}</span>
                        <span className="mt-0.5 block truncate text-[13px] leading-5 text-muted">{program}</span>
                      </button>
                      <Switch
                        checked={agent.enabled}
                        label={`${agent.enabled ? '关闭' : '打开'} ${agentTitles[agent.id]}`}
                        onChange={(enabled) => edit(agent.id, { enabled }, true)}
                      />
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-label={`${open ? '收起' : '展开'} ${agentTitles[agent.id]}`}
                        onClick={() => toggleOpen(agent.id)}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-muted hover:bg-[#f3f3f3]"
                      >
                        <ChevronRight
                          size={16}
                          strokeWidth={1.7}
                          className={`transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
                        />
                      </button>
                    </div>
                    {open ? (
                      <div className="mt-4 flex flex-col gap-3.5 pb-1">
                        <Field
                          label="命令"
                          value={agent.command}
                          placeholder={program}
                          onChange={(command) => edit(agent.id, { command }, false)}
                          onBlur={() => persist(agentsRef.current)}
                        />
                        <Field
                          label="模型"
                          value={agent.model}
                          placeholder="默认模型"
                          onChange={(model) => edit(agent.id, { model }, false)}
                          onBlur={() => persist(agentsRef.current)}
                        />
                        <Field
                          label="参数"
                          value={agent.args}
                          placeholder="无默认参数"
                          onChange={(args) => edit(agent.id, { args }, false)}
                          onBlur={() => persist(agentsRef.current)}
                        />
                        <p className="text-[13px] leading-6 text-muted">留空就用默认程序名和默认模型。离开输入框时保存。</p>
                      </div>
                    ) : null}
                  </div>
                </div>
              </section>
            )
          })}
        </div>
      </div>
    </div>
  )
}

const agentMarks: Record<LocalAgentId, string> = {
  claude: 'C',
  codex: 'X',
  cursor: 'R'
}

function AgentMark({ id }: { id: LocalAgentId }) {
  return (
    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-[#ececec] bg-[#fafafa] text-[13px] font-semibold">
      {agentMarks[id]}
    </span>
  )
}

function Field({
  label,
  value,
  placeholder,
  onChange,
  onBlur,
  type = 'text',
  hint
}: {
  label: string
  value: string
  placeholder: string
  onChange: (value: string) => void
  onBlur: () => void
  type?: string
  hint?: string
}) {
  return (
    <label className="block min-w-0">
      <span className="text-[13px] leading-5 text-ink">{label}</span>
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        className="mt-1.5 h-10 w-full rounded-[10px] border border-[#e4e4e4] bg-card px-3 text-[15px] text-ink placeholder:text-muted"
      />
      {hint ? <span className="mt-1 block text-[13px] leading-5 text-muted">{hint}</span> : null}
    </label>
  )
}

function Switch({ checked, label, onChange }: { checked: boolean; label: string; onChange: (next: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full ${checked ? 'bg-accent' : 'bg-[#d4d4d4]'} transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none`}
    >
      <span
        className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.16)] transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${checked ? 'translate-x-5' : 'translate-x-0'}`}
      />
    </button>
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
