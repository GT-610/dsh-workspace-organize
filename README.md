[English](README.en-US.md)

# dsh-workspace-organize

![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)

一个 DSH 插件，把侧栏工作区归入自定义分组，按 分组 → 工作区 → 会话 三级浏览。分组是插件维护的虚拟层，归类本身不改写官方数据。

## 特性

- **三级浏览。** 分组 → 工作区 → 会话。行高、字号与图标都和官方侧栏一致，折叠行为也一样；主题与菜单外观跟随外壳。
- **拖动整理。** 工作区行可以直接拖到别的分组：放到分组标题上移入该组末尾，放到已分组工作区行的上/下半区则插入该行前/后；拖动组内工作区时，列表底部出现「移出分组」投放条。拖动只改分组文档，不改官方数据；触屏和键盘仍可用行菜单整理。
- **分组独立存放。** 分组成独立文档，与官方工作区注册表分离；除非主动操作，插件不改动工作区或会话。
- **行规则与官方一致。** 插件只显示主视图当前持有的那一个空白会话，标签为「新会话」；子代理会话不单独占行，只在父会话的状态里计入运行数；没有工作区归属的会话收进「未分组的会话」，仍然可以打开。
- **会话操作就是 DSH 自己的那一套。** 会话行打开的是外壳共用的右键菜单：置顶/取消置顶、重命名、分支、复制会话 ID、归档/恢复，以及任何其他插件贡献的会话菜单行，都和官方侧栏一致，对话框与提示也由外壳自己弹。置顶行排在所在工作区（或未分组）最前，新会话占位仍排第一，行尾带图钉标记。
- **归档与恢复。** 默认视图下归档后该行移出列表，行尾按钮变为「从归档恢复」；视图菜单可切换隐藏、全部、只看已归档三档，选择会被记住，归档行在这两档下仍然看得见。
- **运行中保护。** 会话还有进行中的回合、子代理、后台任务或定时提醒时，先列出并确认，再停止归档。组级确认只处理当时计数到的会话或工作区。
- **组级批量。** 可一次归档组内全部会话或删除组内全部工作区。归档计数只包含实际会归档的会话，已归档、占位和子代理会话不计入；删除计数只包含工作区。
- **右键菜单。** 其他插件已接管的行不再弹菜单，避免两个菜单叠加。
- **折叠状态会保留。** 展开/折叠的选择存 localStorage，刷新后仍会保持。

## 安装

需要 DSH `0.3.0-rc.5` 或 `0.4.0-alpha.1`（更低版本不再支持，`0.5.0` 起未验证）；构建和测试需要 Node.js `>= 22.19.0`。

从 npm 安装：

```sh
dsh plugin --profile <profile> add dsh-workspace-organize
```

也可以直接从 GitHub 安装：

```sh
dsh plugin --profile <profile> add github:GT-610/dsh-workspace-organize
```

或者克隆后安装本地目录：

```sh
git clone https://github.com/GT-610/dsh-workspace-organize
dsh plugin --profile <profile> add /path/to/dsh-workspace-organize
```

装好后重启 DSH。`dist/` 随仓库提交，从 git 安装无需放行构建脚本；本地包也可以在「设置 → 插件」里安装。

### 本地开发

```sh
pnpm install
pnpm build       # 改了源码后重建 dist/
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

之后运行 `pnpm dev`（`tsdown --watch`）。客户端改动刷新页面即可；Host 半边（`src/index.ts`、`src/host/`）改动需要重启 DSH。

## 使用

| 想要的效果 | 操作 |
| --- | --- |
| 新建分组 | 标题栏的视图选项按钮 → 新建分组 |
| 重命名 / 解散分组 | 分组行右键或 ⋯ |
| 归档组内全部会话 | 分组行 ⋯ → 归档组内全部会话… |
| 删除组内全部工作区 | 分组行 ⋯ → 删除组内全部工作区… |
| 拖动工作区换组或排序 | 拖到分组标题（移到组末）；拖到另一条已分组工作区行的上/下半区（插入前/后）；拖到底部「移出分组」条（移出） |
| 把工作区移入分组 | 工作区行 ⋯ → 移入分组 → 选分组 |
| 移出分组 | 工作区行 ⋯ → 移出分组（仅在该工作区属于某个分组时出现） |
| 在此工作区新建会话 | 工作区行 ⋯ 或行尾的新建会话按钮 |
| 置顶 / 取消置顶会话 | 会话行尾的图钉按钮，或会话行的 ⋯ / 右键菜单 |
| 重命名 / 分支 / 复制会话 ID | 会话行的 ⋯ / 右键菜单（DSH 官方行） |
| 归档 / 恢复单个会话 | 会话行尾的归档按钮，或会话行的 ⋯ / 右键菜单 |
| 查看已归档会话 | 标题栏的视图选项按钮 → 全部会话(含已归档) / 只看已归档会话 |
| 展开 / 折叠全部 | 标题栏的视图选项按钮 → 展开全部 / 折叠全部 |
| 按标题搜索会话 | 标题栏放大镜 |

## 数据与隐私

- 分组文档只有两份：Host 上的 `$DSH_HOME/storages/workspace-organize-groups.json` 和浏览器 localStorage 镜像。每次保存都先写镜像，加载时以 Host 为准——被 Host 拒掉的编辑要点重试，刷新后会丢。
- 归档与置顶状态归官方所有，插件只调用官方的归档、恢复、置顶、取消置顶操作；会话菜单里的操作由外壳自己执行。
- 写入使用临时文件加 `rename`，串行提交；写接口校验 `Sec-Fetch-Site` / `Origin`，两个头都没有的请求按非浏览器调用放行。读接口不做鉴权，所以 Host 应绑在回环地址上。
- 文档上限为 200 个分组、每组 500 个工作区、全文档 2000 条成员；非法文档整份拒绝，未知字段丢弃，重复成员去重。请求体超过 2 MiB 返回 `413`，JSON 解析或文档校验失败返回 `400`。

## 工作原理

```text
sidebar.workspaces 槽位
  ├─ 官方 WorkspaceBrowser   priority 0（保留注册）
  └─ 本插件 GroupedBrowser   priority -100（接管渲染）
       ├─ 读官方快照、调用官方操作
       └─ 分组文档 ←→ /api/workspace-organize
            └─ $DSH_HOME/storages/workspace-organize-groups.json
```

官方条目留在同一槽位，子槽位因此保留；本插件以更低 priority 接管渲染，业务操作通过 `ctx.get` 惰性解析官方服务。

## 开发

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
pnpm switch:dsh 0.4.0-alpha.1  # 切换开发依赖到另一条 DSH 线（含该线的 Cordis 与 React）
```

- `dist/` 提交进仓库，DSH 安装后直接加载；CI 会重建并比对，防止与源码脱节。
- 类型来自官方包，槽位契约漂移会先被 `pnpm typecheck` 拦住。
- 客户端产物是闭包工厂；CSS 全局注入，类名带 `dwo-`；文案走 Client locale 服务。
- 组件测试用 `tests/stubs/primitives.tsx` 替代官方 primitives，因为其 ESM 入口不声明实际运行时依赖。
- `locale/en.json`、`locale/zh.json` 只是插件卡片的标题与描述；界面文案全部在 `src/client/i18n.ts`。
- `assets/icon-180.png` 是商店列表用的 180px 栅格图，不进 npm 包（包图标是 `icon.svg`）。
- 遮蔽后官方浏览器不再挂载；入口崩溃时槽位会静默退场，`CrashReporter` 在退场前打印错误。槽位把数据以 selector hook 传入（如 `useSessions(s => s)`），不是 store。
- 客户端改动刷新页面生效，Host 改动（`src/index.ts`、`src/host/`）需要重启 DSH。
- 发布是改版本号、提交、推 `v<version>` 标签；`publish.yml` 校验标签与 `package.json` 一致后发布。

## 兼容性

- **支持策略。** 当前线从最后一个 RC 起算（现在是 `0.3.0-rc.5`，含其后的 0.3 版本），下一线支持到最新构建（现在是 `0.4.0-alpha.1`）；`engines.dsh` 即 `>=0.3.0-rc.5 <0.5.0-0`。下一线出新构建时，把 compat CI 的目标切到它；当前线补出最后一个 RC、再下一线发布 alpha 后，把下限上调一线并删掉旧线的兼容垫片。这样 `next` 通道的用户有整条线的过渡时间，`alpha` 通道的用户升级也不会撞上未验证的破坏性改动。
- 同一份 `dist/` 支持 DSH `0.3.0-rc.5` 到 `0.4.0-alpha.1`。0.4 让工作区拥有环境（可挂多个目录），工作区菜单动作从 `workspace.rename` 换成 `workspace.edit`，Cordis 的服务键名与监听选项也换了写法；这些变化没有触及插件依赖的槽位 hook 与 `workspaces`、`uiWorkspace` 调用，源码与 0.3 共用。CI 对两条线分别验证，并各自装上该线外壳使用的 Cordis 与 React 版本。
- 文案跟随 DSH 语言设置，切换无需刷新。
- 仅提供 web 半边，桌面外壳与浏览器行为一致。
- 与右键菜单插件共存。遮蔽槽位不会渲染官方会话行的子槽位，因此其他插件贡献的**行尾按钮**与**行装饰**不会出现在分组树上；**菜单**不会丢——会话行打开的是外壳共用的右键菜单，官方与第三方贡献的行都在里面。
- 行尾的归档与置顶按钮由插件自己重建，按官方同样的 Peer 权限判定后才出现；官方那对按钮本身属于缺席的子槽位。

## 许可

[MIT](LICENSE)
