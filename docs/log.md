# Development log

## 2026-11-27

The repository started as a local Electron and React shell. The home view is a feed of task cards. A card can show a tool trace and a diff. The settings list covers the API, workspace, skills, MCP, subagents, and command confirmation. None of those controls called a model. Sending a line kept a fixed reply on the card.

## 2026-12-14

Compared the first session of DeepSeek Harness, Claude Code on the desktop, and the Codex view in the ChatGPT desktop app. The shared minimum is a folder, a model call, a file read, one approved edit, and a command that also waits for approval. Skills, MCP, and subagents show up after that first edit.

The kernel landed in the Electron main process. The renderer only sends the user line and the approval. The key is stored with `safeStorage`. `read_file` and `propose_edit` cannot leave the folder. A proposed edit is written only after the user accepts it, and the file is read again at that moment so a changed file is not overwritten with a stale diff.

The same turn now continues after that decision. `run_command` asks before PowerShell starts, then returns the exit code and output to the model. The model can take another step in that turn.

Each session is now an append-only jsonl log. Restarting replays it, so the feed is a projection of that log rather than memory that dies with the window. The key is scrubbed before any event is written. Glob and grep stay inside the workspace. Whole-file write asks before it writes. A sensitive command asks a second time after Run. `GUAI.md`, `AGENTS.md`, and skill names enter the prompt; skill bodies wait for `read_skill`. Stop aborts the current step, a line typed during a tool step is queued into the same session, and an over-long transcript is folded into a summary event. The header shows usage, or an estimated character count when the stream has none. Approval is still not a sandbox.

The planning notes are one canvas with three sections, copied into [plan.md](plan.md), [estimate.md](estimate.md), and [first-step.md](first-step.md). The estimate stays the 2026-12-11 snapshot from before this kernel. The plan page marks what this build already covers.

Settings can now store a command, arguments, and model for Claude Code, Codex, and Cursor Agent. `call_agent` asks once, then starts that program with an argument array in the workspace. The 子代理 page is still only a label.

[plan.md](plan.md) now matches this build. P0 through P6 are in.

Feature specs now live under [features/](features/agent.md). The first spec is Ask, Plan, Debug, and Multitask as one change: a session mode and tool policy, a debug phase list, and Git worktrees for parallel tasks. Each feature document is an English file and a Chinese `.zh.md` file with the same content.

That spec is now in the kernel. The composer sets the session mode instead of prepending a line. Ask, Plan, and the read-only Debug phases do not receive write or command tools. Plan text is a session event the user can edit. Build apart and Multitask add up to three Git worktrees; applying a diff still goes through the existing approval path. A fourth concurrent turn is refused. New sessions still start in Agent mode.

Ask, Plan, Debug, and Multitask landed in the Electron main process. The implementation — the session mode event, the tool filter, the debug phases, and the Git worktrees — is in the 实现 section of [features/ask-plan-debug-multitask.zh.md](features/ask-plan-debug-multitask.zh.md).
