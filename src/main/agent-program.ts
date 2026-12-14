import fs from 'fs'
import path from 'path'

const scriptExtensions = new Set(['.cmd', '.bat', '.ps1'])
const exeExtensions = new Set(['.exe', '.com'])

export type ResolvedProgram = {
  file: string
  args: string[]
  env?: Record<string, string>
}

// Windows installs of cursor-agent are a .cmd that starts PowerShell. Spawn the versioned node.exe
// and index.js instead, with the same arguments the script would forward.
export function resolveProgram(
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env
): { ok: true; program: ResolvedProgram } | { ok: false; error: string } {
  const trimmed = command.trim()
  if (trimmed === '') return { ok: false, error: '命令是空的。' }
  const located = locate(trimmed, env)
  if (located && exeExtensions.has(path.extname(located).toLowerCase())) {
    return { ok: true, program: { file: located, args: [...args] } }
  }
  if (isCursorCommand(trimmed) || (located !== null && isCursorCommand(located))) {
    const root = cursorRoot(located, trimmed, env)
    const entry = root ? cursorEntry(root) : null
    if (entry) {
      return {
        ok: true,
        program: {
          file: entry.node,
          args: [entry.script, ...args],
          env: { CURSOR_INVOKED_AS: path.win32.basename(trimmed) }
        }
      }
    }
  }
  if (located && scriptExtensions.has(path.extname(located).toLowerCase())) {
    return { ok: false, error: '这个命令是脚本。请在设置里填写 .exe 的路径。' }
  }
  if (!located) return { ok: false, error: '找不到这个程序。' }
  return { ok: true, program: { file: located, args: [...args] } }
}

function locate(command: string, env: NodeJS.ProcessEnv): string | null {
  if (command.includes('/') || command.includes('\\') || isAbsolute(command)) {
    return fs.existsSync(command) ? command : null
  }
  const entries = (env.PATH ?? env.Path ?? '')
    .split(';')
    .map((item) => item.trim())
    .filter((item) => item !== '')
  const extensions = ['.exe', '.com', '.cmd', '.bat', '.ps1']
  for (const dir of entries) {
    for (const extension of extensions) {
      const candidate = path.join(dir, `${command}${extension}`)
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate
    }
    const exact = path.join(dir, command)
    if (fs.existsSync(exact) && fs.statSync(exact).isFile()) return exact
  }
  return null
}

function cursorRoot(located: string | null, command: string, env: NodeJS.ProcessEnv): string | null {
  if (located) {
    const dir = path.dirname(located)
    return fs.existsSync(path.join(dir, 'versions')) ? dir : null
  }
  if (!isCursorCommand(command)) return null
  const local = env.LOCALAPPDATA
  if (!local) return null
  const fallback = path.join(local, 'cursor-agent')
  return fs.existsSync(path.join(fallback, 'versions')) ? fallback : null
}

function cursorEntry(root: string): { node: string; script: string } | null {
  const versions = path.join(root, 'versions')
  let names: string[]
  try {
    names = fs.readdirSync(versions)
  } catch {
    return null
  }
  const ranked = names
    .map((name) => ({ name, key: versionKey(name) }))
    .filter((item): item is { name: string; key: number } => item.key !== null)
    .sort((left, right) => right.key - left.key || right.name.localeCompare(left.name))
  for (const item of ranked) {
    const dir = path.join(versions, item.name)
    const node = path.join(dir, 'node.exe')
    const script = path.join(dir, 'index.js')
    if (fs.existsSync(node) && fs.existsSync(script)) return { node, script }
  }
  return null
}

function versionKey(name: string): number | null {
  const match = /^(\d{4})\.(\d{1,2})\.(\d{1,2})-[a-f0-9]+$/.exec(name)
  if (!match) return null
  return Number(`${match[1]}${match[2].padStart(2, '0')}${match[3].padStart(2, '0')}`)
}

function isCursorCommand(command: string): boolean {
  const base = path.win32.basename(command).toLowerCase()
  return base === 'cursor-agent' || base === 'cursor-agent.cmd' || base === 'cursor-agent.ps1'
}

function isAbsolute(command: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(command) || command.startsWith('\\\\') || command.startsWith('/')
}
