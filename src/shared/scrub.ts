// Redacts the API key before a string is written to a session log or a tool result.

export function scrubText(text: string, secret: string): string {
  if (secret.length < 8 || !text.includes(secret)) return text
  return text.split(secret).join('[redacted]')
}

export function scrubValue<T>(value: T, secret: string): T {
  if (secret.length < 8) return value
  if (typeof value === 'string') return scrubText(value, secret) as T
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, secret)) as T
  if (value && typeof value === 'object') {
    const next: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value)) next[key] = scrubValue(item, secret)
    return next as T
  }
  return value
}
