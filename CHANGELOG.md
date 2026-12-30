# Changelog

All notable changes to this plugin are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

_Nothing yet._

## [0.7.0] - 2026-12-30

### Changed

- Supported DSH is now `>=0.4.0-rc.1 <0.5.0-0`: the 0.3 line and its
  compatibility fallbacks are gone. Accepting `0.4.0-rc.1` is a deliberate
  exception to the last-RC rule, giving plugins that have not caught up with
  `0.4.0-rc.2` a transition window; the two releases differ only in file
  permissions and the fork button. Dev dependencies, the lockfile, and the
  committed `dist/` pin `0.4.0-rc.2`, the compat CI target is `0.4.1-alpha.1`,
  and a separate CI job verifies the `0.4.0-rc.1` floor.
- `pnpm switch:dsh` now maps by `major.minor.patch` instead of
  `major.minor`, because `0.4.0` ships Cordis `~4.3.0` while `0.4.1` ships
  `~4.3.1-alpha.1`. The optional Cordis peer range covers both.
- `pnpm-workspace.yaml` admits the `0.4.0-rc.2` and `0.4.1-alpha.1` package
  pins through pnpm's release-age gate.

### Added

- The workspace row menu now archives every live Session of that workspace,
  with the same stop-and-archive confirmation the group action uses.
- The workspace menu opens the shipped **Edit workspace…** dialog (through
  `uiWorkspace.editProject`) for the name, folders, and main folder.
- Adding a folder inside the DSH installation directory now asks for
  confirmation, then retries with DSH 0.4.1's `acceptInstallationDirectory`
  flag instead of failing with only a console warning.

### Fixed

- Hide side-origin Sessions just like subagent Sessions, so they no longer
  appear as independent rows or count toward a group's running total.
- Show an unread failed completion with the shipped error dot instead of the
  ordinary completed reminder, using the unified status's `completionFailed`.
- Match the shipped workspace-row access gates: edit, New Session,
  archive-all, and delete now follow the peer's workspace and session
  permissions.
- Give each visible Session status dot an accessible name, matching the
  shipped row's visually hidden status labels.
- Opening one of the grouped browser's menus now closes the shell's shared
  Session menu, and an opening Session menu closes the grouped browser's menu.
  Right-clicking a Workspace after a Session, or the reverse, no longer leaves
  two popups stacked on screen.
- When the main view retains a side or subagent Session, the grouped tree now
  selects its nearest visible ordinary ancestor row instead of marking no row
  selected. Missing parents and lineage cycles resolve to no selected row.
- A batch archive that meets a Session which started running after the
  confirmation, or one with background work the client did not count, now asks
  again with the Host-reported activity before stopping and archiving it.
- Group archive and delete actions now honor each member's workspace or Session
  access. A Workspace delete that fails stays in its group and surfaces the
  error instead of silently removing the group.
- Bulk archive targets now follow each Workspace's authoritative unarchived
  membership, including hidden side and subagent Sessions, so “all sessions”
  does not leave them behind. The blank New Session placeholder is still
  excluded.
- Bulk archive failures stay in the dialog with the failed Session named and
  only those Sessions are retried. A retry never reuses an earlier stop
  approval: it calls the ordinary archive action first and asks again for any
  newly reported activity.
- A bulk archive's initial stop approval now covers only the running state the
  dialog had disclosed: a running turn and counted subagents. Extra Host
  activity families, such as a newly reported background job or scheduled
  reminder, are listed and confirmed again before being stopped.
- A confirmed stop now probes the ordinary archive call first. If the Host
  reports a new activity family, or returns an empty activity list after
  previously listing activity, that Session returns to the confirmation
  dialog instead of sending `stopActivity` with an outdated scope.

## [0.6.1] - 2026-12-27

### Changed

- The compat CI target is now DSH `0.4.0-rc.1`, which ships Cordis 4.3 instead
  of the 0.4 alpha's 4.2.2 prerelease. `pnpm switch:dsh` maps the 0.4 line to
  `~4.3.0`, the optional `@deepseek-ai/cordis` peer range accepts it, and
  `pnpm-workspace.yaml` excludes the `0.4.0-rc.1` pins from the release-age
  gate. The alpha.1 → rc.1 upgrade guides touch no surface this plugin uses, so
  the sources and committed `dist/` are unchanged; `engines.dsh` stays
  `>=0.3.0-rc.5 <0.5.0-0`.

## [0.6.0] - 2026-12-24

### Added

- DSH `0.4.0-alpha.1` support from the same source and the same `dist/`. In
  0.4 a workspace owns an environment (one or more directories) and its view
  carries one, the workspace action id is `workspace.edit` instead of
  `workspace.rename`, and Cordis service keys and listener options changed
  shape. None of that touches the slot hooks (the `useWorkspaces` snapshot now
  also carries environments) or the `workspaces` / `uiWorkspace` operations the
  plugin already used, so no source change was needed. The compat CI job now
  targets `0.4.0-alpha.1`.
- `pnpm switch:dsh` knows the Cordis line of 0.4 (`~4.2.2-alpha.3`); React stays
  on 19.3.

### Changed

- Supported DSH is `>=0.3.0-rc.5 <0.5.0-0`. The 0.2 line is dropped; the floor
  is the latest 0.3 release. The dev pins, lockfile, and committed `dist/` are
  built against `0.3.0-rc.5`.
- The optional `@deepseek-ai/cordis` peer range is `~4.2.0 || ~4.2.2-alpha.3`.
  The 0.4 line ships a Cordis prerelease, which `~4.2.0` does not match on its
  own; `~4.1.0` went with the dropped 0.2 line.
- `pnpm-workspace.yaml` lists the `0.3.0-rc.5` pins that pnpm 12's default
  24-hour release-age gate would reject, so the frozen CI install accepts the
  freshly published line; the compat job auto-collects the 0.4 alpha entries.
- `types/session-status-compat.d.ts` is gone: every supported line publishes
  `@deepseek-ai/dsh-client-ui-session-status`.

## [0.5.0] - 2026-12-15

### Added

- DSH `0.3.0` support from the same source and the same `dist/`. DSH moved the
  Session status hook and its types from `@deepseek-ai/dsh-client-ui-session` to
  `@deepseek-ai/dsh-client-ui-session-status`; the tree now reads the status
  fields both releases share through a structural type, so one build serves
  `0.2.2-rc.5` and `0.3.0` and the client bundle is unchanged.
- `pnpm switch:dsh <version>` repoints the development dependencies at the other
  DSH line — every SDK pin, Cordis (4.1 on `0.2.2`, 4.2 on `0.3.0`), and the
  React its shell supplies (18.3, or 19.3 for `0.3.0`) — and a `compat` CI job
  typechecks, lints, tests, and builds the same sources against the newer line
  on every run.

### Changed

- Supported DSH is `>=0.2.2-rc.5 <0.4.0-0`. Releases before `0.2.2-rc.5` are
  dropped, and the upper bound keeps a future `0.4.0` line from inheriting a
  compatibility claim it has not been tested against.
- The committed `dist/` is built against `0.2.2-rc.5`. Sources are unchanged;
  only the client sourcemap's pnpm virtual-store path moves with the pins.

### Fixed

- The group route keeps its documented anonymous access on DSH `0.3.0`, where
  named host routes now default to requiring authentication. The route declares
  `auth: 'anonymous'` explicitly (the `0.2.2` route type has no such member, so
  the registration is cast to the installed release's parameter type); `0.3.0`
  still applies its connection source checks to the anonymous route.

## [0.4.0] - 2026-12-03

### Added

- Workspace rows can be dragged. Dropping a row on a group header appends it
  to that group (and opens the group if it was collapsed); dropping it on the
  upper or lower half of a row that already belongs to a group inserts it before
  or after that row, which also reorders members inside one group. While a
  grouped row is dragging, a "Move out of group" strip appears below the tree
  and ungroups it when used. A drag only edits the group document — official
  workspaces, sessions, and ordering are untouched — and a cancelled or no-op
  drop saves nothing.
- An empty group's hint now mentions dropping a workspace into it, not only
  the row menu.

## [0.3.0] - 2026-12-02

### Added

- Session rows in the grouped tree now carry DSH's own session actions. A row's
  ⋯ trigger and its right-click open the shell's shared context menu, so pin,
  unpin, rename, fork, copy session ID and archive/restore are the same rows the
  shipped sidebar offers — with the shell's dialogs, running-work confirmation
  and notices — and session rows contributed by other installed plugins appear
  too. The trailing strip gains pin/unpin next to archive/restore, both gated by
  the same peer access the shipped buttons check.
- Pinned sessions lead their workspace (or the ungrouped bucket) in Host pin
  order, behind the retained New Session placeholder, and show the shipped pin
  marker. Before this a pin could not be seen or made from the grouped tree at
  all.

### Changed

- Both workflows move to `actions/checkout@v7`, `actions/setup-node@v7` and
  `pnpm/action-setup@v6`. These are the majors that run on Node 24, so the runs
  stop starting with GitHub's Node 20 deprecation notice; no input, output or
  step ordering changed. `setup-node@v7` also drops the dummy `NODE_AUTH_TOKEN`
  export, which the publish workflow already avoided by not setting
  `registry-url`.
- Dependabot now watches the workflow pins weekly and groups them into one PR,
  so the next deprecation arrives as a pull request that `ci.yml` has to pass
  rather than as a warning inside a run that already started.

## [0.2.3] - 2026-12-01

### Changed

- Publishing moved to GitHub Actions: pushing a `v*` tag now runs `pnpm check`
  and publishes through npm trusted publishing (OIDC with provenance), so the
  repository stores no publish token. This release carries no functional
  change — `dist/` and every runtime file are byte-identical to `0.2.2` — and
  exists to validate that configuration.

## [0.2.2] - 2026-11-16

### Fixed

- The row menus no longer vanish on DSH `0.2.2-rc.2` and later. The shipped
  `Menu` dropped `getAnchorRect` for CSS anchor positioning, so the card was
  anchored to this entry's own zero-size wrapper instead of the pointer: it
  opened far from the click, and off the sidebar on a long tree. Every menu now
  uses the shell's own context-menu shape — `contextual`, `anchor={null}` and
  `anchorPoint` at the gesture's client coordinates — and hands the keyboard
  back to the row that opened it through `returnFocus`.
- A right-click focuses the row it lands on before the card opens, so closing
  the menu returns the keyboard to that row instead of to the page body.

### Changed

- Development dependencies, `engines.dsh` and both READMEs now name DSH
  `0.2.2-rc.3`, the release this version is built and tested against.
- The primitives double in `tests/stubs/primitives.tsx` declares the props it
  accepts one by one rather than accepting anything, and two cases assert that a
  row menu reaches the card with the pointer's coordinates. A prop the shell has
  dropped can no longer pass the suite while failing in the browser.

## [0.2.1] - 2026-11-13

### Changed

- The published Host entry exports only `apply` and `inject`. The write fence,
  the capped body reader and the document store moved to `src/host/`, where they
  are ordinary modules rather than names on the package's type surface;
  `dist/index.d.ts` is an order of magnitude smaller.
- The locale vocabulary is stated once, in `EN_DICT`. `Messages` and
  `messagesFrom` are derived from its keys and its templates, so a new string is
  two edits instead of four, and a key that interpolates classifies itself.
- Both READMEs corrected: subagent sessions get no row of their own, the bucket
  is "Ungrouped sessions", host changes need a DSH restart rather than a reload,
  the read route is unauthenticated rather than loopback-bound, the localStorage
  mirror is written on every save, and `pnpm check` runs five steps.
- Comments corrected where they had drifted from the code: the browser header
  claiming no derivation lived in it, the disclosure default, the claim that the
  time tests pinned boundaries they only sampled, and the loopback assumption
  behind the read route.
- `dts` now emits the declaration map its `sourceMappingURL` comment names.

### Fixed

- The group route is covered end to end and the client entry is covered at all;
  neither had a single test, and three further gaps were proven by mutation
  before being filled. Eight cases that only restated a neighbour are gone, along
  with a time-bucketing clamp no input could observe.

## [0.2.0] - 2026-11-12

### Added

- Copy follows the language selected in DSH through the Client locale service
  instead of the browser language. The dictionaries register with the plugin's
  own fiber, the slot declares its namespace, and a language switch re-renders
  the tree without a reload.
- The folded sidebar renders the shipped rail: two icon controls that ask the
  shell to expand, instead of the whole tree in a 56px column.
- Archiving a Session with running work asks first. The Host's
  `workspace/session-active` refusal is read, the activity families it names are
  listed, and only the confirmation calls the stop-then-archive path. A group
  confirmation names how many of its sessions were running when it opened, and
  only those may be stopped.
- Session rows carry the shipped status fallbacks: the summary's running flag
  while the unified status has no entry, and running subagents. Group roll-ups
  read the same three sources.
- Rows are keyboard reachable (Tab focus, Enter/Space) and every icon-only
  control has an accessible name; touch devices keep the row verbs visible.
- A refused Host save shows a retry control that names why — the HTTP status and
  the response text, or the network failure — instead of an indicator that never
  settles.
- Archived rows are reachable again. The view menu carries the shipped three-way
  choice — hide archived sessions, show all sessions including archived ones, or
  archived only — and the choice survives a reload. While archived rows are on
  screen they offer "Restore from archive" instead of "Archive session", and they
  do not open, because an archived session cannot be viewed.

### Fixed
- Enter or Space on a row's own button no longer bubbles to the row handler,
  which used to open or expand the row and cancel the button's activation.
- A delayed running-work refusal no longer replaces a dialog the operator opened
  while the archive request was pending.
- Session search matches the title the row displays — the durable title or the
  localized Untitled label — instead of the directory-derived `displayTitle`.
  Blank placeholders still never match.
- Group roll-ups skip subagent rows; the parent already counts its running
  children, so a parent and child no longer report two running sessions.
- Group-document writes from the desktop shell are stored again. The shell
  forwards `/api/*` through its authenticated reverse proxy, which removes
  `Origin` and `Sec-Fetch-Site`; the write fence treated that shape as a
  cross-site request and answered `403`, so every save from the desktop app
  stayed in the browser mirror. A request carrying neither header is now
  accepted as a non-browser call — a browser's cross-site write always carries
  one — and the READMEs state the rule.


- The workspace row's New Session button uses the shipped
  `IconNewChatOutlineRegular` glyph; 0.2.2 replaced the project-add glyph the
  tree had copied from the older release.
- An opened ordinary Session no longer jumps to the first row of its Workspace.
  Only the retained blank placeholder leads; the main view also retains a
  Session that is already a conversation.
- A group-level operation acts on the sessions and workspaces its confirmation
  counted: both lists are frozen when the dialog opens.
- Nothing is written before the stored group document arrives, and an edit made
  during the load no longer replaces the stored groups with a document built
  from an empty list.
- A corrupt or unreadable stored document answers `500` instead of an empty
  document, so the Client keeps its localStorage mirror instead of showing an
  installation with no groups.
- The archived-only view drops Workspaces with no archived row, as the shipped
  browser does.
- Adding a Workspace opens its Session, the way the shipped picker does.
- A Session with no stored title reads as "Untitled" and the automatic first-use
  Workspace reads as the localized default name, instead of a directory name or
  raw id.
- An unchanged title in a rename dialog is saved, so confirming the prefill can
  pin an automatic title, as the shipped dialog allows.
- Spawned subagent sessions no longer take a row of their own. The session
  catalog carries them (`origin: 'subagent'`) and the shipped browser shows them
  under their parent's header; the shadowing tree rendered them as ordinary rows
  with their own archive verb, and a group-level archive would have archived
  them. The rule now lives in `sessionShown`, so the rows, the group content
  counts and the bulk operations cannot disagree about it again.
- A refused restore is reported the way a refused archive is, instead of
  surfacing as an unhandled rejection.
- Group-document writes are queued in edit order. The Host serializes the writes it
  receives by arrival, not by the order the edits were made, so two POSTs racing
  each other could commit an older document last while the tree reported the newer
  one saved. Saves now run one at a time through a client-side chain, and the save
  indicator follows the newest queued write rather than whichever answered last.
- `$DSH_HOME` is resolved the way the rest of the Host resolves it: a blank
  override counts as unset, `~/…` expands against the OS home, and the result is
  absolute. A raw read put this plugin's document under the process cwd (or a
  directory literally named `~`) while every other DSH component kept reading
  `~/.dsh`, where the tree then looked empty.
- An oversized write body is answered `413` and a malformed one `400`. Both used
  to answer `400 invalid json body`, blaming the JSON for the byte cap. The reader
  stops the upload but leaves the socket open, so that answer can actually reach
  the caller; the connection closes once it has gone out. A stream that fails
  while the body is being read is neither: it keeps the ordinary 500 path instead
  of being reported as an oversized body.
- A group name cannot be typed past the document's own cap. The field carries
  `maxLength`, so a name the Host would reject as an invalid document — a
  refusal the retry control would report but the operator could not fix — is out
  of reach.
- "Move out of group" is offered only for a Workspace that is in a group; an
  ungrouped row used to carry an entry that could not change anything.
- A group-level archive now acts on exactly the sessions its confirmation
  counted. The count and the operation share one derivation of "a session in
  this group", so a typed search can no longer make the dialog promise three
  rows while the operation archives every session in the group.
- Archived sessions stay out of the group roll-up that labels the group row.
- The Host route is typed again. `src/index.ts` never loaded
  `@deepseek-ai/dsh-host-webserver`, whose module augmentation is what puts
  `webServer` on `Context`, so `ctx.get('webServer')` was `any` and the route
  kind, path and handler signature went unchecked.
- A `HEAD` request no longer carries a body, and the read route answers with
  `cache-control: no-store` — the client asks with `cache: 'no-store'` — so a
  reload cannot render a remembered copy of the group document.
- The document limits agree. Members were capped per group and groups per
  document, which allowed a document the validator accepted but the body cap
  refused; a whole-document member cap makes the structural limits fit, with a
  test that builds a document at them and measures it. The body cap itself is
  now sized in bytes as the route counts them: at 1 MB it was measured in
  characters, so a legal document whose ids were control characters — six bytes
  each as `\uXXXX` — encoded past it and was refused before validation ran.
  It is 2 MiB, above the measured worst case.
- A workspace is placed at most once. A document naming the same workspace in
  two groups, or twice in one, is normalized to the first occurrence instead of
  rendering it under both headings.
- A stored expand/collapse choice no longer outlives its node: deleting a group
  or a workspace used to leave its key in the browser mirror forever.
- Sessions that no Workspace accounts for have a row again. A Workspace owns its
  sessions through its own member list, so a Session whose Workspace
  registration was deleted — or one started with no Workspace at all — is in no
  account. The shipped sidebar trails exactly those rows in its own `Ungrouped`
  bucket (`groupByWorkspace` in ui-workspace's `tree.ts`), and shadowing that
  sidebar removed the bucket with it: such a Session still ran, opened and
  archived, yet the tree had no row for it. The plugin now derives the same
  bucket — newest first with the retained placeholder leading, archived rows
  trailing live ones under the current archive filter, spent drafts out, search
  applied — and renders it below the ungrouped Workspaces. It rests open,
  because a folded bucket would hide the very rows it exists to reveal.

### Changed
- Keyboard focus reveals the workspace and group action strips, and hides a
  focused group's count, so their menu and New Session controls are reachable.
- The chrome follows the 0.2.2 stylesheet: the sidebar's own row padding, label
  gap and paint-inset variables, 24px action targets, the 28/32px search field,
  section-label and header-action transitions, the wide fade-in, and
  `AnimatedRows` movement/entry/exit for row membership. `prefers-reduced-motion`
  disables the sheet's transitions and the row animation.
- Requires `0.2.2-rc.1` or newer; the development dependencies, the README and
  `engines.dsh` name the same baseline. The package declares
  `dsh.manifestVersion: 1`.
- The locale dictionaries live in `i18n.ts` and are resolved through the
  framework `t` seat; the component test derives its English copy from the same
  dictionary instead of a second copy.
- Rendering derives the visible rows, the content counts and the move
  destinations once per snapshot rather than once per render site, and member
  lookup is a map instead of a linear scan, so a group tree no longer costs
  group × workspaces per render.
- The render-order rule (retained placeholder first, archived rows last) is one
  helper shared by both listings instead of two copies, and the bucket
  vocabulary is the primitives' own `RelativeTimeUnit` rather than a duplicate
  union. The bucketing itself stays local, and says so: importing the
  primitives' runtime would drag the component library into every derivation.
- The document's limits are named constants (`MAX_ID_LENGTH`,
  `MAX_GROUP_NAME_LENGTH`) shared by the validator, the Client's field cap and
  the tests, instead of 128 and 200 written out at each site.
- Dead surface removed. `detectLocale`, `messagesFor` and the `Locale` type were
  exported for nobody — the plugin registers both dictionaries and exports
  `messagesFrom` — and `readBody`, the byte cap the write route depends on, is
  now covered rather than merely exported.
- `apply`'s group-move action is one implementation shared by every candidate
  destination; it used to rebuild the whole document once per submenu row.
- Tests: the Host's own boundaries (write fence, body cap, home resolution) moved
  to `tests/host.spec.ts` so the contract spec is only the document's
  specification; three near-identical body-cap measurements became one at the
  document's true maximum; one duplicate listing assertion is gone; and the
  browser spec reads the storage keys from the module instead of repeating their
  literals.
- The package declares `"icon": "./icon.svg"`, the form every shipped bundle
  uses, and two dev dependencies nothing imported are gone.
- CI checks that the client bundle requests only the shell's baseline modules.
  A request outside it fails at runtime, where the sidebar silently falls back
  to the shipped browser; nothing else in CI read the emitted artifact.
- The READMEs say search matches session titles, not message content.
- The label over ungrouped Workspaces reads "Ungrouped workspaces", and the
  label over the session bucket below them reads "Ungrouped sessions".

## [0.1.0] - 2026-10-19

First public release.

### Added

- A grouped Workspace browser that shadows the shipped `sidebar.workspaces`
  region and browses group → workspace → session.
- Group document persistence through a plugin-owned Host route
  (`/api/workspace-organize`) with atomic writes, a same-origin write fence and
  a localStorage mirror.
- Group menus for rename, ungroup, archive-all-sessions and
  delete-all-workspaces, plus per-workspace move-in/move-out.
- Session search, expand-all/collapse-all, and disclosure choices that survive a
  reload.
- A menu on `contextmenu` that yields to any other plugin which has already
  claimed the row, so no two menus ever appear at once.

### Changed

- Blank sessions follow the shipped visibility rule: only the provisional
  session the main view retains renders, labeled "New Session", while spent
  drafts and their directory-derived same-name rows stay out of the tree.
- Both halves are TypeScript sources built with tsdown into `dist/`, checked
  against the published DSH contracts.
- The browser uses the shipped primitives (`Menu`, `Modal`, `Tooltip`, `Icon*`,
  `StateDot`) instead of hand-copied artwork and hand-rolled menu and dialog
  surfaces.
- Class names are prefixed `dwo-` because the injected stylesheet is global.
- `dist/` is committed: DSH blocks a package's build scripts by default, so a
  git install that declares `prepare` is rejected outright. The artifacts travel
  with the repository and CI fails if a rebuild differs from them.

[Unreleased]: https://github.com/GT-610/dsh-workspace-organize/compare/v0.7.0...HEAD
[0.7.0]: https://github.com/GT-610/dsh-workspace-organize/compare/v0.6.1...v0.7.0
[0.6.1]: https://github.com/GT-610/dsh-workspace-organize/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/GT-610/dsh-workspace-organize/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/GT-610/dsh-workspace-organize/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/GT-610/dsh-workspace-organize/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/GT-610/dsh-workspace-organize/compare/v0.2.3...v0.3.0
[0.2.3]: https://github.com/GT-610/dsh-workspace-organize/compare/v0.2.2...v0.2.3
[0.2.2]: https://github.com/GT-610/dsh-workspace-organize/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/GT-610/dsh-workspace-organize/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/GT-610/dsh-workspace-organize/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/GT-610/dsh-workspace-organize/releases/tag/v0.1.0
