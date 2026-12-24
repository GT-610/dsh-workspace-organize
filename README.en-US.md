[中文](README.md)

# dsh-workspace-organize

![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)

A DSH plugin that groups sidebar workspaces into named groups and browses them as group → workspace → session. Groups are a virtual layer the plugin owns; grouping itself never rewrites official data.

## Features

- **Three-level browsing.** Group → workspace → session. Row heights, type scale, and icons match the shipped sidebar, as does disclosure behavior; theming and menu appearance track the shell.
- **Drag to organize.** Drag a workspace row onto a group header to append it there, or onto the upper/lower half of a row that already belongs to a group to insert it before/after. While a grouped row is dragging, a "Move out of group" strip appears below the list. Dragging edits only the group document, never official data; the row menu remains for touch and keyboard.
- **Groups live on their own.** Groups are their own document, separate from the official workspace registry. Nothing about a workspace or session changes unless you ask for it.
- **Rows follow the shipped rules.** Only the blank session the main view currently holds is shown, labeled "New Session"; subagent sessions get no row of their own and only their running count reaches the parent; sessions with no workspace go to "Ungrouped sessions" and stay openable.
- **Session actions are DSH's own.** A session row opens the shell's shared context menu, so pin/unpin, rename, fork, copy session ID, archive/restore — and any session row another installed plugin contributes — are the verbs the shipped sidebar offers, with the shell's own dialogs and notices. Pinned rows lead their workspace (the retained New Session placeholder still leads) and carry a pin marker.
- **Archive and restore.** In the default view, archiving removes the row from the list and its trailing button becomes "Restore from archive". The view menu switches between hidden, all, and archived-only, remembers the choice, and keeps archived rows visible in the last two.
- **Running work is protected.** When a session still has a running turn, subagent, job, or reminder, the plugin lists the running work and stops it only after confirmation. A group confirmation acts only on what it counted.
- **Group-level bulk actions.** Archive every session in a group or delete every workspace in it. The archive count covers only sessions that will actually be archived, excluding archived, blank, and subagent sessions; the delete count covers workspaces.
- **Right-click menu.** Rows another plugin has claimed get no menu from this plugin, so two menus never stack.
- **Disclosure choices persist.** Expand/collapse choices stay in localStorage across reloads.

## Install

Requires DSH `0.3.0-rc.5` or `0.4.0-alpha.1` (earlier releases are not supported; `0.5.0` and later are unverified); building and testing need Node.js `>= 22.19.0`.

Install from npm:

```sh
dsh plugin --profile <profile> add dsh-workspace-organize
```

Or straight from GitHub:

```sh
dsh plugin --profile <profile> add github:GT-610/dsh-workspace-organize
```

A cloned checkout works too:

```sh
git clone https://github.com/GT-610/dsh-workspace-organize
dsh plugin --profile <profile> add /path/to/dsh-workspace-organize
```

Restart DSH afterwards. `dist/` is committed, so a git install needs no build-script allowlist; a local package can also be installed from Settings → Plugins.

### Local development

```sh
pnpm install
pnpm build       # rebuild dist/ after changing sources
```

Link the checkout into the profile's `node_modules`:

```sh
# macOS / Linux
ln -s "$PWD" ~/.dsh/profiles/<profile>/node_modules/dsh-workspace-organize
```

```powershell
# Windows
New-Item -ItemType SymbolicLink -Path "$env:USERPROFILE\.dsh\profiles\<profile>\node_modules\dsh-workspace-organize" -Target (Get-Location)
```

After that, run `pnpm dev` (`tsdown --watch`). A Client change needs only a page reload; a Host change (`src/index.ts`, `src/host/`) needs a DSH restart.

## Usage

| Goal | Where |
| --- | --- |
| Create a group | Header view-options button → New group |
| Rename / ungroup a group | Right-click or ⋯ on the group row |
| Archive every session in a group | Group row ⋯ → Archive all sessions in group… |
| Delete every workspace in a group | Group row ⋯ → Delete all workspaces in group… |
| Move or reorder a workspace by dragging | Drop on a group header (append), above/below a workspace row that already belongs to a group (insert), or on the "Move out of group" strip |
| Move a workspace into a group | Workspace row ⋯ → Move to group → pick one |
| Move a workspace out of its group | Workspace row ⋯ → Move out of group (only while it is in one) |
| Start a session in a workspace | Workspace row ⋯ or the trailing new-session button |
| Pin / unpin a session | Trailing pin button on the session row, or its ⋯ / context menu |
| Rename / fork / copy a session ID | Session row ⋯ / context menu (DSH's own rows) |
| Archive / restore one session | Trailing archive button on the session row, or its ⋯ / context menu |
| See archived sessions | Header view-options button → All sessions (show archived) / Only archived sessions |
| Expand / collapse everything | Header view-options button → Expand all / Collapse all |
| Search sessions by title | Header magnifier |

## Data and privacy

- The group document exists in two places: `$DSH_HOME/storages/workspace-organize-groups.json` on the Host and a localStorage mirror in the browser. Every save writes the mirror first and the Host copy wins on load — an edit the Host refused needs the retry control, or a reload drops it.
- The archive and pin state is official. The plugin only calls the official archive, restore, pin, and unpin operations; the rows inside a session's menu run in the shell itself.
- Writes use a temporary file plus `rename`, behind a serialized chain. Writes check `Sec-Fetch-Site` / `Origin`, accepting a request with neither header as a non-browser call. Reads are unauthenticated, so keep the Host bound to a loopback address.
- The document is capped at 200 groups, 500 workspaces per group, and 2,000 members total. Invalid documents are rejected whole, unknown fields dropped, and duplicate members removed. A body over 2 MiB gets `413`; a parse or validation failure gets `400`.

## How it works

```text
sidebar.workspaces slot
  ├─ shipped WorkspaceBrowser   priority 0 (stays registered)
  └─ this plugin                priority -100 (renders)
       ├─ reads official snapshots, calls official operations
       └─ group document ←→ /api/workspace-organize
            └─ $DSH_HOME/storages/workspace-organize-groups.json
```

The shipped entry stays registered, so its child slots survive; this plugin wins the cell at a lower priority and resolves official services lazily through `ctx.get`.

## Development

```text
src/index.ts              Host entry: registers the route and nothing else
src/host/                 write fence, body reader, document store
src/shared/contract.ts    types and validator used by both halves
src/client/               slot registration, tree and menus, row actions, derivations, transport, i18n, styles
tests/                    unit, route and jsdom component tests
```

```sh
pnpm typecheck    # checked against the published DSH types
pnpm lint         # oxlint
pnpm test         # vitest
pnpm build        # tsdown → dist/
pnpm check:bundle # the client artifact may only request the shell baseline
pnpm check:locale # the plugin card's title and description
pnpm check        # all of the above
pnpm switch:dsh 0.4.0-alpha.1  # repoint the dev dependencies at the other DSH line (its Cordis and React)
```

- `dist/` is committed and is what DSH loads; CI rebuilds it and fails on any diff.
- Types come from the published packages, so slot-contract drift fails `pnpm typecheck` first.
- The client artifact is a closure factory; CSS is global with a `dwo-` prefix; copy goes through the Client locale service.
- Component tests substitute `tests/stubs/primitives.tsx` for the shipped primitives, whose ESM entry does not declare its runtime imports.
- `locale/en.json` and `locale/zh.json` are the plugin card's title and description only; every UI string lives in `src/client/i18n.ts`.
- `assets/icon-180.png` is the 180px raster for the storefront listing; it is not part of the npm package (the package icon is `icon.svg`).
- Shadowing leaves the shipped browser unmounted; a crashing entry makes the slot abdicate silently, so `CrashReporter` logs the error before it does. Slot data arrives as selector hooks (`useSessions(s => s)`), not stores.
- A client change takes effect on reload; a host change (`src/index.ts`, `src/host/`) needs a DSH restart.
- A release is a version bump, a commit, and a pushed `v<version>` tag; `publish.yml` checks the tag against the manifest and publishes.

## Compatibility

- **Support policy.** The current line is covered from its last RC (`0.3.0-rc.5`, plus later 0.3 releases); the next line is covered up to its newest build (`0.4.0-alpha.1`) — `engines.dsh` is `>=0.3.0-rc.5 <0.5.0-0`. When the next line ships a new build, retarget the compat CI job to it; once the current line has its last RC and the line after ships its alpha, raise the floor one line and drop the old line's compatibility shims. That gives `next`-channel users a full line of transition time and keeps `alpha`-channel upgraders from hitting an unverified breaking change.
- One `dist/` runs on DSH `0.3.0-rc.5` through `0.4.0-alpha.1`. In 0.4 a workspace owns an environment (one or more directories), the workspace menu action moved from `workspace.rename` to `workspace.edit`, and Cordis service keys and listener options changed shape; none of that touches the slot hooks or the `workspaces` and `uiWorkspace` calls the plugin relies on, so the sources are shared with 0.3. CI verifies both lines with the Cordis and React versions their shells supply.
- Copy follows the DSH language setting; switching languages needs no reload.
- Web half only. The desktop shell and a browser behave the same.
- Coexists with right-click plugins. Shadowing does not render the official session-row child seats, so another plugin's **hover buttons** and **row decorations** do not appear on grouped rows; **menus** do, because a session row opens the shell's shared context menu, which carries every official and third-party contribution.
- The trailing archive and pin buttons are the plugin's own restatement of the shipped pair, shown only when the same peer access the shipped buttons check allows them.

## License

[MIT](LICENSE)
