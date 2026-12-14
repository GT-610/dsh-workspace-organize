# Development notes

Facts that cost real time to rediscover, kept out of the source comments because
they describe the harness this plugin plugs into rather than anything in it.

## Shadowing `sidebar.workspaces`

The slot renders the **lowest-priority live entry**, so registering at
`priority: -100` takes the render while the shipped `WorkspaceBrowser` stays
registered at `0`. That is deliberate: its declared child slots survive, so
other plugins keep their seats. It also means the shipped browser **never
mounts** — there is no UI behind this one to fall back to.

Two consequences:

- **A row class this browser hides is unreachable.** Whenever a filter is added
  (archived, pinned, subagent, blank), ship the control that reveals the rows it
  filters, or leave them visible. The archived-row filter exists for exactly this
  reason: hiding archived sessions without a way back made them vanish for good.
- **A crashing entry abdicates silently.** The slot catches the render error and
  retires the entry, which unmounts the error boundary together with its
  `data-slot-error` anchor — so an empty DOM is not evidence that nothing
  crashed. `CrashReporter` in `src/client/index.tsx` logs the real error before
  re-throwing, which is why a failure shows up in the console even though the
  fallback to the shipped browser looks clean.

## Props come in as selector hooks

`useWorkspaces`, `useSessions`, `useSessionStatus` and the rest are **hooks**
synthesized by `observableHook(source)`, not raw stores. Call them with a
selector (`useSessions(snapshot => snapshot)`). Passing one to
`useSyncExternalStore(hook.subscribe, …)` reads `subscribe` off a function and
throws on the first render.

A shadowing entry also does **not** receive the official entry's injected face.
Every business operation resolves its service through `ctx.get` at call time,
and an absent service degrades that one action instead of failing the mount.

## Right-click: `onContextMenu`, never `mousedown`

Other plugins claim `contextmenu` during the document **capture** phase and call
`stopPropagation()`. React's delegated `onContextMenu` then never fires for the
rows they claimed, and their menu is the only one on screen — which is the
arbitration working, not a bug.

Opening on `mousedown`/`pointerdown` steps around that arbitration and stacks two
menus on every right-click. Rows this plugin draws that no other plugin
understands (group rows, the ungrouped bucket) still reach our handler, so the
menu appears exactly where nothing else claimed the gesture.

### Positioning: `anchorPoint`, not an anchor rect

The shipped `Menu` used to take `getAnchorRect` and hang the card off an
arbitrary viewport rectangle. DSH `0.2.2-rc.2` dropped that prop for CSS anchor
positioning: the card is placed against an **anchor box**, either the trigger
element (`anchorRef`) or a zero-size box the menu itself puts at the pointer
(`anchorPoint`). A caller that still passes a rect keeps compiling against
`0.2.2-rc.1` types, but at runtime the prop is ignored and the card hangs off
this entry's own zero-size wrapper — somewhere in the browsing region, nowhere
near the click.

The shape every shell menu uses, and this plugin uses, is therefore:

```tsx
<Menu open portal contextual anchor={null} anchorPoint={{ x, y }} … />
```

`contextual` is what makes the card a context popup (cursor clearance, grouped
icon columns, and swallowing a right-click inside the card). `returnFocus`
resolves the control the card hands the keyboard back to — each row already
carries `tabIndex` for that reason. `tests/browser.spec.tsx` asserts the
coordinates reach the card, so this cannot regress silently; the primitives
double declares its props one by one instead of accepting anything.

### Check the placement in a live shell, not in jsdom

jsdom implements no CSS anchor positioning, so a component test can prove the
props reach `Menu` and nothing about where the card lands. To see the card, boot
a throwaway profile that carries this checkout:

```sh
# A separate DSH_HOME keeps the real profile, storages and sessions untouched.
cp -R ~/.dsh/profiles/desktop /tmp/probe-home/profiles/probe   # then symlink its node_modules
DSH_HOME=/tmp/probe-home ELECTRON_RUN_AS_NODE=1 \
  "/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness" --expose-internals \
  "…/dsh-desktop-host/lib/cli.js" --profile probe --port 52999 --no-open
```

The profile `desktop` itself is reserved for the Electron app, so a copy must be
renamed. The boot prints an authenticated `?token=…` URL; copy `workspace.json`,
`workspace-organize-groups.json` and `sessions/` from the real `DSH_HOME` into
the probe home to get rows to click. Profile dependencies are `link:`s, so a
probe pointed at this checkout serves whatever `dist/` holds — rebuild before
booting, and give the whole thing its own port because the shell caches the
client bundle per rev.

In the page, a dispatched `new MouseEvent('contextmenu', { bubbles: true,
clientX, clientY })` on a row is enough to open a card. Dismissal is worth
measuring rather than assuming: on the 0.2.2-rc.5 shell neither card — this
plugin's own or the shared one — closes on Escape, and an outside press is what
does it. The shipped `Menu` also ignores synthesized keydowns, so a jsdom
`fireEvent.keyDown` proves nothing either way.

## Session actions belong to the shell

A grouped session row offers the shipped verbs by asking the shell for them
instead of reimplementing them:

```tsx
const contextMenu = props.useContextMenu()
…contextMenu.getTriggerProps({ kind: 'session', value: { sessionId, displayTitle } }, { onKeyDown })
```

`useContextMenu` is a **global** standard prop, provided by
`dsh-client-ui-context-menu` through `ctx.slots.provideRoot`; importing
`@deepseek-ai/dsh-client-ui-context-menu/client` is what types it. The binding
claims the gesture (focus, `preventDefault`, `stopPropagation`), so it composes
with any other right-click plugin exactly like a shipped row, and it opens the
one shared popup. That popup resolves every registered `session` contribution:
ui-workspace contributes pin, rename, fork, copy id and archive; other installed
plugins contribute their own rows; and those rows raise the shell's dialogs and
notices (`workspace.session-rename`, `workspace.session-archive`,
`workspace.row-toast`) — all `shell.overlay` entries, which stay mounted while
this browser shadows the sidebar.

The ⋯ trigger is the one place the shared factory cannot be used. Shipped rows
render `contextMenu.button` through `renderFactorySlot`, which only the declaring
entry receives, and a shadowing entry gets none of the declared children. The row
therefore calls `contextMenus.open(...)` itself, hangs the card off the trigger's
bottom edge, and carries `data-context-menu-trigger` — the overlay's outside-press
check looks for it, and without it pressing the trigger would dismiss the menu it
is about to reopen. `contextMenus.active` is what keeps that row's action strip
visible while the popup belongs to it.

The trailing pair is the part that **must** be restated. `archive` (order 100)
and `pin` (order 200) live in `sidebar.workspaces.session.row.action`, a child
hole of the shadowed `single` slot, so they never render. `actions.tsx` rebuilds
them in that order and asks `useSessionAccess` for the endpoints the shipped
buttons ask (`workspace/archiveSession`, `workspace/unarchiveSession`,
`workspace/pinSession`, `workspace/unpinSession`); a hook means a component, so
the strip is one — the tree builds its rows in a map.

## A pinned row needs a derived order

`uiWorkspace.pinSession` writes the Host pin set and then fronts the Session in
the *local* order the shipped browser keeps in its own view store. This plugin has
no such store — it renders `WorkspaceView.sessionIds` — so a pin that is only
stored would be invisible here. `partitionRows` therefore reads
`pinnedSessionIds` as a **rank** (`Map<SessionId, number>`, most recently pinned
first) and partitions: retained placeholder, pinned block in rank order, live
rows, archived rows. The pinned block is the only partition whose order is not the
caller's. A pinned row also carries the non-interactive marker the shipped row
has, kept out of the strip so it never becomes a second control.

## Workspace drag is HTML5 drag and drop

Workspace rows carry `draggable` and the browser's native drag events, not a
pointer-tracking reimplementation. The shipped tree drags the same way. Rows
are ordinary content rather than `-webkit-app-region` surfaces, so the shell's
window-drag rules are untouched; text selection and OS file drags keep their
native arbitration too. The drop-target contract is carried by attributes:
`data-drop-workspace` + `data-drop-group` on a grouped row, `data-drop-group` on
a group header (and on the empty-group hint, so the copy that invites a drag is
itself a target), and `data-drop-ungrouped` on the transient strip. `drag.ts`
resolves those from the event target and owns the document edit; the browser
owns only the source id and the current marker.

Two rules are worth keeping:

- **Commit on `drop`, not `dragend`.** A `dragend` also fires after Escape and
  after a release outside every target, so committing there would apply the last
  row that happened to be hovered. `dragend` only clears the source state.
- **Only grouped rows are insert targets.** The document stores order inside a
  group, but an ungrouped Workspace's order is the official registry's, which
  this plugin does not write. Offering a line between ungrouped rows would
  promise an order a reload cannot keep. The "Move out of group" strip exists so
  a grouped row still has a target for leaving, even when the ungrouped list is
  empty.

The drag state is nullable and checked by every handler, so a drag that started
in another window (or another plugin's tree) is inert. `dragover` fires
continuously; `sameWorkspaceDrop` keeps it from re-rendering unless the resolved
target changed.

The row preview is one `useRowDragPreview` at the browser root rather than one
per row: it snapshots whichever row started the drag into an offscreen copy, and
the rows are built in map callbacks where a hook cannot be called. Its inherited
custom properties include `--dsh-workspace-indent`, so the snapshot keeps the
source row's alignment.

HTML5 drag and drop needs a mouse. The row menu keeps "Move to group" and "Move
out of group" as the touch and keyboard path; the drag feature is an addition,
not the only way to edit placement.

jsdom implements no `DragEvent`, and Testing Library's fallback `Event` drops
`clientY` from the init — so the component tests install a `MouseEvent` subclass
as `DragEvent` before firing one. Without it every pointer lands at `0,0` and
the before/after half cannot be tested.

## Blank sessions

`SessionSummary.blank` marks a provisional "new session" that keeps its id
forever, whether or not anything was ever sent. A blank row's `displayTitle` is
the directory name, so rendering `workspace.sessionIds` straight gives a row
named after every workspace.

The shipped rule, which this plugin restates in `src/client/select.ts`:

- exactly one blank is visible — the one the main view retains
  (`retainedBy.mainView > 0`); every other blank is a spent draft;
- a blank row shows the localized "New Session" label, not its title;
- a blank row carries no verbs: no timestamp, no action strip, no rename.

## Client and Host reload differently

A Client change (`src/client/`) takes effect on a page reload. A Host change
(`src/index.ts`, `src/host/`) is imported once and needs a DSH restart.

## Releasing

A release is a version bump, a commit, and a pushed `v<version>` tag; the tag
triggers `.github/workflows/publish.yml`. That workflow refuses a tag that
disagrees with `package.json`, treats an already-published version as a no-op,
and publishes through npm's trusted publishing: the runner's OIDC token is
exchanged for a short-lived publish token, so the repository holds no
`NPM_TOKEN`. The repository name and the workflow filename are the two values
npm's trusted-publisher settings record, so renaming either breaks the exchange
rather than the build.

`npm publish` runs `prepublishOnly` (`pnpm check`) itself, so a tag that fails
typecheck, lint, tests, the bundle-purity or locale checks publishes nothing.
`npm pack --dry-run` lists exactly the files `files` lets through.

A release tagged before this workflow existed — `v0.2.2` — has to be published
by hand. The auth token and the upload are both per registry, and the default
registry on this machine is a mirror, which rejects writes: `npm login
--registry https://registry.npmjs.org` and then `npm publish` succeed because
`publishConfig.registry` pins the upload to npmjs. Without that pin npm would
try the mirror and fail with a 403 that looks like a permissions problem.

## The bundle's module baseline

A Client bundle runs inside the shell's frozen module table. A `require` outside
the baseline is not a build error — it is a runtime failure that silently falls
back to the shipped browser. `tsdown.config.ts` keeps the baseline out of the
artifact, `scripts/check-client-purity.mjs` refuses an artifact that requests
anything else, and `tests/bundle.spec.ts` checks that the two lists still agree.

## Two DSH releases, one artifact

The plugin supports DSH `0.2.2` (`>= 0.2.2-rc.3`) and `0.3.0` (`>= 0.3.0-rc.1`);
older releases are not supported. One source and one built `dist/` serve both.
The artifact itself is version-agnostic — it requires only `react`,
`react/jsx-runtime` and `@deepseek-ai/dsh-client-ui-primitives`, and the client
half of it is byte-identical under either dependency set.

Three surface differences need code, all small:

- **`useSessionStatus` changed packages.** On 0.2.2 the hook and its types are
  declared by `@deepseek-ai/dsh-client-ui-session`; from 0.3.0 they live in
  `@deepseek-ai/dsh-client-ui-session-status`, and `ui-session` stops declaring
  the hook. `src/client/select.ts` therefore names the status members it reads
  as a local structural type, and `src/client/index.tsx` imports both
  specifiers for their type side effects only, so neither package lands in the
  bundle. Under the 0.2.2 dependencies the new specifier resolves to
  `types/session-status-compat.d.ts`, an empty module declaration; under 0.3.0
  the real package supplies the augmentation and the empty declaration merges
  into it, which TypeScript accepts.
- **The status hook's service is not injected.** The 0.3.0 migration guide asks
  callers of `useSessionStatus` to add `'uiSession.sessionStatus'` to the Cordis
  `inject`. That service does not exist on 0.2.2, and a static `inject` for it
  would leave the plugin permanently inactive there. The browser reads the hook
  from its slot props, and `CrashReporter` already turns a missing standard prop
  into a logged crash plus the slot's own fallback, so the plugin takes that
  path instead of splitting the build. The package is listed in
  `dsh.client.inject` because the loader treats an absent row there as nothing
  to preload (`arriveGraphRow`), which is true on both releases.
- **Named host routes changed their auth default.** 0.3.0 added
  `WebRoute.auth`, defaulting to `required`; 0.2.2 has no policy at all.
  `src/index.ts` declares `auth: 'anonymous'` and casts the route to the
  installed release's `register` parameter type, because the legacy `WebRoute`
  has no such member. On 0.3.0 an anonymous route still goes through
  Connection's source checks, so this keeps the documented behavior (readable on
  the loopback listener) rather than widening it.

`package.json` pins the 0.2.2 line, which is what the committed `dist/` is built
with. To work or test against the other line:

```sh
pnpm switch:dsh 0.3.0-rc.1   # rewrites every @deepseek-ai/dsh-* pin, adds the status package, moves Cordis
pnpm install --no-frozen-lockfile
pnpm check
git checkout package.json pnpm-lock.yaml dist
```

The script refuses a release with no Cordis mapping, because the root Cordis
copy has to match the one the client packages resolve or their
`declare module '@deepseek-ai/cordis'` augmentations attach to a different
declaration file. CI runs the same script in the `compat` job (typecheck, lint,
tests, build, bundle purity) and never compares the committed artifact there:
that artifact is built from the default line, and only its sourcemap records the
dependency paths.
