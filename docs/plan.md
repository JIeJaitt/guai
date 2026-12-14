# Development plan

Repository copy of the plan. The `guai-plan` canvas is an earlier interactive view and does not include this update.

P0 through P6 are in the [current build](README.md). The next slice is plan mode.

## Aim

One session that can read, edit, and run inside a real repository, and that asks before it writes or executes. The existing window stays. The kernel attaches to the cards that are already there.

## Phases

| Phase | Work | Exit test | Build |
| --- | --- | --- | --- |
| P0 Shell | Home is a session feed. A card can show a tool trace and a diff. Settings lists the API, rules, skills, MCP, subagents, and sensitive commands. | Sending a line returns the fixed reply that the kernel is not connected. | Done. The fixed reply is gone. |
| P1 Speak | Store the key with the operating system. Persist the base URL, the model, and the last workspace. Stream `deepseek-chat`. One jsonl file per session, replayed on launch. | A question that needs no file read streams, and the same session is still there after restart. | Done. |
| P2 Look | `read`, `glob`, and `grep`. The real path must stay inside the workspace. Reads are allowed. | Asking where a piece of logic lives returns a path that is a real file in the repository. | Done. |
| P3 Edit | `edit` and `write`, ask first. Preview with the diff. Write only after approval. The change list reads `git diff --numstat`. | A small real change lands. Rejecting a bad diff leaves the file untouched. | Done. |
| P4 Run | Shell cwd is the workspace. Start `powershell.exe -NoProfile` with an argument array. Cap time and output. A sensitive phrase asks again. | The project test command can run. `git push --force` stops before it starts. | Done. The sensitive-command settings page edits the phrase list. Clearing it restores `rm -rf`, `git push --force`, and `mkfs`. |
| P5 Remember | Read `GUAI.md` at the workspace root, and an existing `AGENTS.md`, with a size cap. Skills contribute name and description only. The body is read when the model names the skill. | A rule such as "commit subjects in English" holds without being repeated in the chat. | Done. |
| P6 Continue | Stop. A line typed while a step is running waits until that tool finishes, then enters the same loop. When the context is full, fold earlier turns into one summary event. Show usage in the header. Strip keys from logs. | Stopping mid-change, then adding a requirement, continues that change. | Done. The transcript budget is 24,000 characters minus the system prompt. |

`call_agent` is also in. Settings stores an enabled flag, a command, arguments, and a model for Claude Code, Codex, and Cursor Agent. The tool asks once, then starts that program in the workspace. The 子代理 page is still a label.

## Kernel shape

The loop lives in the Electron main process, in `src/main/chat.ts`. File tools, the shell, the jsonl log, rules, skills, and git status sit beside it. `src/main/ipc.ts` is the window boundary. The renderer sends the user line, the approval, and stop. The key and file operations stay out of the renderer.

One step runs from the window to the loop, from the loop to the model and to the policy, from the policy to the tools, and from the tools to the workspace. The loop appends every step to the session jsonl. The card is a projection of that log. A restart replays it. Another folder shows that folder's own sessions.

The planned `src/kernel/` split was not made. Unit tests cover files, the shell, replay, rules, skills, history, and agent launch. A full model turn still runs inside the app.

## Default permissions

An action plus a resource. The decision is allow, ask, or deny. A later rule overrides an earlier one.

| Action | Resource | Default |
| --- | --- | --- |
| read, glob, grep | Inside the workspace | Allow |
| read, glob, grep | Outside the workspace | Deny |
| edit / write | Inside the workspace | Ask |
| edit / write | Outside the workspace | Deny |
| shell | Any command | Ask |
| shell | A sensitive phrase matches | Ask again |
| call_agent | An enabled local program | Ask once |

Asking and the path check stop mistakes. A command the user accepts can do anything that user can do. This version does not promise a sandbox.

## Decisions locked for the first version

| Decision | Rule | Build |
| --- | --- | --- |
| Source of truth | Append-only event log. The turn on the card is a projection, replayed on restart. | Done. Each session is `sessions/*.jsonl`. |
| Scope | One session belongs to one directory. | Done. Each folder keeps its own sessions. |
| Model | OpenAI-compatible `deepseek-chat` first. A thinking model waits until `reasoning_content` can be sent back unchanged. | `deepseek-chat` is the default. Thinking models are not connected. |
| Skills | `SKILL.md`. Inject the name and description. Read the body when the model names the skill. | Done, through `read_skill`. |
| Rules | `GUAI.md` at the workspace root, plus an existing `AGENTS.md`. Cap the total size. | Done. |
| Check | File and shell behavior can be tested without a window. | Done for those tools. |

## Next

Ask, Plan, Debug, and Multitask are specified together in [features/ask-plan-debug-multitask.md](features/ask-plan-debug-multitask.md) ([中文](features/ask-plan-debug-multitask.zh.md)). That document replaces the earlier plan-mode-only note. The default session stays on today's full tool list until the user picks a mode.

## Later

MCP is one local stdio server. Each of its tool calls asks. The settings JSON stays a label until then.

The 子代理 page stays a label. `call_agent` already launches Claude, Codex, or Cursor.

Hooks, a local port, embeddings, proxy, custom headers, and theme stay labels. Grep is enough for search.
