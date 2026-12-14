# First step

Repo copy of the first-step section in the `guai-plan` canvas. The canvas is the interactive view. This page is the copy that stays with the repository.

Dated 2026-12-14. The step is: pick a local folder, have the model change one file in it, and write that file only after the user approves the diff on the existing card. A chat with no folder is not the coding entry of the three products below.

The [current build](README.md) is this step, plus a command that also waits for approval and a turn that continues after the decision. The terminal, MCP, skills, and subagents are still out.

## What the three products do first

| Product | First action | Written down after that first edit |
| --- | --- | --- |
| DeepSeek Harness | Read the safety note, then `npx @deepseek-ai/dsh web`. After it opens, Settings, Models, save the key on the DeepSeek API card. `edit` is a literal replacement: `oldString` must match exactly. | Search, skills, planning, subagents, and workflows belong to standard mode. MCP connectors arrive in v0.3.0-rc.1. |
| Claude Code desktop | Sign in, open Code, choose Local, Open folder, then the task. Manual mode is `default` in the permission table: ask before a file change or a command, and the user accepts or rejects the diff. | The "Now what" section is where skills, plugins, parallel sessions, cloud, schedules, and computer use are written. |
| ChatGPT desktop | Coding goes through Codex. Choose Codex in the menu and start from New chat. Work and Codex can both open a local folder. The terminal, tests, and commands are on Codex. Chat answers questions. | Work is for research and drafts. Codex auto-review, MCP, voice, and cloud tasks are not the first action after open. |

DeepSeek Harness was created on 2026-08-13, MIT licensed, with 294,375 stars on 2026-12-13. The official page calls it a developer preview and says incompatible changes will happen. Minimal mode is one of the listed modes. The page does not say it is the startup default.

Checked on 2026-12-14 and left open: the default mode after `dsh web` starts, the default DeepSeek API hostname, and the sandbox-mode page. The two Claude desktop pages that were open do not say whether the Code tab has its own "Trust this folder" dialog. Before the first message, the docs still say to look at the permission mode under the input.

## What that comparison ruled out

| Ruled out | Why |
| --- | --- |
| Streaming chat with no folder | Claude's first lesson is one edit inside a folder. ChatGPT keeps that kind of question-and-answer on Chat, separate from Codex. |
| Embedding all of DeepSeek Harness | It makes the model, the loop, storage, and the UI replaceable plugins, and it says the preview will break compatibility. This step only needs the literal replacement. The docs that were open did not give a desktop install procedure. |

The earlier plan put "can speak" before "can edit". Against these three write-ups, the first thing worth demonstrating is one approved real edit. Streaming exists so the explanation of that edit can appear while it is generated.

## Sources

- [DeepSeek Harness, Chinese](https://deepseek.com/harness/zh/)
- [DeepSeek Harness repository](https://github.com/deepseek-ai/deepseek-harness)
- [Model settings](https://deepseek-harness.github.io/deepseek-harness/en/guide/providers)
- [File editing](https://deepseek-harness.github.io/deepseek-harness/en/reference/subsystems/filesystem)
- [Claude Code desktop quickstart](https://code.claude.com/docs/en/desktop-quickstart)
- [Claude Code permissions](https://code.claude.com/docs/en/permissions)
- [ChatGPT desktop](https://learn.chatgpt.com/docs/app)
- [ChatGPT Work and Codex](https://help.openai.com/en/articles/20001275-chatgpt-work-and-codex)
