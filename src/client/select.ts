/**
 * Pure derivations over the official snapshots.
 *
 * Nothing here touches React or the Cordis context: every function takes the
 * snapshots it reads and returns plain data, which is what makes the visible-row
 * rule, the group roll-up, and the time buckets testable without mounting the
 * browser. `Browser.tsx` holds the only state, and `index.tsx` the only wiring.
 */
import type { SessionListState, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { SessionStatus, SessionStatusSnapshot } from '@deepseek-ai/dsh-client-ui-session-status/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { Messages, TimeBucket } from './i18n.ts'

export type { SessionStatus, SessionStatusSnapshot }

/** State a row's leading dot can be in, in the shipped primitive's vocabulary. */
type RowState = 'idle' | 'warning' | 'ongoing' | 'done' | 'error'

/**
 * Archived-row visibility, in the shipped vocabulary: hide them, show them
 * beside the rest, or show nothing but them.
 */
export type ArchivedFilter = 'default' | 'show' | 'only'

/** One row's leading dot plus the text that replaces its timestamp. */
interface RowStatus {
  /** Which dot to paint. */
  state: RowState
  /** Short status text for the trailing cell; absent when the timestamp stands. */
  trailing?: string
  /** Accessible status name; the dot itself is presentational. */
  label: string
}

/**
 * The session the main view currently retains.
 *
 * This is the shipped tree's own `mainSessionId`, and it is also the only blank
 * session allowed a row: every other blank is a spent provisional draft.
 * @param list - sessions list snapshot.
 * @returns the retained session's id, or `undefined` when none is retained.
 */
export function mainSessionId(list: SessionListState): SessionId | undefined {
  return Object.values(list.byId)
    .find(session => (session.retainedBy.mainView ?? 0) > 0)?.id
}

/**
 * Resolve the visible row that represents the Session retained by the main
 * view. A subagent or side Session has no row of its own; walk its lineage to
 * the nearest ordinary ancestor, stopping safely on a missing parent or a
 * cycle when there is no visible row to select.
 * @param list - sessions list snapshot.
 * @returns the row to mark selected, or `undefined` when none represents it.
 */
export function currentRowSessionId(list: SessionListState): SessionId | undefined {
  let session = Object.values(list.byId)
    .find(row => (row.retainedBy.mainView ?? 0) > 0)
  const seen = new Set<SessionId>()
  while (session !== undefined && (session.origin === 'subagent' || session.origin === 'side')) {
    if (seen.has(session.id) || session.parentId === undefined) return undefined
    seen.add(session.id)
    const parent = list.byId[session.parentId]
    if (parent === undefined) return undefined
    session = parent
  }
  return session?.id
}

/**
 * Whether one session renders as a row at all.
 *
 * Ordinary sessions do. Two classes do not, and both are excluded here rather
 * than at each call site so that the rows, the group content counts and the
 * group-level operations cannot disagree about what "a session in this group"
 * is:
 *
 * A blank one is a provisional New Session that nothing has been sent to yet,
 * and the shipped derivation (`sessionVisible` in ui-workspace's `tree.ts`)
 * keeps exactly one: the one the main view holds. Every other blank stays out of
 * the list — those are the drafts left behind by earlier "new session" clicks,
 * and rendering them put a row named after each workspace's directory in the
 * tree.
 *
 * A subagent child is shown by its parent's own header, never as a top-level
 * row. `SessionListState` carries them (`origin: 'subagent'`), so without this
 * rule a spawned child would appear as an ordinary row — and a group-level
 * archive would archive it.
 *
 * Archived rows follow the filter, exactly as they do in the shipped browser:
 * hidden by default, shown beside the rest, or shown alone.
 * @param row - the session's list row, when the catalog has it.
 * @param id - the session id being tested.
 * @param main - the retained session id.
 * @param archived - registry-global archive set.
 * @param archivedFilter - archived-row visibility choice.
 * @returns whether the session belongs in the tree.
 */
export function sessionShown(
  row: SessionSummary | undefined,
  id: SessionId,
  main: SessionId | undefined,
  archived: ReadonlySet<SessionId>,
  archivedFilter: ArchivedFilter = 'default',
): boolean {
  if (row === undefined) return false
  // Neither child Session has an independent row in the shipped browser: a
  // subagent is represented by its parent, and a side-origin Session belongs
  // to the surface that spawned it. Both rules come before every other one.
  if (row.origin === 'subagent' || row.origin === 'side') return false
  if (row.blank && id !== main) return false
  switch (archivedFilter) {
    case 'default': return !archived.has(id)
    case 'show': return true
    case 'only': return archived.has(id)
  }
}

/**
 * Put surviving rows in the browser's render order.
 *
 * One rule serves every listing: the retained **blank placeholder** leads,
 * pinned rows follow it, archived rows trail the live ones — where the shipped
 * manual order keeps them — and each remaining partition keeps the caller's
 * order. Because it holds for search results too, a match from the archive
 * never outranks a live one.
 *
 * Only a blank placeholder is hoisted: the main view also retains an opened
 * ordinary Session, and the shipped `sectionMembers` leaves it in place.
 *
 * The pinned block sorts by its own rank rather than the caller's order. That
 * rank is the Host's pin listing, most recently pinned first, and it is the only
 * place that fact exists: `pinSession` writes the Host pin set, while the
 * per-account saved order the caller reads is deliberately left alone.
 * @param ids - ids that survived the visibility rule, in caller order.
 * @param list - sessions list snapshot, for the placeholder flag.
 * @param main - the retained session id.
 * @param archived - registry-global archive set.
 * @param pinned - registry-global pin set, ranked in Host order.
 * @returns the same ids, placeholder first, pinned next, archived last.
 */
function partitionRows(
  ids: readonly SessionId[],
  list: SessionListState,
  main: SessionId | undefined,
  archived: ReadonlySet<SessionId>,
  pinned: ReadonlyMap<SessionId, number>,
): SessionId[] {
  const leading: SessionId[] = []
  const fixed: SessionId[] = []
  const live: SessionId[] = []
  const spent: SessionId[] = []
  for (const id of ids) {
    if (id === main && list.byId[id]?.blank === true) leading.push(id)
    else if (archived.has(id)) spent.push(id)
    else if (pinned.has(id)) fixed.push(id)
    else live.push(id)
  }
  // A stable sort, so two ids the Host lists at the same rank keep the caller's
  // order instead of depending on the engine's comparator behavior.
  fixed.sort((left, right) => (pinned.get(left) ?? 0) - (pinned.get(right) ?? 0))
  return [...leading, ...fixed, ...live, ...spent]
}

/** What one list derivation reads. */
export interface SessionSelection {
  /** Sessions list snapshot. */
  list: SessionListState
  /** The Workspace whose members are being listed. */
  workspace: WorkspaceView
  /** The retained session id, from {@link mainSessionId}. */
  main: SessionId | undefined
  /** Registry-global archive set. */
  archived: ReadonlySet<SessionId>
  /** Trimmed, lower-cased search query; empty lists everything. */
  query: string
  /** Archived-row visibility choice; omitted hides them. */
  archivedFilter?: ArchivedFilter
  /**
   * Registry-global pin set: membership decides what is pinned, the value is the
   * rank that orders the pinned block (lower leads).
   *
   * The rank is the Host's pin listing — most recently pinned first — because
   * pinning writes that set without rewriting any account's saved order. Omitted
   * means nothing is pinned.
   */
  pinned?: ReadonlyMap<SessionId, number>
  /**
   * Copy a Session with no durable title displays, so search matches what the
   * row shows; omitted falls back to English `Untitled`.
   */
  untitled?: string
}

/**
 * The title a Session row shows for search purposes.
 *
 * The durable title, or the localized Untitled label the row prints when none
 * is stored — never `displayTitle`, which falls back to a directory basename
 * the row does not render. A blank placeholder has no conversational title and
 * never matches.
 * @param row - the Session's list row.
 * @param untitled - localized label for a Session with no stored title.
 * @returns the lower-cased searchable title, or `''` for a blank placeholder.
 */
function searchableTitle(row: SessionSummary, untitled: string): string {
  return row.blank ? '' : (row.title || untitled)
}

/**
 * The sessions one Workspace shows, in render order.
 *
 * A blank placeholder never matches a query: it is the New Session placeholder,
 * not a conversation, and its label is UI copy. The surviving placeholder leads
 * its Workspace, matching the order `sectionMembers` gives placeholders in the
 * shipped tree.
 *
 * The partitions are {@link partitionRows}'s: the placeholder leads, pinned rows
 * come next in Host pin order, and archived rows trail the live ones — where the
 * shipped manual order keeps them.
 * @param selection - the snapshots and query to read.
 * @returns visible session ids, placeholder first, pinned next, archived last.
 */
export function visibleSessionIds(selection: SessionSelection): SessionId[] {
  const {
    list,
    workspace,
    main,
    archived,
    query,
    archivedFilter = 'default',
    pinned = new Map<SessionId, number>(),
    untitled = 'Untitled',
  } = selection
  const shown = workspace.sessionIds
    .filter(id => sessionShown(list.byId[id], id, main, archived, archivedFilter))
  const matched = query === ''
    ? shown
    : shown.filter((id) => {
        const row = list.byId[id]
        if (row === undefined) return false
        return searchableTitle(row, untitled).toLowerCase().includes(query)
      })
  return partitionRows(matched, list, main, archived, pinned)
}

/** What one unowned-bucket derivation reads: a listing, minus the account. */
interface UnownedSelection extends Omit<SessionSelection, 'workspace'> {
  /** Authoritative Workspace membership: what the bucket subtracts. */
  workspaces: readonly WorkspaceView[]
}

/**
 * The sessions no Workspace accounts for, in render order.
 *
 * A Workspace owns its members through `sessionIds`, so a Session that is in
 * none of them belongs to no account at all: it is a Session whose Workspace
 * registration was deleted, or one started outside any Workspace. The shipped
 * browser trails exactly those rows in an `Ungrouped` bucket (`groupByWorkspace`
 * in ui-workspace's `tree.ts`), so shadowing that browser makes porting the
 * bucket mandatory — nothing else in this tree would give such a Session a row.
 *
 * The order is the shipped bucket's own: newest first with Session identity as
 * the deterministic tie-break, since this plugin keeps no manual order. The
 * partitions are a Workspace listing's ({@link partitionRows}), so both read
 * alike: the retained placeholder leads, pinned rows follow in Host pin order,
 * archived rows trail live ones, and search narrows each without reordering it.
 * @param selection - the snapshots and query to read.
 * @returns visible unowned session ids, placeholder first, pinned next, archived last.
 */
export function unownedSessionIds(selection: UnownedSelection): SessionId[] {
  const {
    list,
    workspaces,
    main,
    archived,
    query,
    archivedFilter = 'default',
    pinned = new Map<SessionId, number>(),
    untitled = 'Untitled',
  } = selection
  const accounted = new Set<SessionId>()
  for (const workspace of workspaces) {
    for (const id of workspace.sessionIds) accounted.add(id)
  }
  const shown = list.ids
    .filter(id => !accounted.has(id) && sessionShown(list.byId[id], id, main, archived, archivedFilter))
    .filter((id) => {
      if (query === '') return true
      const row = list.byId[id]
      // A blank placeholder never matches a query, for the same reason the
      // Workspace listing excludes it: it is the New Session placeholder.
      if (row === undefined) return false
      return searchableTitle(row, untitled).toLowerCase().includes(query)
    })
    .toSorted((left, right) => {
      const at = list.byId[left]?.updatedAt ?? 0
      const other = list.byId[right]?.updatedAt ?? 0
      if (at !== other) return other - at
      return left < right ? -1 : left > right ? 1 : 0
    })
  return partitionRows(shown, list, main, archived, pinned)
}

/**
 * Workspace members a bulk archive may act on: every unarchived, non-blank
 * Session in the Workspace's authoritative membership. Hidden side and subagent
 * Sessions are included so “all sessions” does not leave them behind; the
 * blank New Session placeholder is deliberately left alone, matching the
 * shipped browser's handling of an unsent draft.
 * @param selection - the snapshots whose Workspace and archive set to read.
 * @returns unarchived, non-blank member ids in Workspace order.
 */
export function archiveTargetSessionIds(
  selection: Pick<SessionSelection, 'list' | 'workspace' | 'archived'>,
): SessionId[] {
  return selection.workspace.sessionIds.filter((id) => {
    const row = selection.list.byId[id]
    return row !== undefined && !row.blank && !selection.archived.has(id)
  })
}

/** Copy key for each pending-interaction kind the shipped rows label. */
const PENDING_COPY: Readonly<Record<string, 'statusApproval' | 'statusPlanReview' | 'statusQuestion'>> = {
  approval: 'statusApproval',
  'plan-review': 'statusPlanReview',
  question: 'statusQuestion',
}

/**
 * Running subagents of one Session.
 *
 * The catalog's `subagentCatalog` is the Host projection a parent row already
 * carries; a child's own status may not have arrived yet, so the Session
 * summary's running flag is the fallback — the same pair the shipped
 * `runningChildCount` reads.
 * @param list - sessions list snapshot.
 * @param parentId - the Session whose children are counted.
 * @param statuses - unified UI status snapshot.
 * @returns how many children are running.
 */
export function runningSubagentCount(
  list: SessionListState,
  parentId: SessionId,
  statuses: SessionStatusSnapshot,
): number {
  const catalog = list.projectionsBySession[parentId]?.values.subagentCatalog
  if (catalog === undefined) return 0
  let running = 0
  for (const child of catalog) {
    const state = statuses.get(child.id)?.running ?? list.byId[child.id]?.running
    if (state === true) running += 1
  }
  return running
}

/**
 * Activity families the initial archive confirmation can cover for one
 * Session: only the running state the client already showed when the dialog
 * opened. A Host activity outside this set, such as a background job or a
 * scheduled reminder reported later, needs a fresh confirmation.
 * @param list - Session list snapshot for the running fallback and subagents.
 * @param statuses - unified Session status snapshot.
 * @param id - the Session the archive dialog listed as running.
 * @returns the activity kinds the first confirmation disclosed.
 */
export function disclosedActivityKinds(
  list: SessionListState,
  statuses: SessionStatusSnapshot,
  id: SessionId,
): readonly string[] {
  const status = statuses.get(id)
  const kinds: string[] = []
  if ((status?.running ?? list.byId[id]?.running) === true || status?.pendingInteraction !== undefined) {
    kinds.push('turn')
  }
  if (runningSubagentCount(list, id, statuses) > 0) kinds.push('subagent')
  return kinds
}

/**
 * One row's status.
 *
 * A pending interaction outranks running, which outranks running subagents,
 * which outrank a finished-but-unread completion — the same precedence the
 * shipped status dots use. A pending kind this plugin has no copy for keeps the
 * warning dot and leaves the timestamp in place rather than printing a raw kind.
 * @param statuses - unified UI status snapshot.
 * @param id - the session to read.
 * @param messages - copy for the pending label.
 * @param runningFallback - the Session summary's running flag, used while the
 * unified status has no entry for the row.
 * @param runningSubagents - how many of the Session's children are running.
 * @returns the dot state and optional trailing label.
 */
export function rowStatus(
  statuses: SessionStatusSnapshot,
  id: SessionId,
  messages: Messages,
  runningFallback = false,
  runningSubagents = 0,
): RowStatus {
  const status = statuses.get(id)
  if (status?.pendingInteraction !== undefined) {
    const key = PENDING_COPY[status.pendingInteraction.kind]
    return key === undefined
      ? { state: 'warning', label: messages.unitPending }
      : { state: 'warning', trailing: messages[key], label: messages[key] }
  }
  if ((status?.running ?? runningFallback) === true) {
    return { state: 'ongoing', label: messages.statusRunning }
  }
  if (runningSubagents > 0) return { state: 'ongoing', label: messages.statusRunning }
  if (status?.completionUnread === true) {
    return status.completionFailed === true
      ? { state: 'error', label: messages.statusFailed }
      : { state: 'done', label: messages.statusUnread }
  }
  return { state: 'idle', label: messages.statusIdle }
}

/** How much of a group is moving, and how much is waiting on the operator. */
interface GroupRollUp {
  /** Sessions running right now, archived rows excluded. */
  running: number
  /** Sessions blocked on a user interaction, archived rows excluded. */
  pending: number
}

/**
 * Roll member Workspaces up into one group status.
 *
 * A group holds no sessions of its own, so its dot and count come from the
 * members. Archived rows are already out of the way and never counted, and a
 * subagent child is skipped: its parent already counts it through
 * {@link runningSubagentCount}. A row counts as running through the unified
 * status first, the summary's running flag next, and its running subagents last
 * — the same fallbacks a row uses.
 * @param members - the group's live member Workspaces.
 * @param list - sessions list snapshot, for summary fallbacks.
 * @param statuses - unified UI status snapshot.
 * @param archived - registry-global archive set.
 * @returns running and pending session counts.
 */
export function groupRollUp(
  members: readonly WorkspaceView[],
  list: SessionListState,
  statuses: SessionStatusSnapshot,
  archived: ReadonlySet<SessionId>,
): GroupRollUp {
  let running = 0
  let pending = 0
  for (const member of members) {
    for (const id of member.sessionIds) {
      if (archived.has(id)) continue
      // Child and side-origin Sessions have no row of their own. A spawned
      // child is represented through its parent's running count; counting the
      // child's own membership as well would report the pair twice.
      const origin = list.byId[id]?.origin
      if (origin === 'subagent' || origin === 'side') continue
      const status = statuses.get(id)
      if (status?.pendingInteraction !== undefined) {
        pending += 1
        continue
      }
      if ((status?.running ?? list.byId[id]?.running) === true) {
        running += 1
        continue
      }
      if (runningSubagentCount(list, id, statuses) > 0) running += 1
    }
  }
  return { running, pending }
}

/**
 * Compact relative-time bucketing, mirroring `relativeTime` from
 * `@deepseek-ai/dsh-client-ui-primitives` so the two surfaces dating the same
 * session never disagree.
 *
 * The boundaries are restated rather than imported on purpose: this module is
 * the dependency-free half of the Client, and the primitives' runtime entry
 * cannot load outside the shell's own module table, so importing it would drag
 * the whole component library into every derivation. Only the boundaries can
 * drift — the bucket vocabulary itself is the primitives' own
 * ({@link TimeBucket} is `RelativeTimeUnit`), and `select.spec.ts` pins every
 * boundary through {@link timeLabel}.
 * @param at - epoch ms of the dated moment.
 * @param now - current epoch ms.
 * @returns the bucket plus its magnitude (0 for "now"). A moment ahead of `now`
 * reads as "now": the first comparison takes any diff below a minute, a negative
 * one included.
 */
function relativeTime(at: number, now: number): { unit: TimeBucket; n: number } {
  const MIN = 60_000
  const HOUR = 3_600_000
  const DAY = 86_400_000
  const diff = now - at
  if (diff < MIN) return { unit: 'now', n: 0 }
  if (diff < HOUR) return { unit: 'minutes', n: Math.floor(diff / MIN) }
  if (diff < DAY) return { unit: 'hours', n: Math.floor(diff / HOUR) }
  if (diff < 30 * DAY) return { unit: 'days', n: Math.floor(diff / DAY) }
  if (diff < 365 * DAY) return { unit: 'months', n: Math.floor(diff / (30 * DAY)) }
  return { unit: 'years', n: Math.floor(diff / (365 * DAY)) }
}

/**
 * One row's timestamp label.
 * @param at - epoch ms the row was last updated.
 * @param now - current epoch ms.
 * @param messages - copy for the bucket.
 * @returns the localized, bucketed label.
 */
export function timeLabel(at: number, now: number, messages: Messages): string {
  const { unit, n } = relativeTime(at, now)
  switch (unit) {
    case 'now': return messages.timeNow
    case 'minutes': return messages.timeMinutes(n)
    case 'hours': return messages.timeHours(n)
    case 'days': return messages.timeDays(n)
    case 'months': return messages.timeMonths(n)
    case 'years': return messages.timeYears(n)
  }
}
