# guai

guai is a local agent workbench. It is an Electron app. The model runs through an OpenAI-compatible HTTP API. Files and commands stay on this computer.

## Minimum tool

A usable coding tool, at this stage, does six things:

1. Open one local folder. Reads and writes stay inside it.
2. Call a configurable model. The API key is encrypted with the operating system and is not shown again.
3. Read a text file in that folder.
4. Propose one exact text replacement and show the diff. The file changes only after the user chooses Write.
5. Run one PowerShell command with that folder as the working directory. The command starts only after the user chooses Run.
6. Continue the same turn after the user approves or rejects. The model sees the result and can read, edit, or run again.

One reply may ask for only one approval. A later step in the same turn can ask for the next action. The loop stops after eight model steps.

## Safety limits

File tools resolve the real path and refuse anything outside the workspace, including a symlink that points out.

`old_string` must match the file once. Zero matches and repeated matches do not write.

Every command asks first. The phrases `rm -rf`, `git push --force`, and `mkfs` are marked on the card. The settings screen does not control that list yet.

Approval is not a sandbox. A command the user accepts can do anything that user can do. The working directory starts as the workspace, and nothing else is confined.

Commands run as `powershell.exe -NoProfile -NonInteractive -Command`. Output is capped, and a command is stopped after 60 seconds.

## Not in this stage

Session history is kept until the app quits or the folder changes. It is not restored on the next launch.

Skills, MCP, subagents, plan mode, parallel sessions, and cloud runs are settings-screen labels only.

## Run

```bash
npm install
npm run dev
```

Save the base URL, model, and key in Settings. The fields save when they lose focus. Then choose a folder under Workspace.
