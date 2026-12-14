import { spawn } from 'child_process'
import fs from 'fs'

const sensitiveRules = ['rm -rf', 'git push --force', 'mkfs']
const maxCommandLength = 8_000
const maxOutputLength = 100_000

export function commandIsSensitive(command: string): boolean {
  const folded = command.toLowerCase()
  return sensitiveRules.some((rule) => folded.includes(rule.toLowerCase()))
}

export type CommandResult =
  | { ok: true; exitCode: number; output: string; timedOut: boolean }
  | { ok: false; error: string }

export function runCommand(root: string, command: string, timeoutMs = 60_000): Promise<CommandResult> {
  const trimmed = command.trim()
  if (trimmed === '') return Promise.resolve({ ok: false, error: '命令是空的。' })
  if (trimmed.length > maxCommandLength) return Promise.resolve({ ok: false, error: '命令太长。' })

  let cwd: string
  try {
    cwd = fs.realpathSync(root)
    if (!fs.statSync(cwd).isDirectory()) return Promise.resolve({ ok: false, error: '工作区不是文件夹。' })
  } catch {
    return Promise.resolve({ ok: false, error: '工作区不存在。' })
  }

  return new Promise((resolve) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', trimmed], {
      cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let output = ''
    let timedOut = false
    let settled = false

    const finish = (result: CommandResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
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
    child.on('error', () => finish({ ok: false, error: '命令没有跑起来。' }))
    child.on('close', (code) => finish({ ok: true, exitCode: code ?? 1, output, timedOut }))
  })
}
