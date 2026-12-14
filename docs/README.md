# guai

guai is a local agent workbench. It is an Electron app. The model runs through an OpenAI-compatible HTTP API. Files and commands stay on this computer.

## Minimum tool

A usable coding tool, at this stage, does six things:

1. Open one local folder. Reads, searches, and writes stay inside it.
2. Call a configurable model. The API key is encrypted with the operating system and is not written into the session log.
3. Read a text file, glob, or search for a literal string in that folder.
4. Propose one exact text replacement, or create or replace a whole text file, and show the diff. The file changes only after the user chooses Write.
5. Run one PowerShell command with that folder as the working directory. The command starts only after the user chooses Run. A sensitive phrase asks a second time.
6. Continue the same turn after the user approves or rejects. The model sees the result and can read, edit, or run again.

One reply may ask for only one approval. A later step in the same turn can ask for the next action. The loop stops after eight model steps. Stop aborts the current model or tool step. A line sent during a tool step is queued and delivered into the same session after that step ends.

## Safety limits

File tools resolve the real path and refuse anything outside the workspace, including a symlink that points out.

`old_string` must match the file once. Zero matches and repeated matches do not write.

Every command asks first. The phrases `rm -rf`, `git push --force`, and `mkfs` ask a second time after Run. The sensitive-command settings page edits that same list. Clearing it restores those three phrases.

Approval is not a sandbox. A command the user accepts can do anything that user can do. The working directory starts as the workspace, and nothing else is confined.

Commands run as `powershell.exe -NoProfile -NonInteractive -Command`. Output is capped, and a command is stopped after 60 seconds. The right-hand list titled 本次改动 is `git diff --numstat` for the open folder. If git fails, that list shows a short error instead of sample files.

## Local agents

Settings has a 本地代理 page. It stores an enabled flag, a command, extra arguments, and a model for Claude Code (`claude`), Codex (`codex`), and Cursor Agent (`cursor-agent`). An empty command uses that default name. The page does not store a secret.

`call_agent` asks once, then starts that program with an argument array. The working directory is the workspace. Output is capped, and the process is stopped after 60 seconds. The launch uses each program's one-shot form: Claude `--print` with `--permission-prompts none`, Codex `exec`, and Cursor `--print` with `--trust`. User arguments come next, then `--model` when a model is set, then the prompt as one argument after `--`. A `.cmd` or `.ps1` is not run through `cmd.exe`. Cursor's Windows installer is resolved to its `node.exe` and `index.js`. The existing 子代理 page stays a label.

The API key is scrubbed before a session event or tool result is written to disk.

## History

Each session is an append-only jsonl file under the app user-data directory (`sessions/*.jsonl`). The turns on screen are a projection of that log. Restarting replays the log, so the same conversation is still there. Choosing another folder shows that folder's own sessions. A card that was still waiting for approval when the app closed is kept as not written or not run.

At the start of a turn, `GUAI.md` and `AGENTS.md` in the folder root are added to the prompt when they exist. Their combined text is capped. Skills are scanned from the configured skill directory and from `SKILL.md` files in the workspace. Only the name and description are injected. The model reads one skill body with `read_skill`.

When the transcript would pass a fixed character budget (24,000 characters, minus the system prompt), earlier turns are folded into one summary event in the jsonl and the recent turns are kept.

The header shows token usage for the open session when the API returns usage. If a stream does not include usage, the count is an approximate character total and is labeled as an estimate.

## Next

Ask, Plan, Debug, and Multitask are in this build. The spec is [features/ask-plan-debug-multitask.md](features/ask-plan-debug-multitask.md) ([中文](features/ask-plan-debug-multitask.zh.md)). A session has one mode, stored as a `mode` event. Ask and Plan, and Debug's investigate and wait phases, only receive read tools. Plan can be edited on the card, then built here or split into worktrees. Debug walks hypotheses, logs, a user reproduction, a small fix, and log removal. Multitask runs at most three children, each in its own Git worktree. The open folder stays unchanged until the user applies a child's diff. New sessions still start in Agent mode.

## Not in this stage

Proxy, custom headers, theme, embeddings, a real sandbox, MCP, hooks, subagents, and a local port are settings-screen labels only. Approval is not a sandbox. The 子代理 page is one of those labels. `call_agent` is the local Claude, Codex, and Cursor launch, described above.

## Run

```bash
npm install
npm run dev
```

Save the base URL, model, and key in Settings. The fields save when they lose focus. Then choose a folder under Workspace.

Unit tests bundle with esbuild because Node cannot import the extensionless TypeScript sources. `out/` is gitignored.

```bash
npx tsc --noEmit -p tsconfig.node.json
npx tsc --noEmit -p tsconfig.web.json
npx esbuild src/main/files.test.ts src/main/shell.test.ts src/main/session.test.ts src/main/context.test.ts src/main/history.test.ts src/main/agents.test.ts src/main/apis.test.ts src/main/worktree.test.ts src/main/runs.test.ts src/main/guard.test.ts --bundle --platform=node --format=cjs --outdir=out/tests
npx esbuild src/shared/mode.test.ts --bundle --platform=node --format=cjs --outfile=out/tests/mode.test.js
node --test out/tests/files.test.js out/tests/shell.test.js out/tests/session.test.js out/tests/context.test.js out/tests/history.test.js out/tests/agents.test.js out/tests/apis.test.js out/tests/mode.test.js out/tests/worktree.test.js out/tests/runs.test.js out/tests/guard.test.js
```

## Planning notes

One canvas beside the chat has three sections: the plan, the estimate, and the first step. The repository copies are:

- [plan.md](plan.md), phases P0–P6 as built.
- [features/agent.md](features/agent.md) and [features/agent.zh.md](features/agent.zh.md), what a feature document in that directory records. Each spec is an English file and a Chinese file. The first pair is [features/ask-plan-debug-multitask.md](features/ask-plan-debug-multitask.md) and [features/ask-plan-debug-multitask.zh.md](features/ask-plan-debug-multitask.zh.md).
- [estimate.md](estimate.md), the 2026-12-11 person-day snapshot. It counted a kernel that was not connected yet.
- [first-step.md](first-step.md), why the first demonstration is one approved edit in a real folder.
- [todo.md](todo.md), why the kernel stays in the Electron main process.
