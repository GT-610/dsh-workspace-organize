[中文](README.md)

# dsh-workspace-organize

![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)

A DSH plugin that groups sidebar workspaces into named groups and browses them as group → workspace → session. Groups are a virtual layer the plugin keeps on its own; they never rewrite official data.

## Features

- **Grouped browsing.** Adds a group layer to the shipped sidebar. Row heights, type scale, icons, and disclosure behavior match the shipped sidebar; theming and menus follow the shell.
- **Drag to organize.** Drag a workspace row onto a group header to add it to the end of that group. Drop it on the upper or lower half of a grouped workspace row to insert it before or after that row. While you drag a grouped workspace, a "Move out of group" strip appears at the bottom of the list; drop it there to move it out. The row menus do the same for keyboard and touch.
- **What gets shown.** The sidebar keeps a single "New Session" placeholder for the blank session the main view currently holds. Subagent and side-origin sessions get no row of their own; subagents count toward the parent's running work only. Sessions with no workspace go under "Ungrouped sessions" and can still be opened. An unread failed completion gets the shell's error dot, not the ordinary completed green dot.
- **Session menus.** A session row opens the shell's shared context menu: pin, rename, fork, copy session ID, archive, and restore are all there, along with menu items other plugins contribute. The shell owns the related dialogs and notices. Pinned sessions lead their workspace (or the ungrouped list); the New Session placeholder still comes first.
- **Archive and bulk actions.** Archive or restore a single session, archive every session in a workspace or group, or delete every workspace in a group. Bulk archive covers every unarchived, non-blank member of each workspace, including hidden side and subagent Sessions; the blank New Session placeholder is left out. A bulk archive's first confirmation covers only the running state the dialog showed — a running turn and counted subagents. Extra Host-reported activity, such as a newly reported background job or scheduled reminder, is listed again and only that extra activity waits for another confirmation before it is stopped. If a bulk archive call fails, the dialog stays open and retries only the failed Sessions; a single-session archive failure with no active work is only logged. The counts shown cover only the sessions or workspaces that will actually be processed.
- **Workspace editing.** The workspace menu opens the shipped **Edit workspace…** dialog for the name, folders, main folder, and unavailable-folder state.
- **Search and folding.** Search sessions by title, or expand and collapse everything. Expansion state and the archive filter are kept in localStorage across reloads.
- **Separate storage.** Groups are the plugin's own document, separate from the official workspace registry. Workspaces and sessions change only when you act on them.
- **No stacked menus.** Rows another plugin has claimed get no menu from this plugin. This plugin's menus and the shell's shared Session menu are mutually exclusive: opening one closes the other first, so two popups never stay stacked.

## Install

Requires DSH `0.4.0-rc.1` or `0.4.1-alpha.1` (the 0.4 line starts at `0.4.0-rc.1`); earlier releases are not supported, and `0.5.0` and later are unverified. Building and testing need Node.js `>= 22.19.0`.

Install from npm:

```sh
dsh plugin --profile <profile> add dsh-workspace-organize
```

Install directly from GitHub:

```sh
dsh plugin --profile <profile> add github:GT-610/dsh-workspace-organize
```

Or clone the repository and install the local directory:

```sh
git clone https://github.com/GT-610/dsh-workspace-organize
dsh plugin --profile <profile> add /path/to/dsh-workspace-organize
```

Restart DSH afterwards. `dist/` is committed, so a git install needs no build-script allowlist. A local package can also be installed from Settings → Plugins.

## Usage

| Goal | What to do |
| --- | --- |
| Create a group | View options button in the header → New group |
| Rename / dissolve a group | Right-click the group row, or ⋯ |
| Archive every session in a group | Group row ⋯ → Archive all sessions in group… |
| Delete every workspace in a group | Group row ⋯ → Delete all workspaces in group… |
| Archive every session in a workspace | Workspace row ⋯ → Archive all sessions in workspace… |
| Move or reorder workspaces by dragging | Drop on a group header (to the end of that group), or on the upper/lower half of a grouped workspace row (before/after it) |
| Move a workspace into a group | Workspace row ⋯ → Move to group → pick a group |
| Move a workspace out of its group | Drop it on the "Move out of group" strip, or workspace row ⋯ → Move out of group (only when the workspace is in a group) |
| Start a session in this workspace | Workspace row ⋯ or the new-session button at the end of the row |
| Edit a workspace | Workspace row ⋯ → Edit workspace… (name, folders, and main folder) |
| Pin / unpin a session | Pin button at the end of the session row, or the session row's ⋯ / context menu |
| Rename / fork / copy session ID | Session row ⋯ / context menu |
| Archive / restore one session | Archive button at the end of the session row, or the session row's ⋯ / context menu |
| See archived sessions | View options button in the header → All sessions (show archived) / Only archived sessions |
| Expand / collapse all | View options button in the header → Expand all / Collapse all |
| Search sessions by title | Magnifier in the header |

## Data and privacy

- The group document lives in two places: `$DSH_HOME/storages/workspace-organize-groups.json` on the Host, and a localStorage mirror in the browser. Each save writes the mirror first; on load, the Host copy wins. An edit the Host refused needs the retry button, or it is lost after a reload.
- Archive and pin state are official. The plugin only calls the official archive, restore, pin, and unpin operations; the actions in session menus are run by the shell.
- Writes use a temporary file plus `rename`, in a serialized chain. The write route checks `Sec-Fetch-Site` / `Origin` and accepts a request with neither header as a non-browser call. Reads are unauthenticated, so keep the Host bound to a loopback address.
- Limits are 200 groups, 500 workspaces per group, and 2,000 members in the whole document. Invalid documents are rejected whole, unknown fields dropped, and duplicate members removed. A request body over 2 MiB returns `413`; a JSON parse or validation failure returns `400`.

## Compatibility

- **Supported range.** `engines.dsh` is `>=0.4.0-rc.1 <0.5.0-0`: the current line starts at `0.4.0-rc.1` (plus later 0.4 releases), and the next line is covered up to its newest build (now `0.4.1-alpha.1`). `0.4.0-rc.1` → `rc.2` only changes new-file permissions and the fork button, not any interface the plugin uses. The floor is deliberately moved back to `0.4.0-rc.1` so plugins that have not caught up with `rc.2` get a transition window; this is an intentional exception to starting at the last RC.
- **Rolling forward.** Each new build of the next line becomes the compat CI target. Once that line has its last RC and the line after ships its alpha, raise the floor one line and drop the old line's compatibility shims. The `0.4.0-rc.1` floor is a one-off ecosystem-transition exception; later lines again start at their last RC. `next`-channel users get a full line of transition time, and `alpha`-channel upgraders never land on an unverified breaking change.
- One `dist/` covers `0.4.0-rc.1`, `0.4.0-rc.2`, and `0.4.1-alpha.1`; dev dependencies, the lockfile, and the committed `dist/` stay pinned and built against the current latest, `0.4.0-rc.2`. In 0.4 a workspace owns an environment (one or more directories), and the workspace menu opens the shipped **Edit workspace…** dialog. `0.4.1-alpha.1` moves to Cordis `4.3.1-alpha.1`, while `0.4.0` uses Cordis 4.3.0. CI verifies the 0.4.0 second RC, `0.4.1-alpha.1`, and the `0.4.0-rc.1` floor, with the Cordis and React versions their shells supply.
- DSH 0.4.1's `workspace-installation-directory` guard refuses directories inside the installation directory: the plugin explains the risk first, then retries with `acceptInstallationDirectory` only after confirmation.
- Copy follows the DSH language setting; switching languages needs no reload.
- Web half only; the desktop shell and a browser behave the same.
- Coexists with right-click plugins. Shadowing does not render the official session-row child slots, so **hover buttons** and **row decorations** from other plugins do not appear on grouped rows. **Menus** do: a session row opens the shell's shared context menu, which carries official and third-party items. The 0.4 `sidebar.workspaces.header.action` is another absent child slot, so it does not appear in the grouped view.
- Because the plugin owns the whole `sidebar.workspaces` surface, the shipped **Group by** modes (WorkSpace, Workspace Tree, In one list), Last updated/Manual ordering, and Session drag ordering are not inherited. These existed in 0.2.2 already; they are not new in 0.3/0.4, and this plugin still offers only its own grouped tree.
- The trailing archive and pin buttons are the plugin's own restatement of the shipped pair, shown only when the same peer access the shipped buttons check allows. The shipped pair belongs to the child slots that are not rendered.
- Workspace-menu edit, New Session, archive-all, and delete appear only under the same workspace/session access the shipped UI checks. Group archive-all and delete also check every member's matching access. A Workspace that fails to delete stays in its group and surfaces the error.

## How it works

```text
sidebar.workspaces slot
  ├─ shipped WorkspaceBrowser   priority 0 (stays registered)
  └─ this plugin                priority -100 (renders)
       ├─ reads official snapshots, calls official operations
       └─ group document ←→ /api/workspace-organize
            └─ $DSH_HOME/storages/workspace-organize-groups.json
```

The shipped entry stays in the same slot, so the child slots remain. The plugin takes over rendering at a lower priority and resolves official services lazily through `ctx.get`.

## Development

```sh
pnpm install
pnpm build        # rebuild dist/ after changing sources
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

After that, run `pnpm dev` (`tsdown --watch`). A client change needs only a page reload; a Host change (`src/index.ts`, `src/host/`) needs a DSH restart.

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
pnpm switch:dsh 0.4.1-alpha.1  # repoint the dev dependencies at the other DSH line (its Cordis and React)
```

- `dist/` is committed and is what DSH loads. CI rebuilds it and fails on any diff.
- Types come from the published packages. When a slot contract changes, `pnpm typecheck` fails first.
- The client artifact is a closure factory. CSS is global with a `dwo-` prefix; copy goes through the Client locale service.
- Component tests substitute `tests/stubs/primitives.tsx` for the shipped primitives, whose ESM entry does not declare its runtime imports.
- `locale/en.json` and `locale/zh.json` hold only the plugin card's title and description; every UI string lives in `src/client/i18n.ts`.
- `assets/icon-180.png` is the 180px raster for the storefront listing; it is not part of the npm package (the package icon is `icon.svg`).
- Shadowing leaves the shipped browser unmounted. A crashing entry makes the slot abdicate silently, so `CrashReporter` logs the error first. Slot data arrives as selector hooks (`useSessions(s => s)`), not stores.
- Release: bump the version, commit, and push a `v<version>` tag. `publish.yml` checks the tag against `package.json` and publishes.

## License

[MIT](LICENSE)
