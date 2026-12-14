import fs from 'fs'
import path from 'path'
import { projectSession, type SessionEvent, type SessionSnapshot } from '../shared/session'
import { scrubValue } from '../shared/scrub'

const idPattern = /^[A-Za-z0-9-]{1,80}$/

export function sessionPath(dir: string, id: string): string | null {
  if (!idPattern.test(id)) return null
  return path.join(dir, `${id}.jsonl`)
}

export function appendEvent(file: string, event: SessionEvent, secret: string): boolean {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    let line = JSON.stringify(scrubValue(event, secret))
    if (secret.length >= 8) line = line.split(secret).join('[redacted]')
    fs.appendFileSync(file, `${line}\n`, 'utf8')
    return true
  } catch {
    return false
  }
}

export function readEvents(file: string): SessionEvent[] {
  try {
    const text = fs.readFileSync(file, 'utf8')
    const events: SessionEvent[] = []
    for (const line of text.split(/\n/)) {
      if (line.trim() === '') continue
      try {
        const parsed = JSON.parse(line) as SessionEvent
        if (parsed && typeof parsed === 'object' && typeof parsed.type === 'string') events.push(parsed)
      } catch {
        continue
      }
    }
    return events
  } catch {
    return []
  }
}

export function loadSessionSnapshot(dir: string): SessionSnapshot {
  if (!fs.existsSync(dir)) return { posts: [], usage: {} }
  const rows = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.jsonl'))
    .map((name) => projectSession(readEvents(path.join(dir, name))))
    .filter((row): row is NonNullable<typeof row> => row !== null)
    .sort((left, right) => (left.createdAt < right.createdAt ? 1 : left.createdAt > right.createdAt ? -1 : 0))
  const usage: SessionSnapshot['usage'] = {}
  const posts = rows.map((row) => {
    usage[row.post.id] = row.usage
    return row.post
  })
  return { posts, usage }
}
