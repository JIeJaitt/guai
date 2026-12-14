import type { ApiProfile, RetryPolicy } from './apis'
import type { LocalAgentProfile } from './agents'
import type { DebugPhase, PlanAction, SessionMode, TaskSpec, TaskStatus } from './mode'

export type { ApiProfile, RetryPolicy } from './apis'
export type { LocalAgentProfile } from './agents'

export type PatchLine = {
  kind: 'ctx' | 'add' | 'del'
  text: string
}

// The approval card and the settings page name these same phrases.
export const sensitivePhrases = ['rm -rf', 'git push --force', 'mkfs'] as const

export function matchedSensitivePhrase(command: string, phrases: readonly string[] = sensitivePhrases): string | null {
  const folded = command.toLowerCase()
  for (const phrase of phrases) {
    const trimmed = phrase.trim()
    if (trimmed === '') continue
    if (folded.includes(trimmed.toLowerCase())) return trimmed
  }
  return null
}

export type CommandConfirm = 'reject' | 'ask-again' | 'run'

// The first approval of a sensitive command asks again. The second approval runs it.
export function commandConfirmAction(
  command: string,
  step: 'first' | 'second',
  accept: boolean,
  phrases: readonly string[] = sensitivePhrases
): CommandConfirm {
  if (!accept) return 'reject'
  if (step === 'first' && matchedSensitivePhrase(command, phrases)) return 'ask-again'
  return 'run'
}

export type KernelState = {
  baseUrl: string
  model: string
  hasKey: boolean
  workspace: string | null
  skillDir: string
  sensitivePhrases: string[]
  agents: LocalAgentProfile[]
  apis: ApiProfile[]
  retry: RetryPolicy
}

export type KernelResult = { ok: true; queued?: boolean; message?: string; stopped?: boolean } | { ok: false; message: string }

export type UsageTotals = {
  promptTokens: number
  completionTokens: number
  chars: number
  estimated: boolean
}

export const emptyUsage: UsageTotals = { promptTokens: 0, completionTokens: 0, chars: 0, estimated: false }

export function addUsage(left: UsageTotals, right: UsageTotals): UsageTotals {
  return {
    promptTokens: left.promptTokens + right.promptTokens,
    completionTokens: left.completionTokens + right.completionTokens,
    chars: left.chars + right.chars,
    estimated: left.estimated || right.estimated
  }
}

export function formatUsage(usage: UsageTotals): string {
  const hasTokens = usage.promptTokens > 0 || usage.completionTokens > 0
  if (hasTokens && !usage.estimated) return `用量 提示 ${usage.promptTokens} · 生成 ${usage.completionTokens}`
  if (hasTokens && usage.estimated) return `用量 提示 ${usage.promptTokens} · 生成 ${usage.completionTokens} · 约 ${usage.chars} 字`
  if (usage.chars > 0) return `用量 约 ${usage.chars} 字`
  return ''
}

export type NumstatFile = { path: string; add: number; del: number }

export type DiffResult = { ok: true; files: NumstatFile[] } | { ok: false; message: string }

export type FileListResult = { ok: true; paths: string[] } | { ok: false; message: string }

export type PullRequest = { number: number; title: string; url: string; state: string }

export type PullResult = { ok: true; pulls: PullRequest[] } | { ok: false; message: string }

export type TerminalResult =
  | { ok: true; exitCode: number; output: string }
  | { ok: false; message: string; needsConfirm?: boolean; phrase?: string | null }

export type SkillSummary = { name: string; description: string; source: string }

export type KernelEvent =
  | { type: 'delta'; postId: string; turnId: string; text: string }
  | { type: 'tool'; postId: string; turnId: string; name: string; detail: string; body: string }
  | {
      type: 'proposal'
      postId: string
      turnId: string
      proposalId: string
      path: string
      lines: PatchLine[]
    }
  | { type: 'proposal-resolved'; proposalId: string; status: 'applied' | 'rejected' }
  | {
      type: 'command'
      postId: string
      turnId: string
      proposalId: string
      command: string
      sensitive: boolean
      phrase: string | null
    }
  | { type: 'command-confirm'; proposalId: string; phrase: string }
  | {
      type: 'command-resolved'
      proposalId: string
      status: 'ran' | 'rejected'
      output?: string
      exitCode?: number
    }
  | { type: 'error'; postId: string; turnId: string; message: string }
  | { type: 'mode'; postId: string; mode: SessionMode; note?: string }
  | { type: 'plan'; postId: string; planId: string; text: string }
  | { type: 'plan-resolved'; postId: string; planId: string; action: PlanAction }
  | { type: 'debug'; postId: string; phase: DebugPhase }
  | { type: 'tasks'; postId: string; tasks: TaskSpec[] }
  | {
      type: 'task'
      postId: string
      taskId: string
      title: string
      worktree: string
      branch: string
      status: TaskStatus
      base?: string
      stat?: string
      detail?: string
      childId?: string
    }
  | { type: 'summary'; postId: string; summaryId: string; text: string; keepTurnIds: string[] }
  | {
      type: 'usage'
      postId: string
      turnId: string
      promptTokens: number
      completionTokens: number
      chars: number
      estimated: boolean
    }
  | { type: 'done'; postId: string; turnId: string }

export function completionsUrl(baseUrl: string): string | null {
  let url: URL
  try {
    url = new URL(baseUrl.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  const path = url.pathname.replace(/\/+$/, '')
  if (!path.endsWith('/chat/completions')) {
    url.pathname = `${path}/chat/completions`.replace(/\/{2,}/g, '/')
  }
  return url.toString()
}
