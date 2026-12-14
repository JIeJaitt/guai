# 询问、计划、调试、多任务

状态：设计，未实现。日期：2026-12-14。

英文：[ask-plan-debug-multitask.md](ask-plan-debug-multitask.md)。两份内容相同。

本文规定一次改动。四种模式共用会话模式、工具策略和现有的批准循环。多任务额外使用 Git worktree，并允许同时跑多轮。

预计修改的文件：

- `src/shared/mode.ts` 和 `src/shared/mode.test.ts`
- `src/shared/session.ts`
- `src/shared/kernel.ts`
- `src/main/chat.ts`
- `src/main/prompt.ts`
- `src/main/worktree.ts` 和 `src/main/worktree.test.ts`
- `src/main/ipc.ts`
- `src/preload/index.ts`
- `src/renderer/src/components/Article.tsx`
- `src/renderer/src/App.tsx`

窗口里已有的菜单文案是产品字符串：询问、计划、调试、多任务。

## 背景

当前构建可以读文件、搜索、提出修改、写整个文件、跑 PowerShell，以及启动本机的 Claude、Codex 或 Cursor。写入和命令都等批准。会话是追加的 jsonl。重启会重放。见 [../README.md](../README.md)。

输入框的「+」菜单并不切换模式。询问、计划和调试只是在草稿前面加一句中文说明。多任务是一行不能点的提示，写着还不能用。`src/main/chat.ts` 里的 `postChat` 始终发送完整的 `tools` 数组。提示词前缀不会拿掉 `propose_edit`、`write_file`、`run_command` 或 `call_agent`。

这四种行为是下一项功能。它们是一次改动，因为计划的分开构建就是多任务，而询问的工具名单是计划的只读一半，也是调试第一阶段的只读一半。

## 目标

- 一条会话只有一种模式：现有、询问、计划、调试或多任务。默认是现有，也就是今天的循环。
- 询问、计划，以及调试的查原因阶段，不能写文件、跑命令或调用本机代理。这些工具不发给模型；即便调用到了，也要拒绝。
- 计划在卡片上显示可编辑的方案。「在这里做」留在当前文件夹，沿用今天的批准。「分开做」把互相独立的条目交给多任务。
- 调试依次经过假设、插入日志、用户复现、小范围修改、删掉日志。
- 多任务最多同时跑三个子任务，每个在自己的 Git worktree 里。用户把某个子任务的 diff 拿回来之前，打开的文件夹不变。
- 模式写在会话日志的事件里，重启还在。

## 这次不做什么

- 不给询问做只读 shell。`run_command` 是 PowerShell，不是沙箱。Cursor 的 Ask 模式可以用只读终端。这一版不做。
- 不做 worktree 的安装脚本、依赖安装、云端虚拟机，也不自动开 pull request。
- 多任务不能再套多任务。子任务不能调用 `call_agent`。
- 调试不和多任务叠在一起。复现发生在用户已经打开的文件夹里。
- 不做 MCP、hooks、嵌入索引、代理，也不实现「子代理」设置页。
- 不改变新会话的默认模式。新会话仍是现有模式。

## 当前代码

`src/main/chat.ts` 用一个进程级的 `running` 标志。同一条会话的第二次发送会排队。其他会话的发送会得到「上一次还没结束。」`stopRun` 中止当前的控制器。一轮同时只接受一个待批准动作。模型步数上限是八。

`src/main/prompt.ts` 告诉模型可以使用全部工具。提示词由工作区、`GUAI.md`、`AGENTS.md` 和技能索引重新拼成。

`src/shared/session.ts` 把 jsonl 事件投影成帖子、回合、补丁和命令。没有模式事件。

`src/main/git.ts` 为右侧栏跑 `git diff --numstat`。它不创建 worktree。

`src/renderer/src/components/Article.tsx` 里有 `composerModes`。`useMode` 只是把前缀接到草稿上。

文件工具已经解析真实路径，并拒绝工作区根以外的路径。子任务把 worktree 路径当作工作区根时，现有检查就会把它关在里面。shell 没有这层限制。

## 同类调研

菜单对应 Cursor 的 Plan、Debug、Multitask 和 Ask。截图里这四个名称下面的那句说明，没有在下面这些页面上逐字找到。

### 询问

Ask 回答关于代码库的问题，不编辑文件。来源：[Ask 模式](https://cursor.com/cn/help/ai-features/ask-mode)。

Cursor 2.2 给 Ask 加了只读终端，例如查看 git 提交。来源：[changelog 2.2](https://cursor.com/changelog/2-2)。本仓库不照搬，原因见「这次不做什么」。

帮助页写着 Agent、Ask、Plan、Debug 各自有上下文，切换模式会新开一条上下文。来源：[Agent 模式](https://cursor.com/cn/help/ai-features/agent)。本仓库保持同一条会话，只改工具策略。该页还写着项目规则对这几种模式都生效。这里的规则已经通过 `readRules` 进入每一次提示词。

### 计划

Plan 模式先调研代码库、提出澄清问题，并写出一份可以在构建前修改的计划。然后用户构建这份计划。来源：[Plan 模式](https://cursor.com/cn/docs/agent/plan-mode)。

在 Cursor 的终端界面里，计划批准之前只能改 Markdown，自动批准不能跳过这次审阅。来源：[Plan mode](https://cursor.com/docs/agent/plan-mode)。

Cursor 默认把计划存在用户主目录，也可以移进工作区。本仓库把接受后的文字存成一条会话事件，不另写计划文件。

帮助页的模式表写着：用户批准计划之后，Plan 可以编辑文件。来源：[Agent 模式](https://cursor.com/cn/help/ai-features/agent)。

### 调试

Debug 模式是另一条循环。代理读代码并列出多个假设，插入能够检验这些假设的日志，并请用户复现。然后它根据运行时数据做小范围修改。用户再复现一次。用户标成已修好时，代理删掉日志。用户认为没修好时，代理再加日志，用户再复现。来源：[Introducing Debug Mode](https://cursor.com/blog/debug-mode)，[changelog 2.2](https://cursor.com/changelog/2-2)。

发布文没有点名一个 debug server，也没有公布工具允许名单。本仓库里，日志就是用户的下一条消息，不是一个新的监听服务。

### 多任务和 worktree

`/multitask` 用异步子代理处理请求，而不是把请求排队。它也会把较大的任务拆成小块，同时做这些小块。来源：[changelog 3.2](https://cursor.com/changelog/04-24-26)。

「Build in Parallel」找出计划里互相独立的部分，用异步子代理同时跑。有依赖的步骤保持顺序。来源：[changelog 3.3](https://cursor.com/changelog/05-07-26)。

同一篇 3.2 把 worktree 写成不同分支上的隔离任务。worktree 文档写着每个任务有自己的检出和自己的分支，主检出保持不动。跑完后，用户可以继续留在那里、从那里提交，或把结果带回来。`/apply-worktree` 把结果带回主检出。`/delete-worktree` 删掉隔离检出。`/best-of-n` 给每个候选自己的 worktree，并且不会自行合并。来源：[changelog 3.2](https://cursor.com/changelog/04-24-26)，[worktrees](https://cursor.com/docs/configuration/worktrees)。

这些页面没有写并行上限，没有写 worktree 里的每一次编辑是否还要批准，也没有写 `/multitask` 本身会创建 worktree。本仓库选择 worktree 作为多任务的隔离，因为这是 Cursor 文档里让并行修改离开主检出的办法。

## 决定

| 事项 | 选择 |
| --- | --- |
| 默认模式 | 现有。用户另选模式之前，会话保持今天的行为。 |
| 模式放在哪 | 该会话 jsonl 里的一条 `mode` 事件。界面上的选择是最后一条事件的视图。 |
| 切换 | 打开的会话不变。已经在跑的一轮保持开始时的模式。新模式从下一轮起生效。 |
| 执行点 | 在 `postChat` 之前过滤 `tools`。在 `applyToolCalls` 里用工具结果拒绝不允许的调用。去掉草稿前缀。 |
| 询问和计划的工具 | `read_file`、`glob`、`grep`、`read_skill`。 |
| 计划正文 | 卡片显示助手写出的计划，用户可以改。接受的文字是一条 `plan` 事件。不写到用户主目录。 |
| 在这里做 | 在打开的文件夹上新开一轮现有模式。现有的每次编辑、每次命令批准仍然有效。 |
| 分开做 | 把接受的计划拆成任务。互相独立的任务走多任务。带 `after` 的任务等待。 |
| 调试记录 | 下一条用户消息就是复现。没有日志服务。 |
| 多任务隔离 | 在新分支上 `git worktree add`。子任务的工作区就是那个目录。 |
| 子任务里的编辑 | 直接写进 worktree，不按每一块补丁询问。那不是用户打开的文件夹。 |
| 子任务里的命令 | 仍然先问。命中敏感词仍然再问一次。不允许 `call_agent`。 |
| 拿回来 | 把 worktree 的 diff 应用到打开的文件夹。用户通过现有的提案路径批准。 |
| 丢掉 | 对该子任务执行 `git worktree remove`。 |
| 上限 | 进程内同时最多三轮。同一条会话仍然排队。 |
| 未提交的修改 | 子任务从 `HEAD` 开始。打开文件夹里未提交的文件不会被复制。卡片上写明这一点。 |
| 不是 Git 仓库 | 多任务和「分开做」停住并说明原因。不复制文件夹。 |
| 步数上限 | 单会话的一轮，以及每个子任务，都是八步模型调用。 |

## 架构

```text
输入框模式
    -> sessions/*.jsonl 里的 mode 事件
    -> runTurn 在开始时读取模式
         -> buildSystemPrompt(mode, phase)
         -> postChat(该模式的 tools)
         -> applyToolCalls 拒绝策略之外的调用
询问 / 计划 / 调试
    -> 一轮、一个工作区、一次批准
计划的「分开做」/ 多任务
    -> 在打开的文件夹上只读拆分
    -> 最多 3 个子任务
         -> git worktree add
         -> 子会话 jsonl，workspace = worktree
         -> 在该根目录里使用现有模式的工具
    -> 用户拿回来或丢掉
         -> 在打开的文件夹上提案，或删除 worktree
```

路径限制不需要第二套实现。`readWorkspaceFile` 和写入辅助函数已经接收工作区根。子任务把 worktree 路径当作这个根。

`running` 改成活动帖子 id 的集合，上限三个。今天的 `stopRun` 只中止一个控制器。多任务的停止要中止父会话，以及从该父会话启动的每一个子任务。

子会话是自己的 jsonl。它的 `meta` 事件记录 `parentId`。打开文件夹的首页列表不显示子帖子，因为历史按工作区路径过滤。父卡片列出子任务。

## 会话事件

加进 `SessionEvent`，并在 `projectSession` 里投影：

| 事件 | 字段 | 含义 |
| --- | --- | --- |
| `mode` | `mode`、`at` | 这条会话的最新模式。 |
| `plan` | `planId`、`text` | 可编辑的计划正文。 |
| `plan-resolved` | `planId`、`action` | `build-here`、`build-apart` 或 `revise`。 |
| `debug` | `phase` | `investigate`、`instrument`、`wait`、`fix` 或 `cleanup`。 |
| `tasks` | `tasks` | `{ id, title, after: string[] }`。 |
| `task` | `taskId`、`worktree`、`branch`、`status` | 子任务生命周期。`status` 为 `running`、`done`、`failed`、`applied` 或 `discarded`。 |

`revise` 让会话留在计划。`build-here` 追加一条含已接受计划的用户消息，并把下一轮设为现有模式。`build-apart` 追加同一条消息并启动拆分。

调试阶段：

| 阶段 | 写入和命令 | 如何前进 |
| --- | --- | --- |
| `investigate` | 拒绝 | 助手消息写出假设。下一步模型调用可以进入 `instrument`。 |
| `instrument` | 允许 `propose_edit` 和 `write_file`，一次仍只批准一个 | 一次修改被批准后，阶段变为 `wait`。 |
| `wait` | 拒绝 | 下一条用户消息把阶段设为 `fix`，这条消息就是复现记录。 |
| `fix` | 允许修改，仍要批准 | 用户选择修好了或仍有问题。 |
| `cleanup` | 允许修改，仍要批准，提示词要求删掉日志 | 删除被批准后，只有用户说没修好才回到 `investigate`。修好了就结束调试循环，模式保持调试，直到用户切换。 |

用户说问题还在时，阶段回到 `instrument`。

## 行为

### 现有

不变。使用当前全部工具。写入和命令先问。敏感命令再问一次。`call_agent` 问一次。

### 询问

系统提示词要求根据工作区回答，并且不要声称文件已改或命令已跑。不允许的工具不发送。一次被拒绝的调用返回一条点明模式的工具结果。模型不再调用工具、到达八步，或用户停止时，这一轮结束。

### 计划

工具与询问相同。提示词要求写出计划：要改哪些文件、顺序，以及哪些不动。澄清问题写在助手正文里。这一版没有单独的提问工具。

卡片用一个文本框显示计划，初值是那次回复。用户可以在选择之前修改。

「在这里做」不在只读的那一次请求里继续。它新开一轮，让 `postChat` 收到现有模式的工具名单。这一轮在每次写入和命令前仍然询问。

`git rev-parse --is-inside-work-tree` 失败时，「分开做」拒绝并给出看得见的原因。否则拆分器做一轮只读，发出 `tasks`。`after` 为空的任务可以开始。任务要等到 `after` 里每个 id 的状态都是 `done`。失败的任务不会启动依赖它的任务。

### 调试

`investigate` 的提示词要求不止一条假设，并禁止修复。`instrument` 的提示词只允许日志行。`fix` 的提示词要求按复现消息里的原因去改。`cleanup` 的提示词要求删掉这些日志并留下修复。

用户不输入阶段名。阶段为 `fix` 时，按钮是「仍有问题」和「修好了」。在 `wait` 期间发出的普通消息就是复现。

### 多任务

第一轮在打开的文件夹上只读，与询问相同，另加一个 `propose_tasks` 工具。这个工具只记录任务，不写文件。这一轮结束后，运行器为没有未满足 `after` 的任务创建 worktree。

创建 worktree：

```text
git worktree add -b guai/<id> <userData>/worktrees/<repo>/<id> HEAD
```

`<repo>` 是打开文件夹真实路径的稳定哈希。分支名对该子任务唯一。命令用参数数组，和 `src/main/git.ts` 调用 git 的方式相同。分支名或路径已经存在时，该子任务标为 `failed`，其他子任务仍可开始。

子任务的提示词包含任务标题和父计划正文。它的工作区是 worktree。它的模式是现有。文件工具直接写在那里。`run_command` 和敏感命令检查不变。没有 `call_agent` 和 `propose_tasks`。

父卡片显示每个子任务的状态，以及该 worktree 的简短 diff 统计。「拿回来」用 worktree 里的 `git diff <base>` 对打开的文件夹生成提案。批准后走现有的写入路径。已经对不上的重叠修改会被拒绝，打开文件夹里的文件保持原样。「丢掉」移除 worktree，并在该分支没有在别处检出时删掉分支。

在父会话上停止，会中止该父会话启动的每一个正在跑的子任务。

卡片写明：子任务从 `HEAD` 开始，不包含打开文件夹里未提交的修改。

## 界面

「+」菜单设置会话模式，不再插入前缀。选中的模式留在输入框上可见。多任务可以选。

该帖子处于 `running` 时切换模式，会更新已存储的模式，并说明当前这一轮仍用旧模式结束。

计划、调试和多任务的动作是卡片上的按钮，放在现有的写入和运行按钮旁边。属于批准的动作走现有的决定通道。只改变模式或阶段的动作走一个新的 IPC 方法。

## 开发指南

按这个顺序做。下一步开始之前，这一步的测试要通过。最后一步通过之前，这项功能不算完成。

1. 增加 `src/shared/mode.ts`，放入模式名、调试阶段和 `toolsFor(mode, phase)`。导出拒绝调用时的消息。不启动 Electron，测每一种模式和阶段。
2. 在 `src/shared/session.ts` 增加事件。扩展 `session.test.ts`，使重放能恢复模式、计划正文和调试阶段。
3. 让 `buildSystemPrompt` 接收模式和阶段。现有模式保留现在的句子。
4. 在 `runTurn` 开始时读取一次模式。把过滤后的工具名单传给 `postChat`。在 `applyToolCalls` 里，对 `toolsFor` 不允许的名字，在任何文件或进程工作之前拒绝。
5. 用模式控件替换输入框前缀。`send` 带上模式。模式变化时主进程追加一条 `mode` 事件。重启后显示同一模式。
6. 画出计划文本框和三个计划动作。`build-here` 必须是新的一轮。测试可以不调用模型，只驱动事件列表，并证明随后一轮的工具名单含有 `propose_edit`。
7. 在 `chat.ts` 实现调试阶段转换。测试用写好的工具名从 `investigate` 走到 `cleanup`，并断言 `wait` 期间 `propose_edit` 被拒绝。
8. 增加 `src/main/worktree.ts`。测试使用临时 Git 仓库。覆盖添加、第二次添加、删除，以及目录不是仓库时的拒绝。断言写进 worktree 的文件不在主检出里。
9. 把布尔值 `running` 换成上限为三的集合。第四个开始失败，并使用现有的忙碌消息。同一帖子的发送仍然排队。对父会话的 `stopRun` 中止它的子任务。
10. 实现 `propose_tasks`、调度、子会话、拿回来的提案，以及丢掉。父卡片的行来自 `task` 事件。
11. 去掉不能用的多任务行和前缀字符串。

不要在第 4 步之前开始第 8 步。worktree 运行器必须使用和普通现有模式相同的工具过滤。

## 测试和退出检查

单元测试按 [../README.md](../README.md) 的方式打包。把 `src/shared/mode.test.ts` 和 `src/main/worktree.test.ts` 加进那条 esbuild 和 `node --test` 命令。

退出检查不发起网络调用：

- 询问的工具名单没有写入、命令或 `call_agent`。强行调用 `propose_edit` 不会改变夹具文件。
- 用户改过的计划文字，就是随后那条 `plan` 事件里的文字。
- `build-here` 之后的一轮是现有模式。
- 处于 `wait` 的调试会话拒绝 `propose_edit`。
- 同一仓库的两个 worktree 可以各自包含不同的文件修改，在拿回来被批准之前，主检出与 `HEAD` 一致。
- 第四个并发回合被拒绝。
- 对非仓库启动多任务会给出说明，并且不复制目录。

## 风险

worktree 里的修改跳过按块询问。用户在 worktree 里批准的命令仍然可以影响这台机器的其余部分。卡片应保留现有的那句：批准不是沙箱。

分支已经检出、路径已经存在，或主 worktree 正在 rebase 时，`git worktree add` 会失败。该子任务单独失败。父会话不删除其他子任务。

把 diff 应用到已经变化的文件夹上时，某一块可能被拒绝。worktree 会留着，直到用户丢掉它，或改用更小的一块再应用。

三个活着的 worktree 再加上 `node_modules` 会占很多磁盘。这一版不在 worktree 里安装依赖。

## 未决

Cursor 没有公布并行上限。三是本仓库的上限。

Cursor 没有说 `/multitask` 总是使用 worktree。本仓库在子任务可能写入时使用 worktree。

Cursor 的 Ask 模式有只读终端。这一版让询问、计划，以及调试的 `investigate` 和 `wait` 都不包含 `run_command`。

抓到的 Agent 帮助页和 worktree 页面，正文里也曾出现另一个产品名。上面引用的行为以这些 URL 上的行为为准。截图里的中文副标题没有在这些页面上找到。
