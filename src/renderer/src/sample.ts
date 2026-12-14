import type { DebugPhase, PlanAction, SessionMode, TaskStatus } from '../../shared/mode'

export type PatchLine = {
  kind: 'ctx' | 'add' | 'del'
  text: string
}

export type ToolCall = {
  name: string
  detail: string
  body: string
}

export type FilePatch = {
  path: string
  lines: PatchLine[]
  proposalId?: string
  status?: 'pending' | 'applied' | 'rejected'
}

export type CommandCard = {
  proposalId: string
  command: string
  sensitive: boolean
  phrase?: string | null
  status: 'pending' | 'confirm' | 'ran' | 'rejected'
  output?: string
  exitCode?: number
}

export type Turn = {
  id: string
  role: 'user' | 'guai'
  text: string
  tools?: ToolCall[]
  patch?: FilePatch
  patches?: FilePatch[]
  commands?: CommandCard[]
}

export type PostTask = {
  id: string
  title: string
  after: string[]
  status?: TaskStatus
  worktree?: string
  branch?: string
  stat?: string
  detail?: string
}

export type Post = {
  id: string
  title: string
  excerpt: string
  date: string
  createdAt?: number
  mode?: SessionMode
  debugPhase?: DebugPhase | null
  plan?: { planId: string; text: string; action: PlanAction | null } | null
  tasks?: PostTask[]
  turns: Turn[]
}

export const sampleTitle = '把登录超时的提示改清楚'

const loginTurns: Turn[] = [
  {
    id: 'u1',
    role: 'user',
    text: '登录超过 15 分钟没有任何提示，用户不知道要重新登录。把文案改成能看懂的一句，并在超时后回到登录页。'
  },
  {
    id: 'g1',
    role: 'guai',
    text: '超时后现在只把 token 清掉，页面停在原地。我补了一句提示，并跳回登录页。',
    tools: [
      {
        name: 'Read',
        detail: 'src/auth/session.ts',
        body: 'export function onExpired() {\n  clearToken()\n}'
      }
    ],
    patch: {
      path: 'src/auth/session.ts',
      lines: [
        { kind: 'ctx', text: 'export function onExpired() {' },
        { kind: 'del', text: '  clearToken()' },
        { kind: 'add', text: '  clearToken()' },
        { kind: 'add', text: '  toast("登录已过期，请重新登录")' },
        { kind: 'add', text: '  location.assign("/login")' },
        { kind: 'ctx', text: '}' }
      ]
    }
  }
]

// Shape example only. The home screen starts empty and does not render these.
export const posts: Post[] = [
  {
    id: 'p1',
    title: sampleTitle,
    excerpt: '超时后回到登录页，并把提示写成一句人话。现在只清 token，页面停在原地。',
    date: '刚刚',
    turns: loginTurns
  },
  {
    id: 'p2',
    title: '对账脚本看了一眼',
    excerpt: '日对账和月对账还是两条任务。先把差异写进同一张表，再决定要不要合并入口。',
    date: '昨天',
    turns: [
      {
        id: 'p2u',
        role: 'user',
        text: '日对账和月对账的差异，先列出来，先别改代码。'
      },
      {
        id: 'p2g',
        role: 'guai',
        text: '两边都读同一批订单，月对账多了跨月的退款。入口先保持两个。'
      }
    ]
  },
  {
    id: 'p3',
    title: '工作区还没打开',
    excerpt: '当前目录是 D:\\Work\\guai。内核接上之后，从这里打开要交给它的文件夹。',
    date: '11 月 26 日',
    turns: [
      {
        id: 'p3g',
        role: 'guai',
        text: '工作区还是空的。选一个文件夹之后，读文件和改文件都会落在那里。'
      }
    ]
  },
  {
    id: 'p4',
    title: '技能列表是空的',
    excerpt: '仓库里的 SKILL.md 之后会列在这里。现在没有任何一条技能。',
    date: '11 月 25 日',
    turns: [
      {
        id: 'p4g',
        role: 'guai',
        text: '还没有技能。放进仓库的 SKILL.md 会在这里出现。'
      }
    ]
  }
]
