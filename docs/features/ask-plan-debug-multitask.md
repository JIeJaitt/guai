# Ask, Plan, Debug, and Multitask

Status: design, not implemented. Date: 2026-12-14.

Chinese: [ask-plan-debug-multitask.zh.md](ask-plan-debug-multitask.zh.md).

This document specifies one change. The four modes share a session mode, a tool policy, and the existing approval loop. Multitask adds Git worktrees and more than one running turn.

Expected files:

- `src/shared/mode.ts` and `src/shared/mode.test.ts`
- `src/shared/session.ts`
- `src/shared/kernel.ts`
- `src/main/chat.ts`
- `src/main/prompt.ts`
- `src/main/worktree.ts` and `src/main/worktree.test.ts`
- `src/main/ipc.ts`
- `src/preload/index.ts`
- `src/renderer/src/components/Article.tsx`
- `src/renderer/src/App.tsx`

The menu labels already in the window are the product strings 询问, 计划, 调试, and 多任务.

## Background

The current build can read, search, propose an edit, write a whole file, run PowerShell, and launch a local Claude, Codex, or Cursor agent. Writes and commands wait for approval. A session is an append-only jsonl log. Restart replays it. See [../README.md](../README.md).

The composer `+` menu does not switch a mode. For Ask, Plan, and Debug it prepends a Chinese instruction to the draft. Multitask is a disabled row whose hint says it is not available. `postChat` in `src/main/chat.ts` always sends the full `tools` array. A prompt prefix does not remove `propose_edit`, `write_file`, `run_command`, or `call_agent`.

Those four behaviors are the next feature. They are one change because Plan's parallel build is Multitask, and Ask's tool list is the read-only half of Plan and of the first Debug phase.

## Goals

- A session has one mode: Agent, Ask, Plan, Debug, or Multitask. Agent is the default and is today's loop.
- Ask, Plan, and the investigate phase of Debug cannot write files, run commands, or call a local agent. The model is not offered those tools, and a call is rejected if one arrives.
- Plan shows an editable plan on the card. "Build here" continues in the open folder with today's approvals. "Build apart" runs the independent items as Multitask.
- Debug moves through hypotheses, log edits, a user reproduction, a small fix, and removal of the logs.
- Multitask runs up to three child turns, each in its own Git worktree. The open folder is unchanged until the user applies a child diff.
- The mode survives restart because it is an event in the session log.

## Non-goals

- A read-only shell for Ask. `run_command` is PowerShell and is not a sandbox. Cursor's Ask mode can use a read-only terminal. This version does not.
- Worktree setup scripts, dependency install, cloud virtual machines, and opening a pull request.
- Nested Multitask, or a child that calls `call_agent`.
- Combining Debug with Multitask. Reproduction happens in the folder the user already has open.
- MCP, hooks, embeddings, proxy, and the 子代理 settings page.
- Changing the default of a new session away from Agent.

## Current code

`src/main/chat.ts` keeps one process-wide `running` flag. A second send on the same post is queued. A send on any other post returns "上一次还没结束。" `stopRun` aborts the active controller. One turn accepts one held approval at a time. The model step limit is eight.

`src/main/prompt.ts` tells the model to use every tool. The prompt is rebuilt from the workspace, `GUAI.md`, `AGENTS.md`, and the skill index.

`src/shared/session.ts` projects jsonl events into posts, turns, patches, and commands. There is no mode event.

`src/main/git.ts` runs `git diff --numstat` for the rail. It does not create worktrees.

`src/renderer/src/components/Article.tsx` holds `composerModes`. `useMode` only concatenates a prefix onto the draft.

File tools already resolve the real path and refuse a path outside their workspace root. A child whose workspace root is the worktree is confined by that existing check. The shell is not confined that way.

## Comparable research

The menu matches Cursor's Plan, Debug, Multitask, and Ask modes. The sentences under those names in the screenshot were not found verbatim on the pages below.

### Ask

Ask answers questions about the codebase and does not edit files. Source: [Ask mode](https://cursor.com/cn/help/ai-features/ask-mode).

Cursor 2.2 added a read-only terminal in Ask mode, for example to inspect git commits. Source: [changelog 2.2](https://cursor.com/changelog/2-2). This repository does not copy that, for the reason in Non-goals.

The help page says each of Agent, Ask, Plan, and Debug has its own context, and switching modes starts a new context. Source: [Agent mode](https://cursor.com/cn/help/ai-features/agent). This repository keeps one session and changes the tool policy. The page also says project rules apply in all of those modes. Rules here already enter every prompt through `readRules`.

### Plan

Plan mode researches the codebase, asks clarifying questions, and writes a plan the user can edit before any build. The user then builds the plan. Source: [Plan mode](https://cursor.com/cn/docs/agent/plan-mode).

In Cursor's terminal UI, only Markdown files may be edited until the plan is approved, and auto-approve does not skip that review. Source: [Plan mode](https://cursor.com/docs/agent/plan-mode).

Cursor saves plans under the home directory by default and can move one into the workspace. This repository stores the accepted text as a session event. It does not write a second plan file.

The help page's mode table says Plan may edit files after the user approves the plan. Source: [Agent mode](https://cursor.com/cn/help/ai-features/agent).

### Debug

Debug mode is a separate loop. The agent reads the code and states multiple hypotheses, inserts logs that can test those hypotheses, and asks the user to reproduce the bug. It then makes a small fix from the runtime data. The user reproduces again. If the user marks it fixed, the agent removes the logs. If the user does not, the agent adds logs and the user reproduces again. Source: [Introducing Debug Mode](https://cursor.com/blog/debug-mode), [changelog 2.2](https://cursor.com/changelog/2-2).

The announcement does not name a debug server and does not publish a tool allow-list. Log collection in this repository is the next user message, not a new listener.

### Multitask and worktrees

`/multitask` runs async subagents instead of queueing the requests. It also splits a larger task into smaller chunks and runs those chunks at once. Source: [changelog 3.2](https://cursor.com/changelog/04-24-26).

"Build in Parallel" finds the independent parts of a plan and runs them with async subagents. Dependent steps stay in order. Source: [changelog 3.3](https://cursor.com/changelog/05-07-26).

The same 3.2 release describes worktrees as isolated tasks on different branches. The worktree document says each task gets its own checkout and its own branch, and the main checkout stays untouched. After the run, the user can keep working there, commit from there, or bring the result back. `/apply-worktree` brings the result into the main checkout. `/delete-worktree` removes the isolated checkout. `/best-of-n` gives each candidate its own worktree and does not merge on its own. Source: [changelog 3.2](https://cursor.com/changelog/04-24-26), [worktrees](https://cursor.com/docs/configuration/worktrees).

Those pages do not state a maximum number of parallel agents. They do not state whether each edit inside a worktree asks for approval. They do not state that `/multitask` itself creates a worktree. This repository chooses worktrees as the isolation for Multitask because that is the documented way Cursor keeps parallel edits off the main checkout.

## Decisions

| Topic | Choice |
| --- | --- |
| Default mode | Agent. The session keeps working as it does today until the user picks another mode. |
| Where the mode lives | A `mode` event in that session's jsonl. The renderer selection is a view of the last event. |
| Switching | The open session stays. A turn already running keeps the mode it started with. The new mode applies to the next turn. |
| Enforcement | Filter `tools` before `postChat`. Reject a denied call inside `applyToolCalls` with a tool result. Delete the draft prefix. |
| Ask and Plan tools | `read_file`, `glob`, `grep`, `read_skill`. |
| Plan text | The card shows the assistant plan. The user can edit it. The accepted text is a `plan` event. No home-directory file. |
| Build here | A new turn in Agent mode on the open folder. Existing per-edit and per-command approval applies. |
| Build apart | The accepted plan is split into tasks. Independent tasks use the Multitask runner. A task with `after` waits. |
| Debug record | The next user message is the reproduction. No log server. |
| Multitask isolation | `git worktree add` on a new branch. The child workspace is that directory. |
| Child edits | Applied in the worktree without a per-hunk prompt. They are not the user's open folder. |
| Child commands | Still ask. A sensitive phrase still asks a second time. `call_agent` is denied. |
| Apply back | A diff from the worktree onto the open folder. The user approves it, using the existing proposal path. |
| Discard | `git worktree remove` for that child. |
| Cap | Three running turns in the process. The same session still queues. |
| Dirty tree | Children start at `HEAD`. Uncommitted files in the open folder are not copied. The card says so. |
| Not a Git repository | Multitask and Build apart stop with an explanation. They do not copy the folder. |
| Step limit | Eight model steps for a single-session turn and for each child. |

## Architecture

```text
composer mode
    -> mode event in sessions/*.jsonl
    -> runTurn reads the mode at start
         -> buildSystemPrompt(mode, phase)
         -> postChat(tools for that mode)
         -> applyToolCalls rejects anything outside the policy
Ask / Plan / Debug
    -> one turn, one workspace, one approval
Plan "Build apart" / Multitask
    -> read-only split on the open folder
    -> up to 3 children
         -> git worktree add
         -> child jsonl, workspace = worktree
         -> Agent tools inside that root
    -> user applies or discards
         -> proposal on the open folder, or worktree remove
```

The path jail does not need a second implementation. `readWorkspaceFile` and the write helpers already take the workspace root. The child passes the worktree path as that root.

`running` becomes a set of active post ids, capped at three. `stopRun` today aborts one controller. Multitask stop aborts the parent and every child started from that parent.

A child session is its own jsonl file. Its `meta` event records `parentId`. The home list for the open folder does not show child posts, because history is filtered by workspace path. The parent card lists the children.

## Session events

Add these to `SessionEvent` and project them in `projectSession`:

| Event | Fields | Meaning |
| --- | --- | --- |
| `mode` | `mode`, `at` | Last mode for this session. |
| `plan` | `planId`, `text` | Editable plan text. |
| `plan-resolved` | `planId`, `action` | `build-here`, `build-apart`, or `revise`. |
| `debug` | `phase` | `investigate`, `instrument`, `wait`, `fix`, or `cleanup`. |
| `tasks` | `tasks` | `{ id, title, after: string[] }`. |
| `task` | `taskId`, `worktree`, `branch`, `status` | Child lifecycle. `status` is `running`, `done`, `failed`, `applied`, or `discarded`. |

`revise` leaves the session in Plan. `build-here` appends a user line that contains the accepted plan and sets the next turn to Agent. `build-apart` appends the same line and starts the splitter.

Debug phases:

| Phase | Writes and commands | How it advances |
| --- | --- | --- |
| `investigate` | Denied | The assistant message states hypotheses. The next model step may enter `instrument`. |
| `instrument` | `propose_edit` and `write_file` allowed, still one approval at a time | After an approved edit, phase becomes `wait`. |
| `wait` | Denied | The next user message sets phase to `fix` and is the reproduction record. |
| `fix` | Edits allowed, with approval | The user chooses fixed or not fixed. |
| `cleanup` | Edits allowed, with approval, and the prompt says to remove the logs | After the approved removal, phase returns to `investigate` only if the user said it is not fixed. Fixed ends the debug loop and leaves the mode on Debug until the user switches. |

If the user says the bug remains, phase returns to `instrument`.

## Behavior

### Agent

Unchanged. All current tools. Writes and commands ask. A sensitive command asks again. `call_agent` asks once.

### Ask

The system prompt says to answer from the workspace and not to claim that a file changed or a command ran. Denied tools are omitted. A denied call returns a tool result that names the mode. The turn ends when the model stops calling tools, at eight steps, or when the user stops it.

### Plan

Same tools as Ask. The prompt asks for a plan: files to change, order, and what will be left alone. Clarifying questions are part of the assistant text. There is no separate question tool in this version.

The card shows the plan in a text field seeded from that reply. The user can edit it before choosing.

"Build here" does not continue inside the read-only request. It starts a new turn so `postChat` receives the Agent tool list. That turn still asks before each write and command.

"Build apart" is refused with a visible reason when `git rev-parse --is-inside-work-tree` fails. Otherwise the splitter, which is one read-only turn, emits `tasks`. A task whose `after` list is empty can start. A task waits until every id in `after` has status `done`. A failed task does not start its dependents.

### Debug

The prompt for `investigate` requires more than one hypothesis and forbids a fix. The prompt for `instrument` allows only log lines. The prompt for `fix` says to change the cause shown by the reproduction message. The prompt for `cleanup` says to remove those logs and leave the fix.

The user does not type a phase name. The buttons are "仍有问题" and "修好了", shown when phase is `fix`. Sending a normal message during `wait` is the reproduction.

### Multitask

The first turn is read-only on the open folder, same as Ask, plus a `propose_tasks` tool. That tool only records tasks. It does not write files. When the turn finishes, the runner creates worktrees for tasks that have no unmet `after`.

Creating a worktree:

```text
git worktree add -b guai/<id> <userData>/worktrees/<repo>/<id> HEAD
```

`<repo>` is a stable hash of the open folder's real path. The branch name is unique to the child. The command uses an argument array, the same way `src/main/git.ts` calls git. If the branch name or the path is already present, the child is marked `failed` and the others may still start.

The child prompt includes the task title and the parent plan text. Its workspace is the worktree. Its mode is Agent. File tools write there immediately. `run_command` and the sensitive-command check are unchanged. `call_agent` and `propose_tasks` are absent.

The parent card shows each child's status and a short diff stat from that worktree. "拿回来" builds a proposal against the open folder from `git diff <base>` in the worktree. Approval writes through the existing edit path. Overlapping edits that no longer match are rejected and the file in the open folder is left as it is. "丢掉" removes the worktree and deletes the branch if it is not checked out anywhere else.

Stop on the parent aborts every running child of that parent.

The card states that the children started from `HEAD` and did not include uncommitted work in the open folder.

## UI

The `+` menu sets the session mode. It no longer inserts a prefix. The selected mode stays visible on the composer. Multitask is selectable.

Switching during `running` for that post updates the stored mode and shows that the current turn will finish in the old mode.

Plan, Debug, and Multitask actions are buttons on the card, next to the existing Write and Run buttons. They call the existing decide channel where the action is an approval, and a new IPC method where the action only changes mode or phase.

## Development guide

Do this in order. Each step should pass its test before the next step starts. The feature is not done until the last step passes.

1. Add `src/shared/mode.ts` with the mode names, the debug phases, and `toolsFor(mode, phase)`. Export the denied-call message. Test every mode and phase without Electron.
2. Add the events in `src/shared/session.ts`. Extend `session.test.ts` so a replay restores the mode, the plan text, and the debug phase.
3. Teach `buildSystemPrompt` to take the mode and phase. Keep the current sentences for Agent.
4. In `runTurn`, read the mode once at the start of the turn. Pass the filtered tool list into `postChat`. In `applyToolCalls`, reject a name that `toolsFor` does not allow before any file or process work.
5. Replace the composer prefix with a mode control. `send` includes the mode. The main process appends a `mode` event when it changes. Restart shows the same mode.
6. Render the plan field and the three plan actions. `build-here` must be a new turn. A test can drive the event list without a model and show that the following turn's tool list contains `propose_edit`.
7. Implement the debug phase transitions in `chat.ts`. A test walks `investigate` to `cleanup` using scripted tool names and asserts that `propose_edit` is rejected during `wait`.
8. Add `src/main/worktree.ts`. Tests use a temporary Git repository. Cover add, a second add, remove, and the refusal when the directory is not a repository. Assert that a file written in the worktree is absent from the main checkout.
9. Replace the boolean `running` with a set capped at three. A fourth start fails with the existing busy message. Same-post sends still queue. `stopRun` for a parent aborts its children.
10. Implement `propose_tasks`, the scheduler, child sessions, the apply proposal, and discard. The parent card gets its rows from `task` events.
11. Remove the disabled Multitask row and the prefix strings.

Do not start step 8 before step 4. The worktree runner must use the same tool filter as a normal Agent turn.

## Tests and exit check

Unit tests bundle the way [../README.md](../README.md) describes. Add `src/shared/mode.test.ts` and `src/main/worktree.test.ts` to that esbuild and `node --test` command.

Exit check, without a network call:

- An Ask tool list has no write, command, or `call_agent`. A forced `propose_edit` does not change a fixture file.
- A Plan event edited by the user is the text on the following `plan` event.
- The turn after `build-here` is Agent.
- A Debug session in `wait` rejects `propose_edit`.
- Two worktrees of one repository can each contain a different file change, and the main checkout matches `HEAD` until an apply is approved.
- A fourth concurrent turn is refused.
- A non-repository Multitask start produces the explanation and creates no directory copy.

## Risks

Worktree edits skip the per-hunk prompt. A command the user approves inside the worktree can still affect the rest of the machine. The card should keep the existing sentence that approval is not a sandbox.

`git worktree add` fails when the branch is already checked out, when the path exists, or when the main worktree is mid-rebase. The child fails alone. The parent does not delete the other children.

Applying a diff onto a folder that moved can reject the hunk. The worktree remains until the user discards it or applies a smaller piece.

Three live worktrees plus `node_modules` can use a lot of disk. This version does not install dependencies into the worktree.

## Unresolved

Cursor does not publish the parallel cap. Three is this repository's cap.

Cursor does not say that `/multitask` always uses a worktree. This repository uses a worktree whenever a child may write.

Cursor's Ask mode has a read-only terminal. This version leaves `run_command` out of Ask, Plan, and Debug `investigate` and `wait`.

The fetched Agent help page and the worktree page have also been seen with another product name substituted in the body. The behavior cited above is the behavior on those URLs. The Chinese subtitle lines from the screenshot were not found on those pages.
