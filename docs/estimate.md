# Development estimate

Repository copy of the 2026-12-11 estimate. The `guai-plan` canvas is an earlier interactive view of the same numbers.

Snapshot date: 2026-12-11. The count assumed one person, the existing window, and an OpenAI-compatible model, against phases P1 through P6 in [plan.md](plan.md). The numbers are an engineering estimate. They are not published hours from a similar repository.

On that date the kernel was not connected: four commits, all on 2026-11-27, about 1,700 non-empty TypeScript lines under `src`, a preload that only exposed the shell name, a fixed reply, 18 settings pages held in memory, and sample data on the calendar, the timeline, the change list, and the popular-article rail. Later on 2026-12-14 the work counted in P1 through P6 landed. These person-days are not the remaining backlog. What is left starts at plan mode in [plan.md](plan.md).

The finish line of the snapshot is P4: read, edit, and run in a real directory, and ask before a write. P5 and P6 are what make the next day usable. MCP, subagents, an embedding index, packaging, and other platforms are outside the table. Matching Cherry Studio v2.2.8 is outside the table.

## Person-days by phase

Low, expected, and high all assume the same person, no window redesign, and an existing OpenAI-compatible endpoint.

| Phase | Counted work | Low | Expected | High | Not counted |
| --- | --- | --- | --- | --- | --- |
| P1 Speak | Key in OS storage. Persist the endpoint, the model, and the last directory. Stream `deepseek-chat`. Session jsonl, replayed on restart. | 8 | 10 | 12 | Proxy, custom headers, theme |
| P2 Look | `read`, `glob`, `grep`. Paths stay inside the session directory. Tool cards use the existing turn. | 5 | 6 | 8 | Embedding index |
| P3 Edit | `edit` and `write`. Ask, then write. The change list reads `git diff --numstat`. | 6 | 8 | 10 | Plan mode |
| P4 Run | `powershell.exe -NoProfile`, cwd locked, timeout and truncation. A sensitive phrase asks again. | 6 | 8 | 10 | A sandbox. Asking does not confine an accepted command. |
| P5 Remember | `GUAI.md` and an existing `AGENTS.md`, with a size cap. Skills inject name and description only. | 4 | 5 | 7 | MCP, hooks |
| P6 Continue | Stop. The next line waits until the current tool finishes. Fold the context into one summary. Header usage. Strip keys from logs. | 8 | 10 | 14 | Subagents, a local port |

## Two finish lines

| Finish line | Includes | Low | Expected | High | At 5 person-days a week |
| --- | --- | --- | --- | --- | --- |
| Can edit this repository | P1–P4 | 25 | 32 | 40 | 5 / 6.5 / 8 weeks |
| Still usable the next day | P1–P6 | 37 | 47 | 61 | 7.5 / 9.5 / 12 weeks |

The plan text said about four to six full-time weeks to P4. Four weeks is below this snapshot's low value. The low value of 25 person-days already assumes the streaming client and PowerShell need no rework.

On 2026-12-11, zero of the 18 settings pages were wired to the main process.

## What the snapshot counted as present

| Surface | Code on 2026-12-11 |
| --- | --- |
| Window, home feed, tool-card and diff styling | Present. Data came from `sample.ts`. |
| 18 settings pages | Controls worked. A restart dropped them. The main process did not read them. |
| Workspace and skills | Two placeholder paragraphs. |
| Terminal | Opened onto the fixed "kernel is not connected" line. |
| Turn type | Could hold tools and a patch. Nothing produced them. |

## Similar projects, used to check scope

Stars and creation dates are from the GitHub API, fetched 2026-12-11. Stars measure attention, not effort. These repositories are maintained by organizations. They are not one person's calendar.

| Project | Shape | Created | Stars | License | Relation to this estimate |
| --- | --- | --- | --- | --- | --- |
| Cherry Studio | Desktop workbench | 2024-05-24 | 54,337 | AGPL-3.0 | Closest desktop peer. That version handles proxy, files, commands, skills, and MCP. v2.2.8 was released 2026-12-10. |
| DeepChat | Local Electron desktop | 2025-02-14 | 6,441 | Apache-2.0 | The README names DeepSeek, and describes project folders, permission modes, tool output, MCP, and skills. Latest then was v1.1.5 on 2026-12-04. |
| Chatbox | Desktop chat client | 2023-03-06 | 42,712 | GPL-3.0 | Multi-provider chat. That README had no DeepSeek, MCP, or agent loop. |
| Continue | CLI / VS Code / JetBrains | 2023-05-24 | 36,655 | Apache-2.0 | The tool loop is still those steps. The README said the repository was no longer maintained, read-only for every user, and that 2.0.0 was the last version. |
| Cline | Desktop, CLI, IDE, SDK | 2024-07-06 | 72,176 | Apache-2.0 | The desktop runs a session in any folder. File edits and terminal commands ask by default. Multi-agent, schedules, and chat channels are outside these person-days. |
| Aider | Terminal pair programming | 2023-05-09 | 50,432 | Apache-2.0 | An edit loop, no Electron window. Last push then was 2026-05-22. |
| goose | Desktop and CLI | 2024-08-23 | 57,539 | Apache-2.0 | Window, agent loop, and MCP extensions are split. The repository is `aaif-goose/goose`. |
| OpenCode | CLI, plus a desktop app | 2025-04-30 | 232,394 | MIT | A company-scale product. Tools are read, edit, write, and shell. Permissions are allow, ask, and deny. The star count does not estimate guai. |
| LobeHub | Self-hosted web, not Electron | 2023-05-21 | 86,596 | Community license, not plain Apache | Agents, MCP, and `SKILL.md`. The shape is team chat and self-hosting, not a local task-card feed. |

Notes recorded with that table:

- The Cherry Studio README says it can create an agent with instructions, a workspace, a model, and tool permissions, handle files, run commands, and extend that with skills and MCP. The English README did not mention DeepSeek. On the same `main` branch the README said AGPL-3.0, while `license.html` said an organization of more than 10 people needs a commercial license. The two texts did not match.
- The DeepChat README says "Run long-lived sessions with project folders, permission modes, tool output, and resumable context."
- The Cherry Studio, Chatbox, LobeHub, and DeepChat READMEs do not have a home feed of task cards.
- Continue's agent-mode document says tools go out with the request, run after the user approves, and the result goes back so the model can call a tool again.

## Public dates, not durations

Each row is the gap between two timestamps. No source says that gap is the development time.

| Record | Date | What the source is actually saying |
| --- | --- | --- |
| Cherry Studio repository created | 2024-05-24 | GitHub `created_at`, not the first commit. |
| Cherry Studio v0.8.0 | 2024-10-14 | The changelog renamed a provider and fixed long-text paste. A provider list and a chat window existed. It does not say this was the first release. |
| Cherry Studio MCP merged | 2025-03-05 | PR "feat: add Model Context Protocol (MCP) support" merged. The page did not mention agents. |
| Cherry Studio v1.1.5 | 2025-03-17 | The changelog includes an MCP toggle, and MCP for Gemini and Claude. |
| Chatbox v0.4.4 | 2023-05-14 | "Added support for Microsoft Azure OpenAI API." Another chat provider, not a file-editing agent. |
| Chatbox author note | 2023-11-07 | "I've spent months laboring." v0.4.4 was already six months old. This is not the time to a first usable version. |
| Cline repository created | 2024-07-06 | Public repository creation date. |
| Cline v1.0.4 | 2024-07-28 | "Provide feedback to tool use like terminal commands and file edits." That release had file edits and a terminal. It does not say they were built for the first time in that release. |
| Aider author note | 2023-05-15 | GPT-4 edits source files from the command line and git-commits them. No person-days. |

Cline's repository-to-v1.0.4 gap is 22 days. Chatbox's repository-to-v0.4.4 gap is 69 days. Neither gap shortens guai's 32 person-days. Work may have started before the public repository existed, and the release notes do not say how many people were involved.

## Not found in those pages

None of the pages states a person-day count. The Cherry Studio v1.0.0 tag returned 404, and a release date for agents as a separate feature was not found. Cline v0.0.6 returned 404. One person or many people changes the number of weeks, not the person-days. If the goal becomes a knowledge base, computer use, scheduled tasks, or channels, this table does not apply.

## Sources

- [Cherry Studio](https://github.com/CherryHQ/cherry-studio)
- [Cherry Studio v0.8.0](https://github.com/CherryHQ/cherry-studio/releases/tag/v0.8.0)
- [Cherry Studio MCP pull request](https://github.com/CherryHQ/cherry-studio/pull/2809)
- [Cherry Studio v1.1.5](https://github.com/CherryHQ/cherry-studio/releases/tag/v1.1.5)
- [Chatbox v0.4.4](https://github.com/chatboxai/chatbox/releases/tag/v0.4.4)
- [Chatbox author note](https://github.com/chatboxai/chatbox/issues/803)
- [Cline v1.0.4](https://github.com/cline/cline/releases/tag/v1.0.4)
- [Aider author note](https://news.ycombinator.com/item?id=35947073)
- [Continue agent mode](https://docs.continue.dev/ide-extensions/agent/how-it-works)
- [goose architecture](https://goose-docs.ai/docs/goose-architecture/)
- [OpenCode](https://github.com/anomalyco/opencode)
- [DeepChat](https://github.com/ThinkInAIXYZ/deepchat)
- [LobeHub](https://github.com/lobehub/lobehub)
