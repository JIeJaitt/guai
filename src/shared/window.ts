// The renderer title bar and the Windows caption buttons share this height.
export const menuBarHeight = 48

// Room left of the min, max, and close buttons so the menu labels stay clear.
export const captionButtonWidth = 138

export const windowCommands = [
  'undo',
  'redo',
  'cut',
  'copy',
  'paste',
  'selectAll',
  'zoomIn',
  'zoomOut',
  'zoomReset',
  'fullscreen',
  'quit'
] as const

export type WindowCommand = (typeof windowCommands)[number]

export function isWindowCommand(value: unknown): value is WindowCommand {
  return typeof value === 'string' && (windowCommands as readonly string[]).includes(value)
}
