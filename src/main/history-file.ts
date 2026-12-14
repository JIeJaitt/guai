import { app } from 'electron'
import fs from 'fs'
import path from 'path'
import { scrubValue } from '../shared/scrub'
import { closePending, emptyStore, postsOf, putPosts, putSession, readStore, sessionsOf, type HistoryStore, type StoredMessage } from './history'
import { readKey, readState } from './store'

function filePath(): string {
  return path.join(app.getPath('userData'), 'history.json')
}

function read(): HistoryStore {
  try {
    return readStore(fs.readFileSync(filePath(), 'utf8'))
  } catch {
    return emptyStore()
  }
}

function write(store: HistoryStore): void {
  const target = filePath()
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, JSON.stringify(store))
}

export function loadCurrentPosts() {
  const workspace = readState().workspace
  if (!workspace) return []
  return closePending(postsOf(read(), workspace))
}

export function loadCurrentSessions(): Record<string, StoredMessage[]> {
  const workspace = readState().workspace
  if (!workspace) return {}
  return sessionsOf(read(), workspace)
}

export function savePosts(workspace: string, posts: unknown): void {
  if (!Array.isArray(posts) || readState().workspace !== workspace) return
  write(scrubValue(putPosts(read(), workspace, posts), readKey() ?? ''))
}

// A history write must not fail the turn. The jsonl session log is the replay source.
export function saveSession(workspace: string, postId: string, messages: StoredMessage[]): void {
  try {
    write(scrubValue(putSession(read(), workspace, postId, messages), readKey() ?? ''))
  } catch {
    return
  }
}
