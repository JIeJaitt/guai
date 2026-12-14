# Development plan

Repo copy of the plan section in the `guai-plan` canvas. The canvas is the interactive view. This page is the copy that stays with the repository.

The canvas was written while the window was a static shell. The [current build](README.md) already runs a minimum loop in the Electron main process: one folder, a streaming model call, `read_file`, one approved edit, and one approved PowerShell command. The phases below keep their original exit tests. The status column is the build on 2026-12-14.

## Aim

One session that can read, edit, and run inside a real repository, and that asks before it writes or executes. The existing window stays. The kernel attaches to the cards that are already there.

## Phases

Order matters more than the calendar. A phase starts when the previous exit test is true. The original calendar guess was four to six full-time weeks to reach P4.

| Phase | Work | Exit test | 2026-12-14 |
| --- | --- | --- | --- |
| P0 Shell | Home is a session feed. A card can show a tool trace and a diff. The rail has a timeline and a change list. Settings lists the API, rules, skills, MCP, subagents, and sensitive commands. | Sending a line returns the fixed reply that the kernel is not connected. | Done. The fixed reply is gone. |
| P1 Speak | Store the key with the operating system. Persist only the base URL, the model, and the last workspace. Stream `deepseek-chat`. One jsonl file per session, replayed on launch. | A question that needs no file read streams, and the same session is still there after restart. | Key, base URL, model, and last workspace persist. The turn streams. The session is dropped when the window closes or the folder changes. |
| P2 Look | `read`, `glob`, and `grep`. The real path must stay inside the session directory. Reads are allowed. Tool cards use the existing turn layout. | Asking where a piece of logic lives returns a path that is a real file in the repository. | `read_file` is in. `glob` and `grep` are not. |
| P3 Edit | `edit` and `write`, ask first. Preview with the existing diff. Write only after approval. The change list reads `git diff --numstat`. | A small real change lands. Rejecting a bad diff leaves the file untouched. | `propose_edit` asks, then writes. Rejecting leaves the file. The rail is not fed by `git diff`. |
| P4 Run | Shell cwd is the session directory. Start `powershell.exe -NoProfile` with an argument array. Cap time and output. A sensitive phrase asks again even if ordinary commands were allowed. | The project test command can run. `git push --force` stops before it starts. | `run_command` asks, then runs PowerShell with a 60 second cap. `rm -rf`, `git push --force`, and `mkfs` are marked on the card. Settings does not own that list, and there is no second question. |
| P5 Remember | Read `GUAI.md` at the workspace root, and an existing `AGENTS.md`, with a size cap. Skills contribute name and description only. The body is read when the model names the skill. | A rule such as "commit subjects in English" holds without being repeated in the chat. | Not started. |
| P6 Continue | Stop. A line typed while a step is running waits until that tool finishes, then enters the same loop. When the context is full, fold earlier turns into one summary event. Show usage in the header. Strip keys from logs. | Stopping mid-change, then adding a requirement, continues that change. | The same turn continues after approval, up to eight model steps. Stop, steer, summary, usage, and redacted logs are not in. |

## Kernel shape

The loop is a TypeScript module in the Electron main process. It does not depend on the window. The renderer sends the user line, the approval, and stop. The main process pushes events back. The key and file operations stay out of the renderer.

One step runs from the window to the loop, from the loop to the model and to the policy, from the policy to the tools, and from the tools to the workspace. The loop appends every step to an event log. Tool results return to the loop and are appended to that same log. The card is a projection of the log. A restart replays the log.

Modules named by the plan:

- `src/kernel/events.ts`
- `src/kernel/loop.ts`
- `src/kernel/provider.ts`
- `src/kernel/policy.ts`
- `src/kernel/store.ts`
- `src/kernel/tools/` for read, glob, grep, edit, write, and shell
- `src/main/ipc.ts`

The same module must be able to run one turn against a temporary directory with no window. The 2026-12-14 code lives in `src/main/chat.ts`, `src/main/store.ts`, and `src/shared/kernel.ts` instead of that split.

## Default permissions

An action plus a resource. The decision is allow, ask, or deny. A later rule overrides an earlier one.

| Action | Resource | Default |
| --- | --- | --- |
| read | Inside the workspace | Allow |
| read | Outside the workspace | Deny |
| edit / write | Inside the workspace | Ask |
| edit / write | Outside the workspace | Deny |
| shell | Any command | Ask |
| shell | A sensitive phrase matches | Ask again |

The sensitive phrases carried from the settings screen are `rm -rf`, `git push --force`, and `mkfs`.

Asking and the path check stop mistakes. A command the user accepts can do anything that user can do. The product says so. This version does not promise a sandbox.

## Decisions locked for the first version

| Decision | Rule | 2026-12-14 |
| --- | --- | --- |
| Source of truth | Append-only event log. The turn on the card is a projection, replayed on restart. | Events exist for one running turn. They are not replayed after restart. |
| Scope | One session, one directory. A different directory is a new session. | The open folder is the workspace. Changing it drops the conversation. |
| Model | OpenAI-compatible `deepseek-chat` first. A thinking model waits until `reasoning_content` can be sent back unchanged. | `deepseek-chat` is the default. Thinking models are not connected. |
| Skills | `SKILL.md`. Inject the name and description. Read the body when the model names the skill. | Settings label only. |
| Rules | `GUAI.md` at the workspace root, plus an existing `AGENTS.md`. Cap the total size. | Not read. |
| Check | The same module runs one turn on a temporary directory with no window. | File and shell checks exist. A headless turn runner does not. |

## After P4

MCP. The settings JSON stays until then.

A read-only subagent, with a smaller tool set than the main session.

Hooks at session start and end.

Plan mode: read only until the user accepts the plan, then edit.

A local port so a later command-line client can use the same loop.

A codebase embedding index, after grep is not enough.

The settings catalog is the product surface, not the first week's work. The early plan persists the API, the model, and the last workspace, and leaves the other controls as they are until their phase. The current build persists those three plus the key.
