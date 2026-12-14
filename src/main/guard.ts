import { commitEdit } from './files'
import { rejectionFor, type DebugPhase, type SessionMode } from '../shared/mode'

// Denied names return before any read or write. Chat uses the same rejectionFor check.
export function proposeEditIfAllowed(input: {
  mode: SessionMode
  phase: DebugPhase | null
  child?: boolean
  root: string
  path: string
  oldString: string
  newString: string
}): { ok: true } | { ok: false; message: string } {
  const rejection = rejectionFor(input.mode, input.phase, 'propose_edit', input.child ?? false)
  if (rejection) return { ok: false, message: rejection }
  const wrote = commitEdit(input.root, input.path, input.oldString, input.newString)
  if (!wrote.ok) return { ok: false, message: wrote.error }
  return { ok: true }
}
