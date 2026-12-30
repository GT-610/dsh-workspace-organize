/**
 * The grouped browser: group > workspace > session, rendered in place of the
 * shipped `sidebar.workspaces` region.
 *
 * Presentation is the shipped one — the same row metrics, the same design
 * tokens, and the shipped `Icon*`, `StateDot`, `Menu` and `Modal` primitives, so
 * menus keep the shared blur and transparency and dialogs keep the shared mask,
 * focus handling and layering. The row rules and roll-ups themselves live in
 * `select.ts`; the aggregation this tree needs — the per-Workspace row maps, the
 * roll-up booleans and the row-key walk — lives here, beside the state it reads.
 */
import {
  AnimatedRows,
  IconArchiveOutlineRegular,
  IconChevronsUpDownOutlineRegular,
  IconCloseFillRegular,
  IconEditOutlineRegular,
  IconEllipsisOutlineRegular,
  IconFolderCloseRegular,
  IconFolderOpenOutlineRegular,
  IconFolderOpenRegular,
  IconNewChatOutlineRegular,
  IconPinFillRegular,
  IconProjectAddOutlineRegular,
  IconSearchOutlineRegular,
  IconSlidersTwoOutlineRegular,
  IconTrashOutlineRegular,
  IconTriangleRightFillRegular,
  Menu,
  StateDot,
  Tooltip,
  useRowDragPreview,
  type MenuEntry,
  type MenuItem,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { workspaceDisplayTitle } from '@deepseek-ai/dsh-api-workspace-controller/default-workspace'
import type { SessionActivity, WorkspaceId } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react'
import type { WorkspaceGroup } from '../shared/contract.ts'
import { SessionRowActions } from './actions.tsx'
import type { OrganizeBrowserProps, SessionMenuTarget } from './contract.ts'
import { asWorkspaceId } from './contract.ts'
import {
  DialogHost,
  dialogKey,
  type ArchiveFailure,
  type ArchiveRefusedSession,
  type Dialog,
} from './dialogs.tsx'
import {
  applyWorkspaceDrop,
  sameWorkspaceDrop,
  workspaceDropAt,
  type WorkspaceDragState,
  type WorkspaceDrop,
} from './drag.ts'
import {
  loadArchivedFilter,
  loadExpansion,
  loadGroupDocument,
  newGroupId,
  pruneExpansion,
  saveArchivedFilter,
  saveExpansion,
  saveGroupDocument,
  type ExpansionState,
  type SaveOutcome,
} from './groups.ts'
import { messagesFrom } from './i18n.ts'
import {
  archiveTargetSessionIds,
  currentRowSessionId,
  disclosedActivityKinds,
  groupRollUp,
  mainSessionId,
  rowStatus,
  runningSubagentCount,
  sessionShown,
  timeLabel,
  unownedSessionIds,
  visibleSessionIds,
  type ArchivedFilter,
  type SessionSelection,
} from './select.ts'
import { STYLES } from './styles.ts'

/** One open row menu: where it points and what each row does. */
interface OpenMenu {
  /** Row the menu belongs to, so its trailing actions stay visible while open. */
  rowKey: string
  /** Viewport point the card hangs from, in client coordinates. */
  at: { x: number; y: number }
  /** Data rows for the shipped `Menu`. */
  items: MenuEntry[]
  /** Row id to its action; a submenu parent has no entry. */
  actions: Readonly<Record<string, () => void>>
  /** Row shown as selected, for a menu whose rows are options. */
  selectedId?: string | undefined
  /** Control the card hands the keyboard back to, as the shipped menus do. */
  returnFocus?: HTMLElement | undefined
}

/** One row menu's content, built at open time from live state. */
interface MenuSpec {
  items: MenuEntry[]
  actions: Record<string, () => void>
  /** Row shown as selected, for a menu whose rows are options. */
  selectedId?: string
}

/** Inline indent for one row, consumed by the shared row padding rule. */
function indent(depth: number): CSSProperties {
  return { '--dsh-workspace-indent': `${depth * 16}px` } as CSSProperties
}

/** Workspace-row verbs the current peer may exercise, as the shipped row asks. */
interface WorkspacePermissions {
  edit: boolean
  create: boolean
  archiveAll: boolean
  remove: boolean
}

/**
 * Ask the shell's workspace access endpoints for one real Workspace row.
 *
 * The slot's standard seat is a hook, so the row is wrapped in a small
 * component with a stable type rather than calling the hook inside the
 * browser's map callback. The plugin's own group operations remain outside
 * these checks: they change only its private document.
 * @param props - Workspace identity, access hook, and the row render callback.
 * @returns the row with its permission answers.
 */
function WorkspaceAccessGate({ workspaceId, useWorkspaceAccess, children }: {
  workspaceId: WorkspaceId
  useWorkspaceAccess: OrganizeBrowserProps['useWorkspaceAccess']
  children: (permissions: WorkspacePermissions) => ReactNode
}) {
  const edit = useWorkspaceAccess(workspaceId, 'workspace/rename')
  const create = useWorkspaceAccess(workspaceId, 'session/create')
  const archiveAll = useWorkspaceAccess(workspaceId, 'workspace/archiveAllSessions')
  const remove = useWorkspaceAccess(workspaceId, 'workspace/delete')
  return children({ edit, create, archiveAll, remove })
}

/**
 * The running work a Host archive refusal reported, if that is what failed.
 *
 * The Host answers `workspace/session-active` when a Session still has a turn,
 * subagent, job, or schedule running, and names the families in the error
 * details. The shipped browser asks before stopping them; doing the same here is
 * why the refusal is read rather than retried blindly.
 * @param error - the rejection from `archiveSession`.
 * @returns the activity list, or `undefined` for any other failure.
 */
function activeSessionRefusal(error: unknown): readonly SessionActivity[] | undefined {
  if (!(error instanceof Error) || error.name !== 'WorkspaceArchiveError') return undefined
  const rpc = (error as Error & {
    rpcError?: { code?: string; details?: { activity?: readonly SessionActivity[] } }
  }).rpcError
  return rpc?.code === 'workspace/session-active' ? rpc.details?.activity ?? [] : undefined
}

/**
 * The Host refuses a directory inside its installation directory until the
 * operator accepts that location. Return the reported path so the plugin can
 * ask for that acceptance; any other error is not this case.
 * @param error - the rejected Workspace create call.
 * @returns the reported path, an empty string when the Host named none, or
 *   `undefined` for every other failure.
 */
function installationDirectoryRefusal(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined
  const rpc = (error as Error & {
    rpcError?: { code?: string; details?: { path?: string } }
  }).rpcError
  return rpc?.code === 'workspace/installation-directory' ? rpc.details?.path ?? '' : undefined
}

/**
 * Disclosure key of the bucket for Sessions no Workspace accounts for.
 *
 * Deliberately outside the `g:` and `ws:` id spaces: the bucket has no id of its
 * own, and a key that borrowed one could outlive the Workspace it named.
 */
const UNOWNED_KEY = 'u:unowned'

/**
 * Sidebar custom properties a drag preview has to carry.
 *
 * The preview is a clone mounted outside the sidebar, so it inherits neither
 * the row padding nor the indent that places the source row; copying them keeps
 * the dragged snapshot the same width and alignment as the row it came from.
 */
const DRAG_PREVIEW_PROPERTIES = [
  '--dsh-sidebar-row-padding',
  '--dsh-sidebar-label-gap',
  '--dsh-sidebar-paint-inset',
  '--dsh-workspace-indent',
] as const

/**
 * Render the grouped Workspace browser.
 * @param props - runtime shares plus the injected official operations.
 * @returns the browsing region.
 */
export function GroupedBrowser(props: OrganizeBrowserProps) {
  const { wide, expandSidebar, services, t } = props
  const { useWorkspaces, useSessions, useSessionStatus } = props
  // Built on every render: the bound `t` keeps a stable identity across a
  // language switch, so memoizing on it would keep the previous language.
  const messages = messagesFrom(t)

  // The standard kit hands out selector HOOKS (bound observable sources), not
  // raw sources: call them directly, exactly like the shipped browser.
  const workspaceSnapshot = useWorkspaces(snapshot => snapshot)
  const list = useSessions(snapshot => snapshot)
  const statuses = useSessionStatus(snapshot => snapshot)
  const panelActive = props.usePanelInfo(info => info.activePanelId !== null)
  // The shell's own gesture binding for captured objects: it focuses the row,
  // claims the event, and opens the shared popup, so a right-click here behaves
  // exactly like one on a shipped row.
  const contextMenu = props.useContextMenu()
  // The Session the shared popup currently belongs to, read when it changes so a
  // row keeps its strip visible while its menu is up.
  const sessionMenuOn = useSyncExternalStore(services.subscribeSessionMenu, services.sessionMenuOn)
  // One preview owner for the whole tree: only one row can be dragged at a
  // time, and the hook is created per component rather than per row because the
  // rows are built in map callbacks.
  const dragPreview = useRowDragPreview('dwo-drag-preview', DRAG_PREVIEW_PROPERTIES)

  const workspaces = workspaceSnapshot.items
  /** The title the shipped browser shows for one Workspace. */
  const workspaceLabel = (workspace: { title: string }): string =>
    workspaceDisplayTitle(workspace.title, messages.defaultWorkspace)
  const workspaceReady = workspaceSnapshot.phase === 'ready' && workspaceSnapshot.state !== 'loading'
  // `pending` is a catalog that has not arrived yet, and an absent row proves
  // nothing while it is on the way: the phase is monotone, so `ready` is when an
  // empty `ids` finally means "there truly are none".
  const sessionReady = list.phase === 'ready'
  const archived = useMemo(
    () => new Set<SessionId>(workspaceSnapshot.archivedSessionIds),
    [workspaceSnapshot.archivedSessionIds],
  )
  // Pinned rows lead their account. The snapshot lists them most recently
  // pinned first, and that rank is what orders the pinned block: pinning writes
  // the Host's pin set and deliberately leaves the account's saved order alone,
  // so reading the order alone would make a pin look like a no-op.
  const pinned = useMemo(
    () => new Map<SessionId, number>(workspaceSnapshot.pinnedSessionIds.map((sessionId, rank) => [sessionId, rank])),
    [workspaceSnapshot.pinnedSessionIds],
  )

  const [groups, setGroups] = useState<WorkspaceGroup[] | undefined>(undefined)
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  // Explicit disclosure choices per node key. An absent key means "follow the
  // default": workspaces rest collapsed — except the one holding the current
  // Session — and groups rest open, which is what keeps the tree from opening
  // as a wall of session rows.
  const [expansion, setExpansion] = useState<ExpansionState>(loadExpansion)
  const [archivedFilter, setArchivedFilter] = useState<ArchivedFilter>(loadArchivedFilter)
  /** The workspace row being dragged and the target under the pointer. */
  const [workspaceDrag, setWorkspaceDrag] = useState<WorkspaceDragState | null>(null)
  const [menu, setMenu] = useState<OpenMenu | undefined>(undefined)
  const [dialog, setDialog] = useState<Dialog | undefined>(undefined)

  // Only one popup may be visible at a time. The Session menu belongs to the
  // shell's shared menu service, so track it to close the browser's own row or
  // view menu whenever any surface opens a Session menu (right-click included).
  useEffect(() => {
    if (sessionMenuOn !== null) setMenu(undefined)
  }, [sessionMenuOn])
  const [busy, setBusy] = useState(false)
  const [hostSaved, setHostSaved] = useState(true)
  const [saveFailed, setSaveFailed] = useState(false)
  /** Why the last write was refused, when the Host said. */
  const [saveError, setSaveError] = useState<string | undefined>(undefined)
  /** The search field focuses when the header magnifier opens it. */
  const searchInput = useRef<HTMLInputElement | null>(null)
  /**
   * The client's write chain: each save starts after the previous one settles.
   *
   * The Host serializes the writes it receives in arrival order, which is not the
   * order the operator made the edits: two POSTs racing each other can commit an
   * older document last, and a version-stamped document does not exist to reject
   * the stale one. Issuing one save at a time is what makes the stored document
   * the newest edit rather than whichever request won the race — and because the
   * answers then arrive in edit order, the last one is the state to show.
   */
  const writeTail = useRef<Promise<SaveOutcome>>(Promise.resolve({ ok: true }))
  /** Newest document, kept for the retry control after a refused save. */
  const lastDocument = useRef<WorkspaceGroup[] | undefined>(undefined)
  /**
   * Whether the stored document has arrived.
   *
   * A ref, not state, because `persist` must read it without changing identity:
   * an edit that lands before the load resolves would otherwise POST a document
   * built on an empty `currentGroups` and replace every stored group with it.
   */
  const loadedRef = useRef(false)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    let live = true
    void loadGroupDocument().then((doc) => {
      if (!live) return
      lastDocument.current = doc.groups
      // Set before the state update: the next event may already persist.
      loadedRef.current = true
      setGroups(doc.groups)
    })
    return () => { live = false }
  }, [])

  // The field stays mounted so its width/opacity can transition; focus follows
  // the open state instead of `autoFocus` (which only fires at mount).
  useEffect(() => {
    if (searchOpen) searchInput.current?.focus({ preventScroll: true })
  }, [searchOpen])

  // Row timestamps bucket against a slowly advancing clock, not per render.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [])

  const persist = useCallback((next: WorkspaceGroup[]) => {
    // An edit made while the document is still loading cannot be applied
    // safely: it would overwrite the stored groups it has not seen yet.
    if (!loadedRef.current) return
    lastDocument.current = next
    setGroups(next)
    setHostSaved(false)
    setSaveFailed(false)
    setSaveError(undefined)
    const run = writeTail.current.then(() => saveGroupDocument({ version: 1, groups: next }))
    writeTail.current = run
    // Only the newest queued save reports: an earlier answer says nothing about
    // the edit still waiting behind it, and clearing the indicator on it would
    // claim a write that has not happened yet.
    void run.then((result) => {
      if (writeTail.current !== run) return
      setHostSaved(result.ok)
      setSaveFailed(!result.ok)
      setSaveError(result.ok ? undefined : result.detail)
    })
  }, [])

  /** Re-send the newest document after the Host refused it. */
  const retrySave = useCallback(() => {
    const next = lastDocument.current
    if (next !== undefined) persist(next)
  }, [persist])

  /**
   * Drop members whose Workspace no longer exists.
   *
   * The tree drops them in memory and this effect does not write: it runs off a
   * snapshot the operator did not edit, and the Host copy is what a reload reads
   * back, so an automatic write here would race every deliberate edit. The stale
   * ids therefore stay in the stored document until the next edit, which
   * persists the list this effect has already pruned.
   */
  useEffect(() => {
    if (!workspaceReady || groups === undefined) return
    const known = new Set<string>(workspaces.map(workspace => workspace.workspaceId))
    setGroups((current) => {
      if (current === undefined) return current
      let changed = false
      const next = current.map((group) => {
        const kept = group.workspaceIds.filter(id => known.has(id))
        if (kept.length === group.workspaceIds.length) return group
        changed = true
        return { ...group, workspaceIds: kept }
      })
      return changed ? next : current
    })
    // The boolean, not `groups`: the document itself is read through the
    // functional update below, so an edit does not rerun this pruning.
  }, [workspaceReady, workspaces, groups !== undefined])

  const normalizedQuery = query.trim().toLowerCase()

  // One array for "the groups that exist right now": `undefined` distinguishes
  // "the document is still loading" from "the operator has no groups", and every
  // derivation below reads the latter.
  const currentGroups = useMemo<WorkspaceGroup[]>(() => groups ?? [], [groups])

  const groupedIds = useMemo(
    () => new Set(currentGroups.flatMap(group => group.workspaceIds)),
    [currentGroups],
  )
  const ungrouped = useMemo(
    () => workspaces.filter(workspace => !groupedIds.has(workspace.workspaceId)),
    [workspaces, groupedIds],
  )
  const workspaceById = useMemo(
    () => new Map<string, (typeof workspaces)[number]>(workspaces.map(workspace => [workspace.workspaceId, workspace])),
    [workspaces],
  )
  // Candidate destinations per Workspace, derived once so a workspace menu does
  // not rescan every group each time it opens.
  const destinationsByWorkspace = useMemo(() => {
    const out = new Map<string, WorkspaceGroup[]>()
    for (const workspace of workspaces) {
      out.set(
        workspace.workspaceId,
        currentGroups.filter(group => !group.workspaceIds.includes(workspace.workspaceId)),
      )
    }
    return out
  }, [currentGroups, workspaces])

  /**
   * Move one Workspace into a group, whichever group held it before.
   *
   * One pass over the document, so the destination and the source cannot both
   * claim the Workspace, and every candidate destination shares this one
   * implementation instead of rebuilding the document per submenu row.
   * @param workspaceId - the Workspace to move.
   * @param targetGroupId - the group that should list it.
   */
  const moveWorkspace = useCallback((workspaceId: string, targetGroupId: string): void => {
    persist(currentGroups.map(group => ({
      ...group,
      workspaceIds: [
        ...group.workspaceIds.filter(id => id !== workspaceId),
        ...(group.id === targetGroupId ? [workspaceId] : []),
      ],
    })))
  }, [currentGroups, persist])

  // The session the main view currently retains. A docked panel takes focus
  // away, so the active-folder tint drops while one is open; blank-row
  // visibility does not depend on that, or opening a panel would reshuffle the
  // tree.
  const main = useMemo(() => mainSessionId(list), [list])
  // Selection follows the row the shipped tree would highlight, not the raw
  // retained id: a side or subagent Session has no row, so its nearest visible
  // ancestor carries the selection.
  const rowSessionId = useMemo(() => currentRowSessionId(list), [list])
  const currentSessionId = panelActive ? undefined : rowSessionId
  const activeWorkspaceId = useMemo(() => {
    if (currentSessionId === undefined) return undefined
    return workspaces.find(workspace => workspace.sessionIds.includes(currentSessionId))?.workspaceId
  }, [currentSessionId, workspaces])

  /**
   * Whether one Session counts as running to its row and its group.
   *
   * The unified status is authoritative once it has an entry; otherwise the
   * summary's running flag stands in. A Session whose own turn is idle but whose
   * subagents still run is running too — the shipped browser counts that as
   * ongoing.
   */
  const isRunning = useCallback((sessionId: SessionId): boolean => {
    const status = statuses.get(sessionId)
    return (status?.running ?? list.byId[sessionId]?.running) === true
      || status?.pendingInteraction !== undefined
      || runningSubagentCount(list, sessionId, statuses) > 0
  }, [list, statuses])

  // Sessions no Workspace accounts for. The shipped browser trails them in its
  // own `Ungrouped` bucket, which disappears with the browser this entry
  // shadows: without a bucket of our own such a Session has no row anywhere,
  // even though it opens, runs and archives like any other.
  const unowned = useMemo(
    () => unownedSessionIds({
      list,
      workspaces,
      main,
      archived,
      pinned,
      query: normalizedQuery,
      archivedFilter,
      untitled: messages.untitled,
    }),
    [list, workspaces, main, archived, pinned, normalizedQuery, archivedFilter, messages.untitled],
  )

  /**
   * Whether the bucket has a row under any query and any archive filter.
   *
   * Liveness cannot read `unowned`: that derivation folds the search and the
   * archive filter in, so a typed query narrows it to nothing — and pruning on
   * that would throw away the operator's explicit fold choice for a bucket that
   * is still there. This asks the unfiltered question instead: does the catalog
   * hold a Session no Workspace owns at all? `show` hides no row the row rule
   * keeps, so it is the widest view the bucket can ever have.
   */
  const hasUnowned = useMemo(
    () => unownedSessionIds({
      list, workspaces, main, archived, pinned, query: '', archivedFilter: 'show',
    }).length > 0,
    [list, workspaces, main, archived, pinned],
  )

  /**
   * Whether the archived-only view holds an unowned row at all.
   *
   * `unowned` folds the search in, so it cannot answer that: a query matching
   * no archived row would read as "the archive is empty". This asks the same
   * derivation with the query cleared.
   */
  const unownedArchived = useMemo(
    () => unownedSessionIds({
      list, workspaces, main, archived, pinned, query: '', archivedFilter: 'only',
    }).length > 0,
    [list, workspaces, main, archived, pinned],
  )

  const persistExpansion = useCallback((next: ExpansionState) => {
    setExpansion(next)
    saveExpansion(next)
  }, [])

  // A stored disclosure choice outlives the node it describes, so a deleted group
  // or workspace would leave its key in the mirror forever. The tree only knows
  // the live keys once both snapshots have arrived — including the session
  // catalog, whose rows are what make the unowned bucket live at all.
  useEffect(() => {
    if (!workspaceReady || !sessionReady || groups === undefined) return
    const live = new Set<string>()
    for (const group of groups) live.add(`g:${group.id}`)
    for (const workspace of workspaces) live.add(`ws:${workspace.workspaceId}`)
    // The bucket's key lives as long as the bucket can hold a row, so a search
    // that happens to hide every one of them does not discard the operator's
    // choice; with no unowned Session at all the key is pruned like any other
    // key whose node is gone. Reading the catalog's own `ready` gate above is
    // what keeps an unarrived catalog from looking like that absence — and an
    // empty catalog that *is* ready still prunes.
    if (hasUnowned) live.add(UNOWNED_KEY)
    const next = pruneExpansion(expansion, live)
    if (next !== expansion) persistExpansion(next)
  }, [workspaceReady, sessionReady, groups, workspaces, hasUnowned, expansion, persistExpansion])

  const chooseArchivedFilter = useCallback((next: ArchivedFilter) => {
    setArchivedFilter(next)
    saveArchivedFilter(next)
  }, [])

  const setExpanded = (key: string, value: boolean): void => {
    persistExpansion({ ...expansion, [key]: value })
  }

  /**
   * Whether a node renders its children. A search forces everything open so
   * matches are reachable, and so does the archived-only filter, for the same
   * reason; otherwise an explicit choice wins and the fallback covers the
   * untouched default.
   */
  const isExpanded = (key: string, fallback: boolean): boolean => {
    if (normalizedQuery !== '' || archivedFilter === 'only') return true
    const explicit = expansion[key]
    return explicit === undefined ? fallback : explicit
  }

  /**
   * Apply one released workspace drop to the document.
   *
   * A drop on a collapsed group header opens that group: the row would
   * otherwise move somewhere the operator cannot see, which reads as a failed
   * drag. A drop on a row needs no reveal — the row is only reachable while its
   * group is open.
   * @param sourceId - the Workspace the drag started on.
   * @param drop - the target it was released over.
   */
  const commitWorkspaceDrop = (sourceId: string, drop: WorkspaceDrop): void => {
    const next = applyWorkspaceDrop(currentGroups, sourceId, drop)
    if (next === undefined) return
    persist(next)
    if (drop.kind === 'group' && expansion[`g:${drop.groupId}`] === false) {
      persistExpansion({ ...expansion, [`g:${drop.groupId}`]: true })
    }
  }

  /**
   * Resolve the drop target under the pointer and mark it.
   *
   * `dragover` fires repeatedly, so the state only changes when the target does.
   * An inert point clears the marker and refuses the drop; a target accepts it
   * so the browser allows the release.
   * @param event - the drag event.
   */
  const onWorkspaceDragOver = (event: React.DragEvent): void => {
    if (workspaceDrag === null) return
    const over = workspaceDropAt(event.target, event.clientY)
    if (over === undefined) {
      event.dataTransfer.dropEffect = 'none'
      setWorkspaceDrag(current => (current === null || current.over === null)
        ? current
        : { ...current, over: null })
      return
    }
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setWorkspaceDrag(current => (current === null || sameWorkspaceDrop(current.over, over))
      ? current
      : { ...current, over })
  }

  /**
   * Apply a released drop.
   *
   * Committing here, not on `dragend`, is what makes a cancelled drag — Escape,
   * or a release outside every target — a non-event: only a release the tree
   * resolved as a target reaches this handler.
   * @param event - the drop event.
   */
  const onWorkspaceDrop = (event: React.DragEvent): void => {
    if (workspaceDrag === null) return
    const drop = workspaceDropAt(event.target, event.clientY)
    if (drop === undefined) return
    event.preventDefault()
    const sourceId = workspaceDrag.workspaceId
    // The drop may move the source row under another group, which unmounts the
    // node the browser will dispatch `dragend` to; a detached node's event never
    // reaches React's delegated listener, so the preview is cleared here.
    dragPreview.clear()
    setWorkspaceDrag(null)
    commitWorkspaceDrop(sourceId, drop)
  }

  /** Whether the pointer currently targets this group's header or empty body. */
  const groupDropTarget = (groupId: string): boolean =>
    workspaceDrag?.over?.kind === 'group' && workspaceDrag.over.groupId === groupId

  /** The visible-session derivation input for one Workspace. */
  const selectFor = useCallback((workspace: SessionSelection['workspace']): SessionSelection => ({
    list,
    workspace,
    main,
    archived,
    pinned,
    query: normalizedQuery,
    archivedFilter,
    untitled: messages.untitled,
  }), [list, main, archived, pinned, normalizedQuery, archivedFilter, messages.untitled])

  // Every Workspace's visible rows, derived once per snapshot instead of once
  // per render site: the tree and the workspace search read this map.
  const visibleByWorkspace = useMemo(() => {
    const out = new Map<string, SessionId[]>()
    for (const workspace of workspaces) out.set(workspace.workspaceId, visibleSessionIds(selectFor(workspace)))
    return out
  }, [workspaces, selectFor])

  /**
   * The sessions a bulk archive may act on, per Workspace.
   *
   * Deliberately independent of the current search and archive filter, and of
   * row visibility: the confirmation counts exactly what the operation will
   * touch, including hidden side and subagent members.
   */
  const archiveTargetsByWorkspace = useMemo(() => {
    const out = new Map<string, SessionId[]>()
    for (const workspace of workspaces) {
      out.set(workspace.workspaceId, archiveTargetSessionIds({
        list,
        workspace,
        archived,
      }))
    }
    return out
  }, [workspaces, list, main, archived])

  /** The visible rows of one Workspace, already derived for this render. */
  const visibleOf = (workspaceId: string): SessionId[] => visibleByWorkspace.get(workspaceId) ?? []

  /** Every live member of one group, before the archived-only filter. */
  const groupMembers = (group: WorkspaceGroup) =>
    group.workspaceIds.map(id => workspaceById.get(id)).filter(member => member !== undefined)

  /** The members the current view lists: the archive filter drops empty ones. */
  const shownGroupMembers = (group: WorkspaceGroup) => {
    const all = groupMembers(group)
    return archivedFilter === 'only'
      ? all.filter(member => visibleOf(member.workspaceId).length > 0)
      : all
  }

  /** Whether a workspace row is expanded in the current view. */
  const workspaceOpen = (workspace: (typeof workspaces)[number]): boolean =>
    isExpanded(`ws:${workspace.workspaceId}`, workspace.workspaceId === activeWorkspaceId)

  /** The sessions a bulk archive may act on, already derived. */
  const archiveTargetsOf = (workspaceId: string): SessionId[] => archiveTargetsByWorkspace.get(workspaceId) ?? []

  // Whether any row would render at all. Only the archived-only filter needs it:
  // an install with nothing archived must say so once, rather than repeat the
  // same line under every Workspace. The unowned bucket is a row site too, or an
  // archive holding only unowned Sessions would read as empty.
  const hasVisibleContent = archivedFilter !== 'only'
    || unowned.length > 0
    || workspaces.some(workspace => visibleOf(workspace.workspaceId).length > 0)

  // Whether the archived-only view would have a row to show if the search were
  // cleared. Two traps live here: `visibleOf` folds the query in, so a query
  // that matches no archived row would read as "nothing is archived"; and
  // membership alone is not enough either, since a row the catalog does not
  // carry, or a spent blank, never renders. Asking the renderer's own predicate
  // keeps the empty state from contradicting the tree it sits in.
  const hasArchived = unownedArchived || workspaces.some(workspace =>
    workspace.sessionIds.some(sessionId =>
      sessionShown(list.byId[sessionId], sessionId, main, archived, 'only')))

  /**
   * Archive one Session, asking before anything running is stopped.
   *
   * The Host refuses to archive a Session with running work and reports what is
   * running. That refusal is the only case worth a second attempt, and the
   * attempt stops real work: it goes through the confirmation dialog, never
   * through a blind retry that would make a transient failure stop a turn.
   * @param sessionId - the Session to archive.
   */
  const archiveOne = (sessionId: SessionId): void => {
    void services.archiveSession(sessionId).catch((error) => {
      const activity = activeSessionRefusal(error)
      if (activity === undefined) {
        // Only batch archive keeps failures in a retry dialog. A single
        // Session failure with no active work remains a logged diagnostic.
        console.warn('workspace-organize: archive refused', sessionId, error)
        return
      }
      const row = list.byId[sessionId]
      // A refusal can arrive after the operator opened another dialog; keep
      // that newer dialog instead of replacing it with this older request.
      setDialog(current => current ?? {
        kind: 'archiveSession',
        sessionId,
        title: row?.title ?? row?.displayTitle ?? '',
        activity,
      })
    })
  }

  /**
   * Restore one Session from the archive.
   *
   * The same shape as {@link archiveOne} because the two verbs sit in the same
   * row and fail the same way: the Host can refuse either, and a rejection left
   * unhandled would surface as an unhandled rejection instead of a report.
   * @param sessionId - the Session to restore.
   */
  const restoreOne = (sessionId: SessionId): void => {
    void services.unarchiveSession(sessionId)
      .catch(error => console.warn('workspace-organize: restore refused', sessionId, error))
  }

  /**
   * Pin or unpin one Session.
   *
   * A refused pin leaves nothing else on screen to explain the silence — the
   * only visible effect is the row failing to move — so the rejection is
   * reported instead of dropped, the same reason the shipped strip raises a
   * notice for it. One body serves both halves of the toggle, so the service
   * path cannot drift between them.
   * @param sessionId - the Session to move in or out of the pin set.
   * @param next - whether to pin or unpin.
   */
  const togglePin = (sessionId: SessionId, next: boolean): void => {
    void (next ? services.pinSession(sessionId) : services.unpinSession(sessionId))
      .catch(error => console.warn('workspace-organize: pin toggle refused', sessionId, error))
  }

  /**
   * Open a row menu at a viewport point.
   *
   * The gesture is claimed on `contextmenu`, never on mousedown, so that it
   * composes with whatever else is installed instead of racing it: a
   * context-menu plugin that has already claimed the row stops the event during
   * the document capture phase, our handler never runs, and that plugin's menu
   * is the only one on screen. Opening on mousedown would step around that
   * arbitration and stack two menus on every right-click.
   * @param rowKey - row the menu belongs to.
   * @param spec - rows and actions, built from live state at open time.
   * @param at - client coordinates the card hangs from.
   * @param returnFocus - control that opened the card, for focus return.
   */
  const openMenu = (
    rowKey: string,
    spec: MenuSpec,
    at: { x: number; y: number },
    returnFocus?: HTMLElement,
  ): void => {
    // A right-click on a Workspace, group, or view control must replace an
    // already-open shared Session menu; otherwise the two portals stack.
    services.closeSessionMenu()
    setMenu({ rowKey, at, items: spec.items, actions: spec.actions, selectedId: spec.selectedId, returnFocus })
  }

  /** Right-click wiring for one row. */
  const menuProps = (rowKey: string, spec: () => MenuSpec) => ({
    onContextMenu: (event: React.MouseEvent): void => {
      event.preventDefault()
      // The row takes the keyboard while its menu is up, so the card's own
      // focus return lands back on the row it belongs to.
      const row = event.currentTarget as HTMLElement
      row.focus({ preventScroll: true })
      openMenu(rowKey, spec(), { x: event.clientX, y: event.clientY }, row)
    },
  })

  /** Anchor under a button rather than at the pointer. */
  const openMenuUnder = (rowKey: string, spec: MenuSpec, button: HTMLElement): void => {
    const rect = button.getBoundingClientRect()
    openMenu(rowKey, spec, { x: rect.left, y: rect.bottom + 4 }, button)
  }

  /**
   * One session row.
   * @param sessionId - the Session to render.
   * @param depth - indent level, in 16px steps.
   * @param level - `aria-level` of the row; sessions sit one step below the node
   * that lists them, which is a Workspace — or the unowned bucket.
   */
  const sessionRow = (sessionId: SessionId, depth: number, level = 3) => {
    const row = list.byId[sessionId]
    if (row === undefined) return null
    // The one visible blank is a placeholder, not a conversation: it shows the
    // localized New Session label instead of its directory-derived title, and it
    // carries no verbs — renaming, forking, or archiving it would all act on
    // content that does not exist yet.
    const isBlank = row.blank
    const isArchived = archived.has(sessionId)
    // The shipped row title: the durable title, or the localized Untitled label
    // — never the directory-derived `displayTitle` fallback.
    const title = isBlank ? messages.blankSession : row.title || messages.untitled
    const status = rowStatus(
      statuses,
      sessionId,
      messages,
      row.running,
      runningSubagentCount(list, sessionId, statuses),
    )
    const key = `s:${sessionId}`
    const isPinned = !isArchived && pinned.has(sessionId)
    // The row keeps its actions visible while the shared popup belongs to it,
    // the way the shipped row does; the popup itself is the shell's, so this is
    // the only state the row holds about it.
    const menuOpen = sessionMenuOn === sessionId
    const open = (): void => { if (!isArchived) services.openSession(sessionId) }
    const rename = (): void => setDialog({ kind: 'renameSession', sessionId, current: row.title ?? '' })
    // The captured target the shell's shared menu resolves. It is the same
    // shape the shipped row hands its trigger, which is what makes both
    // browsers offer one identical menu: pin, rename, fork, copy id, archive,
    // plus whatever another installed plugin contributes.
    const target: SessionMenuTarget = { sessionId, displayTitle: row.title ?? '' }
    /** Enter/Space on the row opens the Session; a child control keeps its own. */
    const rowKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
      if (event.target !== event.currentTarget) return
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      open()
    }
    return (
      <div
        key={key}
        className={`dwo-row dwo-session-row${isArchived ? ' archived' : ''}${menuOpen ? ' menu-open' : ''}`}
        // The shipped rows' DOM contract, so third-party integrations (row
        // menus, hit testing, automation) resolve this row the same way they
        // resolve the browser it replaces.
        role="treeitem"
        data-row-key={`session:${sessionId}`}
        aria-level={level}
        aria-selected={currentSessionId === sessionId}
        aria-description={isArchived ? messages.archivedNotOpenable : undefined}
        style={indent(depth)}
        tabIndex={0}
        onClick={open}
        onDoubleClick={isBlank ? undefined : rename}
        // A placeholder has no menu to offer, but its right-click is still
        // claimed so the platform menu never appears over the tree. Every other
        // row binds the shell's own trigger, which focuses the row and opens the
        // shared popup — the gesture therefore composes with any other menu
        // plugin instead of racing it.
        {...(isBlank
          ? { onKeyDown: rowKeyDown, onContextMenu: (event: React.MouseEvent) => event.preventDefault() }
          : contextMenu.getTriggerProps(
              { kind: 'session', value: target },
              { onKeyDown: rowKeyDown, onContextMenu: () => setMenu(undefined) },
            ))}
      >
        <span className="dwo-slot">
          {!isArchived && !isBlank && status.state !== 'idle' && (
            <>
              <StateDot state={status.state} />
              <span className="dwo-visually-hidden">{status.label}</span>
            </>
          )}
        </span>
        <span className="dwo-row-title">{title}</span>
        {!isBlank && (
          <span className="dwo-time" aria-hidden={status.trailing === undefined ? undefined : true}>
            {status.trailing ?? timeLabel(row.updatedAt, now, messages)}
          </span>
        )}
        {isPinned && (
          // Non-interactive, like the shipped marker: the row stays the only
          // action, and the pin is a fact about it rather than another control.
          <span className="dwo-pin" role="img" aria-label={messages.pinned} title={messages.pinned}>
            <IconPinFillRegular size={14} />
          </span>
        )}
        {!isBlank && (
          // Clicks inside the strip stay in the strip, so no button also opens
          // the row it belongs to.
          <span className="dwo-actions" onClick={(event) => { event.stopPropagation() }}>
            <Tooltip label={messages.sessionMenu} side="bottom" align="end" delayMs={500} portal>
              <button
                type="button"
                className="dwo-act-btn"
                aria-label={messages.sessionMenu}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                data-context-menu-trigger=""
                onClick={(event) => {
                  if (menuOpen) {
                    services.closeSessionMenu()
                    return
                  }
                  // The card hangs off the trigger the way the shipped button
                  // places it; its own dismissal is the shell's business.
                  const rect = event.currentTarget.getBoundingClientRect()
                  // Close this browser's own menu before the shared popup opens,
                  // so neither tree's portal can outlive the other's trigger.
                  setMenu(undefined)
                  services.openSessionMenu(target, { x: rect.left, y: rect.bottom + 4 })
                }}
              >
                <IconEllipsisOutlineRegular size={16} />
              </button>
            </Tooltip>
            <SessionRowActions
              sessionId={sessionId}
              archived={isArchived}
              pinned={isPinned}
              messages={messages}
              useSessionAccess={props.useSessionAccess}
              archive={() => archiveOne(sessionId)}
              restore={() => restoreOne(sessionId)}
              pin={() => togglePin(sessionId, true)}
              unpin={() => togglePin(sessionId, false)}
            />
          </span>
        )}
      </div>
    )
  }

  /**
   * One Workspace row, as a drag source and — while it belongs to a group — a
   * drop target.
   * @param workspace - the Workspace to render.
   * @param depth - indent level, in 16px steps.
   * @param groupId - the group listing it, or `undefined` when it is ungrouped.
   * @param access - the peer's workspace-access answers for this row.
   */
  const workspaceRow = (
    workspace: (typeof workspaces)[number],
    depth: number,
    groupId: string | undefined,
    access: WorkspacePermissions,
  ) => {
    const ids = visibleOf(workspace.workspaceId)
    const key = `ws:${workspace.workspaceId}`
    const label = workspaceLabel(workspace)
    // Workspaces start collapsed — only the one holding the current session
    // opens, which is the shipped browser's own resting shape.
    const isOpen = workspaceOpen(workspace)
    const dragging = workspaceDrag?.workspaceId === workspace.workspaceId
    // Only another grouped row is an insert target, and only while its group
    // owns the pointer: marks the source's own row are meaningless.
    const marker = groupId !== undefined && !dragging
      && workspaceDrag?.over?.kind === 'row'
      && workspaceDrag.over.groupId === groupId
      && workspaceDrag.over.workspaceId === workspace.workspaceId
      ? workspaceDrag.over.half
      : undefined
    const others = destinationsByWorkspace.get(workspace.workspaceId) ?? []
    // Only a grouped Workspace can leave a group. Offering the entry on an
    // ungrouped row would name an operation that cannot change anything: the
    // Workspace is in no group to be removed from.
    const grouped = groupedIds.has(workspace.workspaceId)
    const spec = (): MenuSpec => {
      const archiveTargets = archiveTargetsOf(workspace.workspaceId)
      const archiveRunning = archiveTargets.filter(isRunning)
      const stopScopes = Object.fromEntries(archiveRunning.map(sessionId => [
        sessionId,
        disclosedActivityKinds(list, statuses, sessionId),
      ]))
      const items: MenuItem[] = []
      if (access.edit) {
        items.push({ id: 'edit', label: messages.editWorkspace, icon: <IconEditOutlineRegular /> })
      }
      if (access.create) {
        items.push({ id: 'newSession', label: messages.newSession, icon: <IconProjectAddOutlineRegular /> })
      }
      if (access.archiveAll) {
        items.push({
          id: 'archiveSessions',
          label: messages.archiveWorkspace,
          icon: <IconArchiveOutlineRegular />,
          disabled: archiveTargets.length === 0,
        })
      }
      if (others.length > 0) {
        items.push({
          id: 'move',
          label: messages.moveToGroup,
          icon: <IconFolderOpenRegular />,
          submenu: others.map(group => ({ id: `move:${group.id}`, label: group.name })),
        })
      }
      if (grouped) {
        items.push({ id: 'remove', label: messages.removeFromGroup, icon: <IconFolderOpenOutlineRegular /> })
      }
      if (access.remove) {
        items.push({ id: 'delete', label: messages.deleteWorkspace, icon: <IconTrashOutlineRegular />, danger: true })
      }
      const actions: Record<string, () => void> = {}
      if (access.edit) {
        actions.edit = () => services.editWorkspace(workspace.workspaceId)
      }
      if (access.create) {
        actions.newSession = () => services.startSession(workspace.workspaceId)
      }
      if (access.archiveAll) {
        actions.archiveSessions = () => setDialog({
          kind: 'archiveWorkspace',
          workspaceId: workspace.workspaceId,
          targets: archiveTargets,
          running: archiveRunning.length,
          stopScopes,
        })
      }
      actions.remove = () => persist(currentGroups.map(group => ({
        ...group,
        workspaceIds: group.workspaceIds.filter(id => id !== workspace.workspaceId),
      })))
      if (access.remove) {
        actions.delete = () => setDialog({ kind: 'deleteWorkspace', workspaceId: workspace.workspaceId })
      }
      // One entry per candidate group, addressed by the submenu row id.
      for (const target of others) {
        actions[`move:${target.id}`] = () => moveWorkspace(workspace.workspaceId, target.id)
      }
      return { items, actions }
    }
    return (
      <div key={workspace.workspaceId} className="dwo-ws-node">
        <div
          className={`dwo-row dwo-ws-row${menu?.rowKey === key ? ' menu-open' : ''}`
            + `${dragging ? ' dragging' : ''}${marker === undefined ? '' : ` drop-${marker}`}`}
          role="treeitem"
          data-row-key={`workspace:${workspace.workspaceId}`}
          // A grouped row is both a drag source and an insert target; the group
          // header it hangs under is the append target. The ungrouped list has
          // no stored order, so its rows are sources only.
          data-drop-group={groupId}
          data-drop-workspace={groupId === undefined ? undefined : workspace.workspaceId}
          aria-level={2}
          aria-expanded={isOpen}
          style={indent(depth)}
          tabIndex={0}
          draggable
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = 'move'
            event.dataTransfer.setData('text/plain', workspace.workspaceId)
            dragPreview.start(event)
            setWorkspaceDrag({ workspaceId: workspace.workspaceId, over: null })
          }}
          onDragEnd={() => {
            dragPreview.clear()
            setWorkspaceDrag(null)
          }}
          onClick={() => setExpanded(key, !isOpen)}
          onKeyDown={(event) => {
            // A child button owns its own Enter/Space.
            if (event.target !== event.currentTarget) return
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            setExpanded(key, !isOpen)
          }}
          {...menuProps(key, spec)}
        >
          <span className={`dwo-slot dwo-folder${activeWorkspaceId === workspace.workspaceId ? ' active' : ''}`}>
            {isOpen ? <IconFolderOpenRegular size={16} /> : <IconFolderCloseRegular size={16} />}
          </span>
          <span className="dwo-slot dwo-chev">
            <span className={`dwo-arrow${isOpen ? ' open' : ''}`}><IconTriangleRightFillRegular size={14} /></span>
          </span>
          <span className="dwo-text">
            <span className="dwo-row-title">{label}</span>
          </span>
          <span className="dwo-actions">
            <Tooltip label={messages.workspaceMenu} side="bottom" align="end" delayMs={500} portal>
              <button
                type="button"
                className="dwo-act-btn"
                aria-label={messages.workspaceMenu}
                onClick={(event) => {
                  event.stopPropagation()
                  openMenuUnder(key, spec(), event.currentTarget)
                }}
              >
                <IconEllipsisOutlineRegular size={16} />
              </button>
            </Tooltip>
            {access.create && (
              <Tooltip label={messages.newSession} side="bottom" align="end" delayMs={500} portal>
                <button
                  type="button"
                  className="dwo-act-btn"
                  aria-label={messages.newSession}
                  onClick={(event) => {
                    event.stopPropagation()
                    services.startSession(workspace.workspaceId)
                  }}
                >
                  <IconNewChatOutlineRegular size={14} />
                </button>
              </Tooltip>
            )}
          </span>
        </div>
        {isOpen && (
          <div className="dwo-ws-sessions">
            {ids.length === 0
              ? (
                  <div className="dwo-empty" style={{ marginLeft: (depth + 1) * 16 }}>
                    {normalizedQuery === '' ? messages.noSessions : messages.noMatches}
                  </div>
                )
              : ids.map(id => sessionRow(id, depth + 1))}
          </div>
        )}
      </div>
    )
  }

  const groupNode = (group: WorkspaceGroup, depth: number) => {
    const key = `g:${group.id}`
    // Groups hold no sessions of their own, so they rest open: the noise a wall
    // of identical session rows caused came from workspaces, not here.
    const isOpen = isExpanded(key, true)
    const allMembers = groupMembers(group)
    // The archived-only view drops Workspaces with no archived row, as the
    // shipped browser does. Membership and the group operations still read the
    // unfiltered list: the filter changes what is shown, never what a group
    // holds.
    const members = shownGroupMembers(group)
    // The count and the confirmation use the same derivation as the operation
    // itself, so the number promised is the number archived.
    const archiveTargets = allMembers.flatMap(member => archiveTargetsOf(member.workspaceId))
    const stopIds = archiveTargets.filter(isRunning)
    const stopScopes = Object.fromEntries(stopIds.map(sessionId => [
      sessionId,
      disclosedActivityKinds(list, statuses, sessionId),
    ]))
    const { running, pending } = groupRollUp(allMembers, list, statuses, archived)
    const state = pending > 0 ? 'warning' : running > 0 ? 'ongoing' : undefined
    const summary = [`${allMembers.length} ${messages.unitWorkspaces}`]
    if (running > 0) summary.push(`${running} ${messages.unitRunning}`)
    const rollUpTitle = [
      `${allMembers.length} ${messages.unitWorkspaces}`,
      ...(running > 0 ? [`${running} ${messages.unitRunning}`] : []),
      ...(pending > 0 ? [`${pending} ${messages.unitPending}`] : []),
    ].join(' · ')
    const spec = (): MenuSpec => {
      const canArchive = archiveTargets.every(sessionId =>
        services.canAccessSession(sessionId, 'workspace/archiveSession'))
      const canDelete = allMembers.every(member =>
        services.canAccessWorkspace(member.workspaceId, 'workspace/delete'))
      const items: MenuItem[] = [
        { id: 'rename', label: messages.renameGroup, icon: <IconEditOutlineRegular /> },
      ]
      if (canArchive) {
        items.push({ id: 'archive', label: messages.archiveGroup, icon: <IconArchiveOutlineRegular /> })
      }
      items.push({ id: 'newGroup', label: messages.newGroup, icon: <IconProjectAddOutlineRegular /> })
      if (canDelete) {
        items.push({
          id: 'deleteWorkspaces',
          label: messages.deleteGroupWorkspaces,
          icon: <IconTrashOutlineRegular />,
          danger: true,
        })
      }
      items.push({ id: 'ungroup', label: messages.ungroup, icon: <IconFolderOpenOutlineRegular />, danger: true })
      const actions: Record<string, () => void> = {
        rename: () => setDialog({ kind: 'renameGroup', groupId: group.id, current: group.name }),
        newGroup: () => setDialog({ kind: 'createGroup' }),
        ungroup: () => persist(currentGroups.filter(current => current.id !== group.id)),
      }
      if (canArchive) {
        actions.archive = () => setDialog({
          kind: 'archiveGroup',
          groupId: group.id,
          targets: archiveTargets,
          running: stopIds.length,
          stopScopes,
        })
      }
      if (canDelete) {
        actions.deleteWorkspaces = () => setDialog({
          kind: 'deleteGroupWorkspaces',
          groupId: group.id,
          workspaceIds: allMembers.map(member => member.workspaceId),
        })
      }
      return { items, actions }
    }
    return (
      <div key={group.id} className="dwo-group-node">
        <div
          className={`dwo-row dwo-group-row${menu?.rowKey === key ? ' menu-open' : ''}`
            + `${groupDropTarget(group.id) ? ' drop-into' : ''}`}
          role="treeitem"
          data-row-key={`group:${group.id}`}
          // Dropping on a group header appends the row to that group, which is
          // also how a workspace already in it moves to the end.
          data-drop-group={group.id}
          aria-level={1}
          aria-expanded={isOpen}
          style={indent(depth)}
          tabIndex={0}
          onClick={() => setExpanded(key, !isOpen)}
          onKeyDown={(event) => {
            // A child button owns its own Enter/Space.
            if (event.target !== event.currentTarget) return
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            setExpanded(key, !isOpen)
          }}
          {...menuProps(key, spec)}
        >
          <span className="dwo-slot dwo-chev">
            <span className={`dwo-arrow${isOpen ? ' open' : ''}`}><IconTriangleRightFillRegular size={14} /></span>
          </span>
          <span className="dwo-text">
            <span className="dwo-row-title dwo-group-title">{group.name}</span>
          </span>
          <span className="dwo-count" title={rollUpTitle}>
            {state === undefined ? null : <StateDot state={state} size={10} />}
            <span>{summary.join(' · ')}</span>
          </span>
          <span className="dwo-actions">
            <Tooltip label={messages.groupMenu} side="bottom" align="end" delayMs={500} portal>
              <button
                type="button"
                className="dwo-act-btn"
                aria-label={messages.groupMenu}
                onClick={(event) => {
                  event.stopPropagation()
                  openMenuUnder(key, spec(), event.currentTarget)
                }}
              >
                <IconEllipsisOutlineRegular size={16} />
              </button>
            </Tooltip>
          </span>
        </div>
        {isOpen && (
          <div>
            {members.length === 0
              ? (
                  <div
                    className={`dwo-empty${groupDropTarget(group.id) ? ' drop-into' : ''}`}
                    // The copy invites a drag; the hint is where the pointer
                    // naturally lands when the group has no rows of its own.
                    data-drop-group={group.id}
                    style={{ marginLeft: (depth + 1) * 16 }}
                  >
                    {messages.emptyGroup}
                  </div>
                )
              : members.map(member => (
                <WorkspaceAccessGate
                  key={member.workspaceId}
                  workspaceId={member.workspaceId}
                  useWorkspaceAccess={props.useWorkspaceAccess}
                >
                  {access => workspaceRow(member, depth + 1, group.id, access)}
                </WorkspaceAccessGate>
              ))}
          </div>
        )}
      </div>
    )
  }

  /**
   * The bucket holding Sessions no Workspace accounts for.
   *
   * It rests open. A folded bucket would hide exactly the rows it exists to
   * reveal, and there is no Workspace row above it to open first — the operator
   * has nothing to click but this header — so the disclosure only ever closes
   * it on purpose. Search and the archived-only filter force it open like every
   * other node.
   * @param ids - the bucket's visible rows, already in render order.
   * @returns the bucket node, or nothing when it holds no row.
   */
  const unownedNode = (ids: readonly SessionId[]) => {
    if (ids.length === 0) return null
    const isOpen = isExpanded(UNOWNED_KEY, true)
    return (
      <div key={UNOWNED_KEY} className="dwo-group-node">
        <div
          className="dwo-row dwo-group-row"
          role="treeitem"
          data-row-key="unowned"
          aria-level={1}
          aria-expanded={isOpen}
          style={indent(0)}
          tabIndex={0}
          onClick={() => setExpanded(UNOWNED_KEY, !isOpen)}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            setExpanded(UNOWNED_KEY, !isOpen)
          }}
          // The bucket offers no menu, but its right-click is still claimed so
          // the platform menu never appears over the tree — the same contract
          // every other row of this browser follows.
          onContextMenu={(event: React.MouseEvent) => event.preventDefault()}
        >
          <span className="dwo-slot dwo-chev">
            <span className={`dwo-arrow${isOpen ? ' open' : ''}`}><IconTriangleRightFillRegular size={14} /></span>
          </span>
          <span className="dwo-text">
            <span className="dwo-row-title dwo-group-title">{messages.ungroupedSessions}</span>
          </span>
          <span className="dwo-count">{`${ids.length} ${messages.unitSessions}`}</span>
        </div>
        {isOpen && (
          <div className="dwo-ws-sessions">
            {ids.map(id => sessionRow(id, 1, 2))}
          </div>
        )}
      </div>
    )
  }

  /**
   * Describe one Session whose archive call failed for a reason other than a
   * known running-work refusal.
   * @param sessionId - the Session that failed.
   * @param error - the rejection from the archive call.
   * @param title - the title the dialog already showed, when it had one.
   * @returns the retry row for the next dialog.
   */
  const archiveFailureOf = (
    sessionId: SessionId,
    error: unknown,
    title = '',
  ): ArchiveFailure => {
    const row = list.byId[sessionId]
    return {
      sessionId,
      title: title || row?.title || row?.displayTitle || '',
      message: error instanceof Error ? error.message : String(error),
    }
  }

  /**
   * Archive the sessions a confirmation counted.
   *
   * The target list is frozen when the dialog opens, so a session that appears
   * or disappears while the dialog is up cannot change what the operator
   * confirmed. That confirmation covers only the activity families in
   * `stopScopes` — the running state the dialog showed at open. A Host activity
   * outside them is listed for a fresh confirmation before `stopActivity` is
   * sent; other failures stay in the retry dialog too.
   * @param targets - the sessions the confirmation counted.
   * @param stopScopes - activity families already shown as running per target.
   */
  const confirmArchiveTargets = async (
    targets: readonly SessionId[],
    stopScopes: Readonly<Record<string, readonly string[]>>,
  ): Promise<void> => {
    const refused: ArchiveRefusedSession[] = []
    const failures: ArchiveFailure[] = []
    setBusy(true)
    try {
      for (const sessionId of targets) {
        try {
          await services.archiveSession(sessionId)
        } catch (error) {
          const activity = activeSessionRefusal(error)
          if (activity === undefined) {
            failures.push(archiveFailureOf(sessionId, error))
            continue
          }
          const allowedKinds = stopScopes[sessionId]
          if (allowedKinds === undefined || activity.length === 0
            || activity.some(part => !allowedKinds.includes(part.kind))) {
            const row = list.byId[sessionId]
            refused.push({
              sessionId,
              title: row?.title || row?.displayTitle || '',
              activity,
            })
            continue
          }
          try {
            await services.archiveSession(sessionId, { stopActivity: true })
          } catch (retryError) {
            const nextActivity = activeSessionRefusal(retryError)
            if (nextActivity !== undefined) {
              const row = list.byId[sessionId]
              refused.push({
                sessionId,
                title: row?.title || row?.displayTitle || '',
                activity: nextActivity,
              })
            } else {
              failures.push(archiveFailureOf(sessionId, retryError))
            }
          }
        }
      }
    } finally {
      setBusy(false)
      // A Session that began running after the dialog opened, or one with a
      // background job or reminder the client status does not count, must get
      // a fresh confirmation. The operator has not agreed to stop that work.
      setDialog(refused.length === 0 && failures.length === 0
        ? undefined
        : { kind: 'archiveRefused', items: refused, failures })
    }
  }

  /**
   * Apply the operator's second confirmation for Sessions the Host refused to
   * archive while active work was still running. Every listed Session was
   * shown with its reported activity before this point.
   * @param items - the refused Sessions and the work that will be stopped.
   * @param failures - Sessions that failed for another reason and only need a
   *   retry. Retrying never carries an earlier stop approval: the ordinary
   *   archive call reports any new running work for a fresh confirmation.
   */
  const confirmArchiveRefused = async (
    items: readonly ArchiveRefusedSession[],
    failures: readonly ArchiveFailure[],
  ): Promise<void> => {
    const nextRefused: ArchiveRefusedSession[] = []
    const nextFailures: ArchiveFailure[] = []
    setBusy(true)
    try {
      for (const item of items) {
        try {
          // Probe without stopping first: another activity family may have
          // appeared since the dialog listed this Session.
          await services.archiveSession(item.sessionId)
        } catch (error) {
          const activity = activeSessionRefusal(error)
          if (activity === undefined) {
            nextFailures.push(archiveFailureOf(item.sessionId, error, item.title))
            continue
          }
          const shown = new Set(item.activity.map(part => part.kind))
          const needsConfirm = activity.length === 0
            ? item.activity.length > 0
            : activity.some(part => !shown.has(part.kind))
          if (needsConfirm) {
            nextRefused.push({ ...item, activity })
            continue
          }
          try {
            await services.archiveSession(item.sessionId, { stopActivity: true })
          } catch (stopError) {
            const nextActivity = activeSessionRefusal(stopError)
            if (nextActivity !== undefined) {
              nextRefused.push({ ...item, activity: nextActivity })
            } else {
              nextFailures.push(archiveFailureOf(item.sessionId, stopError, item.title))
            }
          }
        }
      }
      for (const failure of failures) {
        try {
          // Never reuse an earlier stop approval: the previous work may have
          // finished and new work may have started since that confirmation.
          await services.archiveSession(failure.sessionId)
        } catch (error) {
          const activity = activeSessionRefusal(error)
          if (activity !== undefined) {
            nextRefused.push({
              sessionId: failure.sessionId,
              title: failure.title,
              activity,
            })
          } else {
            nextFailures.push({
              ...failure,
              message: error instanceof Error ? error.message : String(error),
            })
          }
        }
      }
    } finally {
      setBusy(false)
      setDialog(nextRefused.length === 0 && nextFailures.length === 0
        ? undefined
        : { kind: 'archiveRefused', items: nextRefused, failures: nextFailures })
    }
  }

  /**
   * Delete exactly the Workspaces the confirmation counted.
   * @param groupId - group removed from the document once the deletes settle.
   * @param workspaceIds - Workspace ids frozen at open time.
   */
  const confirmDeleteGroupWorkspaces = async (
    groupId: string,
    workspaceIds: readonly string[],
  ): Promise<void> => {
    const failed: string[] = []
    setBusy(true)
    try {
      for (const workspaceId of workspaceIds) {
        try {
          await services.deleteWorkspace(asWorkspaceId(workspaceId))
        } catch (error) {
          failed.push(workspaceId)
          console.warn('workspace-organize: delete failed', workspaceId, error)
        }
      }
    } finally {
      setBusy(false)
    }
    if (failed.length === 0) {
      persist(currentGroups.filter(candidate => candidate.id !== groupId))
      setDialog(undefined)
      return
    }
    // A failed member stays in its group instead of silently becoming
    // ungrouped. Successful deletions leave the document, and the dialog keeps
    // only the failed members so a retry cannot repeat the whole batch.
    persist(currentGroups.map(group => (group.id === groupId
      ? { ...group, workspaceIds: group.workspaceIds.filter(id => failed.includes(id)) }
      : group)))
    setDialog(current => (current !== undefined
      && current.kind === 'deleteGroupWorkspaces'
      && current.groupId === groupId
      ? { ...current, workspaceIds: failed }
      : current))
    throw new Error(messages.deleteGroupFailed(failed.length))
  }

  /** Apply the dialog the operator confirmed. */
  async function submitDialog(current: Dialog, name: string): Promise<void> {
    switch (current.kind) {
      case 'createGroup':
      case 'renameGroup': {
        const trimmed = name.trim()
        if (trimmed !== '') {
          if (current.kind === 'createGroup') persist([...currentGroups, { id: newGroupId(), name: trimmed, workspaceIds: [] }])
          else persist(currentGroups.map(group => (group.id === current.groupId ? { ...group, name: trimmed } : group)))
        }
        setDialog(undefined)
        return
      }
      case 'renameSession': {
        const trimmed = name.trim()
        if (trimmed !== '') {
          await services.renameSession(current.sessionId, trimmed)
            .catch(error => console.warn('workspace-organize: session rename failed', error))
        }
        setDialog(undefined)
        return
      }
      case 'archiveGroup':
        await confirmArchiveTargets(current.targets, current.stopScopes)
        return
      case 'archiveWorkspace':
        await confirmArchiveTargets(current.targets, current.stopScopes)
        return
      case 'deleteGroupWorkspaces':
        await confirmDeleteGroupWorkspaces(current.groupId, current.workspaceIds)
        return
      case 'archiveSession':
        await services.archiveSession(current.sessionId, { stopActivity: true })
        setDialog(undefined)
        return
      case 'archiveRefused':
        await confirmArchiveRefused(current.items, current.failures)
        return
      case 'confirmInstallationDirectory':
        await adoptWorkspace(current.path, true)
        setDialog(undefined)
        return
      case 'deleteWorkspace': {
        await services.deleteWorkspace(current.workspaceId)
        setDialog(undefined)
        return
      }
    }
  }
  /**
   * Adopt a picked directory and open its Session. DSH 0.4.1 may withhold a
   * directory inside the application installation directory; that refusal
   * opens a confirmation, and only its acceptance retries with the flag.
   * @param path - the picked directory.
   * @param accepted - whether the operator already accepted that location.
   */
  const adoptWorkspace = async (path: string, accepted = false): Promise<void> => {
    try {
      const workspace = await services.createWorkspace(
        accepted ? { path, acceptInstallationDirectory: true } : { path },
      )
      // The shipped flow opens its Session; leaving the operator on an empty
      // new Workspace row is not the same action.
      services.startSession(workspace.workspaceId)
    } catch (error) {
      const refusedPath = installationDirectoryRefusal(error)
      if (refusedPath !== undefined && !accepted) {
        setDialog({ kind: 'confirmInstallationDirectory', path: refusedPath || path })
        return
      }
      throw error
    }
  }

  const addWorkspace = (): void => {
    void services.pickDirectory().then((path) => {
      if (path === null || path === '') return undefined
      return adoptWorkspace(path)
    }).catch(error => console.warn('workspace-organize: add workspace failed', error))
  }

  /** Pin every node open or shut, overwriting earlier per-node choices. */
  const setAllExpanded = (value: boolean): void => {
    const next: Record<string, boolean> = {}
    for (const group of groups ?? []) next[`g:${group.id}`] = value
    for (const workspace of workspaces) next[`ws:${workspace.workspaceId}`] = value
    // The bucket is folded like any other node whenever it can hold a row, even
    // while the current search hides every one of them.
    if (hasUnowned) next[UNOWNED_KEY] = value
    persistExpansion(next)
  }

  const viewMenu: MenuSpec = {
    items: [
      // Nothing may be persisted before the stored document arrives.
      { id: 'newGroup', label: messages.newGroup, icon: <IconProjectAddOutlineRegular />, disabled: groups === undefined },
      { id: 'expandAll', label: messages.expandAll, icon: <IconChevronsUpDownOutlineRegular /> },
      { id: 'collapseAll', label: messages.collapseAll, icon: <IconChevronsUpDownOutlineRegular /> },
      { type: 'separator', id: 'archived-separator' },
      { id: 'hideArchived', label: messages.hideArchived },
      { id: 'showArchived', label: messages.showArchived },
      { id: 'onlyArchived', label: messages.onlyArchived },
    ],
    actions: {
      newGroup: () => setDialog({ kind: 'createGroup' }),
      expandAll: () => setAllExpanded(true),
      collapseAll: () => setAllExpanded(false),
      hideArchived: () => chooseArchivedFilter('default'),
      showArchived: () => chooseArchivedFilter('show'),
      onlyArchived: () => chooseArchivedFilter('only'),
    },
    selectedId: archivedFilter === 'default'
      ? 'hideArchived'
      : archivedFilter === 'show' ? 'showArchived' : 'onlyArchived',
  }

  const pendingLoad = groups === undefined || !workspaceReady

  // The archived-only view lists the archive, not the whole tree: a Workspace
  // with no archived row is dropped, exactly as the shipped browser drops it.
  const onlyArchived = archivedFilter === 'only'
  const listedGroups = onlyArchived
    ? currentGroups.filter(group => group.workspaceIds.some(id => visibleOf(id).length > 0))
    : currentGroups
  const listedUngrouped = onlyArchived
    ? ungrouped.filter(workspace => visibleOf(workspace.workspaceId).length > 0)
    : ungrouped

  /**
   * The rail is the sidebar's folded state: two icon controls that ask the shell
   * to expand, and no tree. Rendering the browser here would put the whole tree
   * in a 56px column.
   */
  if (!wide) {
    return (
      <div className="dwo-browse rail">
        <style>{STYLES}</style>
        <div className="dwo-header">
          <Tooltip label={messages.addWorkspace} side="bottom" align="end" delayMs={500} portal>
            <button
              type="button"
              className="dwo-icon-btn"
              aria-label={messages.addWorkspace}
              onClick={() => {
                expandSidebar()
                addWorkspace()
              }}
            >
              <IconProjectAddOutlineRegular size={18} />
            </button>
          </Tooltip>
        </div>
        <div className="dwo-rail-search">
          <Tooltip label={messages.search} side="bottom" align="end" delayMs={500} portal>
            <button
              type="button"
              className="dwo-icon-btn dwo-search-btn"
              aria-label={messages.search}
              onClick={() => {
                expandSidebar()
                setSearchOpen(true)
              }}
            >
              <IconSearchOutlineRegular size={18} />
            </button>
          </Tooltip>
        </div>
      </div>
    )
  }

  // Keys of every row the tree renders, in DOM order. `AnimatedRows` matches
  // them to the rows' `data-row-key`, so membership animations and the tree
  // cannot disagree about which rows are on screen.
  const rowKeys: string[] = []
  for (const group of listedGroups) {
    rowKeys.push(`group:${group.id}`)
    if (!isExpanded(`g:${group.id}`, true)) continue
    for (const member of shownGroupMembers(group)) {
      rowKeys.push(`workspace:${member.workspaceId}`)
      if (!workspaceOpen(member)) continue
      for (const id of visibleOf(member.workspaceId)) rowKeys.push(`session:${id}`)
    }
  }
  for (const workspace of listedUngrouped) {
    rowKeys.push(`workspace:${workspace.workspaceId}`)
    if (!workspaceOpen(workspace)) continue
    for (const id of visibleOf(workspace.workspaceId)) rowKeys.push(`session:${id}`)
  }
  if (unowned.length > 0) {
    rowKeys.push('unowned')
    if (isExpanded(UNOWNED_KEY, true)) for (const id of unowned) rowKeys.push(`session:${id}`)
  }
  // View changes replace the list rather than animating across it.
  const animationResetKey = `${archivedFilter}/${normalizedQuery}`

  return (
    <div className="dwo-browse" onDragOver={onWorkspaceDragOver} onDrop={onWorkspaceDrop}>
      <style>{STYLES}</style>
      <div className="dwo-header">
        <span className={`dwo-head-label${searchOpen ? ' hidden' : ''}`}>{messages.organizeTitle}</span>
        <div className={`dwo-search-slot${searchOpen ? ' open' : ''}`}>
          <div
            className={`dwo-search${searchOpen ? ' open' : ''}`}
            onClick={() => {
              setSearchOpen(true)
              searchInput.current?.focus({ preventScroll: true })
            }}
          >
            <Tooltip label={messages.search} side="bottom" align="end" delayMs={500} portal>
              <button
                type="button"
                className="dwo-icon-btn dwo-search-btn"
                aria-label={messages.search}
                aria-expanded={searchOpen}
                onClick={(event) => {
                  event.stopPropagation()
                  setSearchOpen(true)
                  searchInput.current?.focus({ preventScroll: true })
                }}
              >
                <IconSearchOutlineRegular size={searchOpen ? 11 : 14} />
              </button>
            </Tooltip>
            <input
              ref={searchInput}
              className="dwo-search-input"
              tabIndex={searchOpen ? 0 : -1}
              placeholder={messages.search}
              value={query}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setSearchOpen(false)
                  setQuery('')
                }
              }}
            />
            {searchOpen && (
              <Tooltip label={messages.closeSearch} side="bottom" align="end" delayMs={500} portal>
                <button
                  type="button"
                  className="dwo-search-clear"
                  aria-label={messages.closeSearch}
                  onClick={(event) => {
                    event.stopPropagation()
                    setSearchOpen(false)
                    setQuery('')
                  }}
                >
                  <IconCloseFillRegular size={12} />
                </button>
              </Tooltip>
            )}
          </div>
        </div>
        <div className={`dwo-head-actions${searchOpen ? ' hidden' : ''}`}>
          <Tooltip label={messages.viewOptions} side="bottom" align="end" delayMs={500} portal>
            <button
              type="button"
              className="dwo-icon-btn"
              aria-label={messages.viewOptions}
              onClick={(event) => {
                event.stopPropagation()
                openMenuUnder('view', viewMenu, event.currentTarget)
              }}
            >
              <IconSlidersTwoOutlineRegular size={16} />
            </button>
          </Tooltip>
          <Tooltip label={messages.addWorkspace} side="bottom" align="end" delayMs={500} portal>
            <button
              type="button"
              className="dwo-icon-btn"
              aria-label={messages.addWorkspace}
              onClick={addWorkspace}
            >
              <IconProjectAddOutlineRegular size={16} />
            </button>
          </Tooltip>
          {!hostSaved && !saveFailed && <span className="dwo-saving" title={messages.savePending}>…</span>}
          {saveFailed && (
            <Tooltip
              label={saveError === undefined ? messages.saveFailed : `${messages.saveFailed} ${saveError}`}
              side="bottom"
              align="end"
              delayMs={500}
              portal
            >
              <button
                type="button"
                className="dwo-icon-btn dwo-save-failed"
                aria-label={messages.retrySave}
                onClick={retrySave}
              >
                !
              </button>
            </Tooltip>
          )}
        </div>
      </div>
      {pendingLoad
        ? <div className="dwo-empty">{messages.loading}</div>
        : archivedFilter === 'only' && !hasVisibleContent
          ? (
              <div className="dwo-tree-body">
                <AnimatedRows
                  className="dwo-list"
                  role="tree"
                  label={messages.organizeTitle}
                  rowKeys={[]}
                  ready={sessionReady}
                  resetKey={animationResetKey}
                >
                  <div className="dwo-empty">
                    {/* An empty archive and a query that misses are different
                        facts, and the row below has to name the right one. */}
                    {hasArchived ? messages.noMatches : messages.archivedOnlyEmpty}
                    {!hasArchived && (
                      <>
                        {' '}
                        {/* The way back is the shipped browser's "view other
                            sessions": an ordinary view. With an empty archive
                            `default` and `show` render the same rows, so there
                            is nothing for `show` to add. */}
                        <button
                          type="button"
                          className="dwo-empty-link"
                          onClick={() => chooseArchivedFilter('default')}
                        >
                          {messages.viewOtherSessions}
                        </button>
                      </>
                    )}
                  </div>
                </AnimatedRows>
                <span className="dwo-fade" aria-hidden="true" />
              </div>
            )
          : (
              <div className="dwo-tree-body">
                <AnimatedRows
                  className="dwo-list"
                  role="tree"
                  label={messages.organizeTitle}
                  rowKeys={rowKeys}
                  ready={sessionReady}
                  resetKey={animationResetKey}
                >
                  {listedGroups.map(group => groupNode(group, 0))}
                  {listedGroups.length > 0 && listedUngrouped.length > 0 && (
                    <div className="dwo-sep">{messages.ungroupedWorkspaces}</div>
                  )}
                  {listedUngrouped.map(workspace => (
                    <WorkspaceAccessGate
                      key={workspace.workspaceId}
                      workspaceId={workspace.workspaceId}
                      useWorkspaceAccess={props.useWorkspaceAccess}
                    >
                      {access => workspaceRow(workspace, 0, undefined, access)}
                    </WorkspaceAccessGate>
                  ))}
                  {unownedNode(unowned)}
                  {listedGroups.length === 0 && listedUngrouped.length === 0 && unowned.length === 0 && (
                    <div className="dwo-empty">{messages.noWorkspaces}</div>
                  )}
                </AnimatedRows>
                {workspaceDrag !== null && groupedIds.has(workspaceDrag.workspaceId) && (
                  // A grouped row has nothing to drop onto outside its group, so
                  // the way out appears only while one of those rows is in
                  // flight. It sits below the list so a long tree cannot scroll
                  // the way out of reach.
                  <div
                    className={`dwo-drop-out${
                      workspaceDrag.over?.kind === 'ungrouped' ? ' drop-into' : ''
                    }`}
                    data-drop-ungrouped=""
                  >
                    <IconFolderOpenOutlineRegular size={14} />
                    <span>{messages.removeFromGroup}</span>
                  </div>
                )}
                <span className="dwo-fade" aria-hidden="true" />
              </div>
            )}
      {menu !== undefined && (
        <Menu
          open
          portal
          // The shipped context-menu shape: no anchor node, the pointer itself
          // is the anchor. `anchorPoint` puts a zero-size anchor at those client
          // coordinates and `contextual` is what makes the card a context popup
          // (cursor clearance, grouped icons, dismissal of a nested right-click).
          // A `getAnchorRect` anchor went away in 0.2.2-rc.2; passing one now
          // leaves the card hanging off this entry's own zero-size wrapper, far
          // from the pointer.
          contextual
          anchor={null}
          anchorPoint={menu.at}
          returnFocus={() => menu.returnFocus ?? null}
          items={menu.items}
          selectedId={menu.selectedId}
          onSelect={(id) => {
            setMenu(undefined)
            menu.actions[id]?.()
          }}
          onClose={() => setMenu(undefined)}
        />
      )}
      {dialog !== undefined && (
        <DialogHost
          key={dialogKey(dialog)}
          dialog={dialog}
          busy={busy}
          messages={messages}
          close={() => setDialog(undefined)}
          submit={name => submitDialog(dialog, name)}
        />
      )}
    </div>
  )

}
