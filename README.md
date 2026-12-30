[English](README.en-US.md)

# dsh-workspace-organize

![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)

把 DSH 侧栏的工作区归入自定义分组，按 分组 → 工作区 → 会话 三级浏览。分组是插件维护的虚拟层，不改写官方数据。

## 特性

- **分组浏览。** 在官方侧栏上再加一层分组。行高、字号、图标与折叠行为和官方侧栏一致，主题与菜单跟随外壳。
- **拖动整理。** 把工作区行拖到分组标题，移入该组末尾。拖到已分组工作区行的上半或下半，插到它前面或后面。拖动已分组的工作区时，列表底部会出现「移出分组」条，拖上去即可移出该组。键盘和触屏用行菜单完成同样的操作。
- **会话显示规则。** 侧栏只保留一个「新会话」占位，对应主视图当前的空白会话。子代理和 side 来源的会话不单独占行，子代理只在父会话的状态里计入运行数；没有工作区归属的会话收进「未分组的会话」，仍然可以打开。未读的失败回合使用外壳的错误状态点，而不是普通的已完成绿点。
- **会话菜单。** 会话行打开外壳共用的右键菜单：置顶、重命名、分支、复制会话 ID、归档与恢复都在其中，其他插件贡献的菜单项也会出现。相关对话框和提示由外壳弹出。置顶会话排在所属工作区（或未分组）最前，新会话占位仍排第一。
- **归档与批量操作。** 可以归档和恢复单个会话，也可以归档一个工作区或组内的全部会话，或者删除组内全部工作区。批量归档覆盖工作区成员中所有未归档、非空白的会话，包括隐藏的 side 和子代理会话；空白的新会话占位不归档。批量归档的首次确认覆盖弹窗时已显示为运行中的状态（回合以及已计入运行数的子代理）；Host 报告的额外活动（例如新出现的后台任务或定时提醒）会先列出明细，用户再次确认后才会停止这些额外活动。批量归档失败时对话框保持打开，只重试失败项；单会话归档遇到普通错误只记录警告，不弹出重试对话框。确认框里的数量只统计实际会处理的会话或工作区。
- **工作区编辑。** 工作区菜单打开官方的「编辑工作区…」对话框，可在其中改名称、增删目录、调整主目录并查看不可用目录。
- **搜索与折叠。** 可按标题搜索会话，也可展开或折叠全部。展开状态与归档筛选保存在 localStorage，刷新后保持。
- **独立存放。** 分组是插件自己的文档，与官方工作区注册表分开。除非主动操作，插件不改动工作区或会话。
- **不叠加菜单。** 被其他插件接管的行不会再弹出本插件的菜单。本插件的菜单和外壳共用的会话菜单互斥：打开其中一个会先关闭另一个，避免两个浮层同时停留。

## 安装

需要 DSH `0.4.0-rc.2` 或 `0.4.1-alpha.1`；更低版本不再支持，`0.5.0` 起未验证。构建与测试需要 Node.js `>= 22.19.0`。

从 npm 安装：

```sh
dsh plugin --profile <profile> add dsh-workspace-organize
```

从 GitHub 直接安装：

```sh
dsh plugin --profile <profile> add github:GT-610/dsh-workspace-organize
```

也可以克隆仓库后安装本地目录：

```sh
git clone https://github.com/GT-610/dsh-workspace-organize
dsh plugin --profile <profile> add /path/to/dsh-workspace-organize
```

装好后重启 DSH。`dist/` 随仓库提交，从 git 安装无需放行构建脚本。本地包也可以在「设置 → 插件」中安装。

## 使用

| 想要的效果 | 操作 |
| --- | --- |
| 新建分组 | 标题栏的视图选项按钮 → 新建分组 |
| 重命名 / 解散分组 | 分组行右键或 ⋯ |
| 归档组内全部会话 | 分组行 ⋯ → 归档组内全部会话… |
| 归档工作区全部会话 | 工作区行 ⋯ → 归档工作区全部会话… |
| 删除组内全部工作区 | 分组行 ⋯ → 删除组内全部工作区… |
| 拖动工作区换组或排序 | 拖到分组标题（移到该组末尾），或拖到已分组工作区行的上/下半区（插入其前/后） |
| 把工作区移入分组 | 工作区行 ⋯ → 移入分组 → 选分组 |
| 把工作区移出分组 | 拖到底部「移出分组」条，或工作区行 ⋯ → 移出分组（仅在该工作区属于分组时出现） |
| 在此工作区新建会话 | 工作区行 ⋯ 或行尾的新建会话按钮 |
| 编辑工作区 | 工作区行 ⋯ → 编辑工作区…（名称、目录和主目录） |
| 置顶 / 取消置顶会话 | 会话行尾的图钉按钮，或会话行的 ⋯ / 右键菜单 |
| 重命名 / 分支 / 复制会话 ID | 会话行的 ⋯ / 右键菜单 |
| 归档 / 恢复单个会话 | 会话行尾的归档按钮，或会话行的 ⋯ / 右键菜单 |
| 查看已归档会话 | 标题栏的视图选项按钮 → 全部会话(含已归档) / 只看已归档会话 |
| 展开 / 折叠全部 | 标题栏的视图选项按钮 → 展开全部 / 折叠全部 |
| 按标题搜索会话 | 标题栏放大镜 |

## 数据与隐私

- 分组文档存两份：Host 上的 `$DSH_HOME/storages/workspace-organize-groups.json` 和浏览器 localStorage 镜像。每次保存先写镜像，加载时以 Host 为准。被 Host 拒掉的编辑需要点重试，否则刷新后会丢失。
- 归档与置顶状态归官方所有。插件只调用官方的归档、恢复、置顶、取消置顶操作，会话菜单里的操作由外壳执行。
- 写入使用临时文件加 `rename`，串行提交。写接口校验 `Sec-Fetch-Site` / `Origin`，两个请求头都没有的请求按非浏览器调用放行。读接口不做鉴权，所以 Host 应绑在回环地址上。
- 上限为 200 个分组、每组 500 个工作区、全文档 2000 条成员。非法文档整份拒绝，未知字段丢弃，重复成员去重。请求体超过 2 MiB 返回 `413`，JSON 解析或文档校验失败返回 `400`。

## 兼容性

- **支持范围。** `engines.dsh` 为 `>=0.4.0-rc.2 <0.5.0-0`：当前线从最后一个 RC 起（现在是 `0.4.0-rc.2`，含其后的 0.4 版本），下一线支持到最新构建（现在是 `0.4.1-alpha.1`）。
- **滚动规则。** 下一线每次发布新构建，compat CI 就切到它。等下一线也走到最后一个 RC、再下一条线发布 alpha 时，下限上调一线，并删掉旧线的兼容垫片。`next` 通道的用户有一整条线的过渡时间，`alpha` 通道的用户升级也不会撞上未验证的破坏性改动。
- 同一份 `dist/` 覆盖 `0.4.0-rc.2` 和 `0.4.1-alpha.1`。0.4 让工作区拥有环境（可挂多个目录），工作区菜单打开官方的「编辑工作区…」对话框；0.4.1-alpha.1 升级到 Cordis `4.3.1-alpha.1`，0.4.0 使用 Cordis 4.3.0。CI 对两条线分别验证，并装上各自外壳使用的 Cordis 与 React 版本。
- 0.4.1-alpha.1 的 `workspace-installation-directory` 保护会拦下安装目录内的目录：插件先说明风险，确认后才带 `acceptInstallationDirectory` 重试。
- 文案跟随 DSH 语言设置，切换无需刷新。
- 仅提供 web 半边，桌面外壳与浏览器行为一致。
- 与右键菜单插件共存。遮蔽槽位不会渲染官方会话行的子槽位，所以其他插件贡献的**行尾按钮**与**行装饰**不会出现在分组树上；**菜单**不会丢，会话行打开的是外壳共用的右键菜单，官方与第三方的菜单项都在里面。0.4 的 `sidebar.workspaces.header.action` 也属于缺席的子槽位，不会出现在分组视图里。
- 插件接管整个 `sidebar.workspaces`，所以官方浏览器的「分组方式」（按工作区、按工作区树、单列表）、最近更新/手动排序和会话拖拽排序不会自动继承。这些在 0.2.2 已经存在，不是 0.3/0.4 的新增功能；本插件目前仍只提供自己的分组树。
- 行尾的归档与置顶按钮由插件自己重建，按官方同样的 Peer 权限判定后才出现；官方那对按钮本身属于缺席的子槽位。
- 工作区菜单的编辑、新建会话、归档全部和删除按官方相同的 workspace/session access 判定后才出现；分组菜单的归档全部和删除也按组内每个成员的对应权限决定是否显示。批量删除失败的工作区会留在原分组并显示错误。

## 工作原理

```text
sidebar.workspaces 槽位
  ├─ 官方 WorkspaceBrowser   priority 0（保留注册）
  └─ 本插件 GroupedBrowser   priority -100（接管渲染）
       ├─ 读官方快照、调用官方操作
       └─ 分组文档 ←→ /api/workspace-organize
            └─ $DSH_HOME/storages/workspace-organize-groups.json
```

官方条目留在同一槽位，子槽位因此保留。插件以更低的 priority 接管渲染，业务操作通过 `ctx.get` 惰性解析官方服务。

## 开发

```sh
pnpm install
pnpm build        # 改了源码后重建 dist/
```

把仓库链接进 profile 的 `node_modules`：

```sh
# macOS / Linux
ln -s "$PWD" ~/.dsh/profiles/<profile>/node_modules/dsh-workspace-organize
```

```powershell
# Windows
New-Item -ItemType SymbolicLink -Path "$env:USERPROFILE\.dsh\profiles\<profile>\node_modules\dsh-workspace-organize" -Target (Get-Location)
```

之后运行 `pnpm dev`（`tsdown --watch`）。客户端改动刷新页面即可，Host 半边（`src/index.ts`、`src/host/`）的改动需要重启 DSH。

```text
src/index.ts              Host 入口：只注册路由
src/host/                 写栅栏、请求体读取、文档存储
src/shared/contract.ts    两侧共用的类型与校验器
src/client/               槽位注册、树与菜单、行操作、派生、传输、i18n、样式
tests/                    单元、路由与 jsdom 组件测试
```

```sh
pnpm typecheck    # 对官方发布的类型检查
pnpm lint         # oxlint
pnpm test         # vitest
pnpm build        # tsdown → dist/
pnpm check:bundle # 客户端产物只能请求外壳的基线模块
pnpm check:locale # 插件卡片的标题与描述
pnpm check        # 以上全部
pnpm switch:dsh 0.4.1-alpha.1  # 切换开发依赖到另一条 DSH 线（含该线的 Cordis 与 React）
```

- `dist/` 提交在仓库里，DSH 安装后直接加载。CI 会重建并比对，确保与源码一致。
- 类型来自官方包。槽位契约一变，`pnpm typecheck` 先报错。
- 客户端产物是闭包工厂。CSS 全局注入，类名带 `dwo-` 前缀；文案走 Client locale 服务。
- 组件测试用 `tests/stubs/primitives.tsx` 代替官方 primitives，因为其 ESM 入口没有声明运行时依赖。
- `locale/en.json` 和 `locale/zh.json` 只放插件卡片的标题与描述，界面文案都在 `src/client/i18n.ts`。
- `assets/icon-180.png` 是商店列表用的 180px 栅格图，不随 npm 包发布（包图标是 `icon.svg`）。
- 遮蔽后官方浏览器不再挂载。入口崩溃时槽位会静默退场，所以 `CrashReporter` 在退场前打印错误。槽位以 selector hook 传数据（如 `useSessions(s => s)`），不是 store。
- 发布流程：改版本号并提交，推送 `v<version>` 标签。`publish.yml` 校验标签与 `package.json` 一致后发布。

## 许可

[MIT](LICENSE)
