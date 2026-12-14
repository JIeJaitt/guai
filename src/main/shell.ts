import { spawn } from 'child_process'
import fs from 'fs'
import { matchedSensitivePhrase } from '../shared/kernel'

const maxCommandLength = 8_000
const maxArgvLength = 30_000
const maxOutputLength = 100_000

export function commandIsSensitive(command: string): boolean {
  return matchedSensitivePhrase(command) !== null
}

export type CommandResult =
  | { ok: true; exitCode: number; output: string; timedOut: boolean }
  | { ok: false; error: string }

export function runCommand(root: string, command: string, timeoutMs = 60_000, signal?: AbortSignal): Promise<CommandResult> {
  const trimmed = command.trim()
  if (signal?.aborted) return Promise.resolve({ ok: false, error: '已停止。' })
  if (trimmed === '') return Promise.resolve({ ok: false, error: '命令是空的。' })
  if (trimmed.length > maxCommandLength) return Promise.resolve({ ok: false, error: '命令太长。' })
  return runArgv(root, 'powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', trimmed], timeoutMs, signal)
}

export function runArgv(
  root: string,
  file: string,
  args: readonly string[],
  timeoutMs = 60_000,
  signal?: AbortSignal,
  env?: Record<string, string>
): Promise<CommandResult> {
  if (signal?.aborted) return Promise.resolve({ ok: false, error: '已停止。' })
  if (file.trim() === '') return Promise.resolve({ ok: false, error: '命令是空的。' })
  if ([file, ...args].join(' ').length > maxArgvLength) return Promise.resolve({ ok: false, error: '命令太长。' })

  let cwd: string
  try {
    cwd = fs.realpathSync(root)
    if (!fs.statSync(cwd).isDirectory()) return Promise.resolve({ ok: false, error: '工作区不是文件夹。' })
  } catch {
    return Promise.resolve({ ok: false, error: '工作区不存在。' })
  }

  return new Promise((resolve) => {
    const child = spawn(file, args, {
      cwd,
      windowsHide: true,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      ...(env ? { env: { ...process.env, ...env } } : {})
    })
    let output = ''
    let timedOut = false
    let settled = false

    const onAbort = () => stop()

    const finish = (result: CommandResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      resolve(result)
    }

    const stop = () => {
      if (!child.pid) {
        child.kill()
        return
      }
      spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' })
    }

    const append = (chunk: Buffer) => {
      if (output.length >= maxOutputLength) return
      output += chunk.toString('utf8')
      if (output.length > maxOutputLength) {
        output = `${output.slice(0, maxOutputLength)}\n…`
        stop()
      }
    }

    const timer = setTimeout(() => {
      timedOut = true
      stop()
    }, timeoutMs)

    child.stdout?.on('data', append)
    child.stderr?.on('data', append)
    child.on('error', (error: NodeJS.ErrnoException) => {
      finish({ ok: false, error: error.code === 'ENOENT' ? '找不到这个程序。' : '命令没有跑起来。' })
    })
    child.on('close', (code) => finish({ ok: true, exitCode: code ?? 1, output, timedOut }))
    signal?.addEventListener('abort', onAbort)
    if (signal?.aborted) stop()
  })
}
