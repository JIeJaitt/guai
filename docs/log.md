# Development log

## 2026-11-27

The repository started as a local Electron and React shell. The home view is a feed of task cards. A card can show a tool trace and a diff. The settings list covers the API, workspace, skills, MCP, subagents, and command confirmation. None of those controls called a model. Sending a line kept a fixed reply on the card.

## 2026-12-14

Compared the first session of DeepSeek Harness, Claude Code on the desktop, and the Codex view in the ChatGPT desktop app. The shared minimum is a folder, a model call, a file read, one approved edit, and a command that also waits for approval. Skills, MCP, and subagents show up after that first edit.

The kernel landed in the Electron main process. The renderer only sends the user line and the approval. The key is stored with `safeStorage`. `read_file` and `propose_edit` cannot leave the folder. A proposed edit is written only after the user accepts it, and the file is read again at that moment so a changed file is not overwritten with a stale diff.

The same turn now continues after that decision. `run_command` asks before PowerShell starts, then returns the exit code and output to the model. The model can take another step in that turn. Closing the window still drops the conversation.
