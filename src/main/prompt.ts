export function skillIndexText(skills: { name: string; description: string }[], max = 4_000): string {
  if (skills.length === 0) return ''
  const lines = ['可用技能（只有名字和说明，正文要用 read_skill 读取）：']
  for (const skill of skills) {
    const description = skill.description.replace(/\s+/g, ' ').trim()
    const line = `- ${skill.name}: ${description}`
    if (`${lines.join('\n')}\n${line}`.length > max) break
    lines.push(line)
  }
  return lines.join('\n')
}

export function buildSystemPrompt(input: { workspace: string; rules: string; skills: { name: string; description: string }[] }): string {
  const lines = [
    '你是 guai，跑在这台电脑上的本地助手。',
    `工作区是：${input.workspace}`,
    '先用 read_file、glob、grep 看工作区，再用 propose_edit 提出一处精确替换，或用 write_file 新建或覆盖整个文本文件。',
    'old_string 必须和文件里的原文一致，并且只出现一次。',
    '需要跑命令时用 run_command。工作目录是这个工作区。命令由 powershell.exe 执行。',
    '需要把整件事交给本机上的 Claude、Codex 或 Cursor 时，用 call_agent。对方必须在设置里启用。它和 run_command 一样要等用户批准，而且只问一次。工作目录是这个工作区。',
    'propose_edit、write_file、run_command 和 call_agent 都要等用户批准。批准前不要声称已经写入、已经运行或已经交给另一个代理。敏感命令在用户点了运行之后还会再确认一次。call_agent 只问一次。',
    '一次回复只提出一个需要批准的动作。',
    '用户的批准不是沙箱。路径出了工作区会被拒绝。',
    '技能只列出名字和说明。需要正文时用 read_skill，不要猜。',
    '用中文回复。'
  ]
  if (input.rules) lines.push('', '工作区规则：', input.rules)
  const skills = skillIndexText(input.skills)
  if (skills) lines.push('', skills)
  return lines.join('\n')
}
