/**
 * Workspace-row dragging: the drop vocabulary, the document edit each drop
 * means, and the DOM lookup that resolves a pointer to one drop.
 *
 * The tree owns only the transient drag state — which row started the drag and
 * which target the pointer currently names. Every rule that changes the stored
 * document lives here, so the insert math can be tested without mounting the
 * browser. A drop that would leave the document unchanged returns `undefined`
 * rather than a copy: the caller persists only real moves, and a drag that ends
 * where it started writes nothing.
 */
import type { WorkspaceGroup } from '../shared/contract.ts'

/**
 * One place a dragged Workspace can land.
 *
 * `group` is a group header: append the Workspace to that group. `row` is the
 * before/after half of another Workspace row: insert at that boundary, inside
 * whatever group lists the target. `ungrouped` is the drop-out strip: remove
 * the Workspace from every group.
 */
export type WorkspaceDrop =
  | { kind: 'group'; groupId: string }
  | { kind: 'row'; groupId: string; workspaceId: string; half: 'before' | 'after' }
  | { kind: 'ungrouped' }

/** The in-flight drag: the source Workspace plus the target currently under the pointer. */
export interface WorkspaceDragState {
  /** Workspace the drag started on. */
  workspaceId: string
  /** Target the pointer names, or `null` while it names none. */
  over: WorkspaceDrop | null
}

/**
 * Whether two drop targets are the same one.
 *
 * `dragover` fires continuously, so the marker only asks React to re-render
 * when the resolved target actually changed.
 * @param left - the current target, if any.
 * @param right - the target just resolved.
 * @returns whether both name the same row, group, or the ungrouped strip.
 */
export function sameWorkspaceDrop(left: WorkspaceDrop | null, right: WorkspaceDrop | null): boolean {
  if (left === null || right === null) return left === right
  if (left.kind === 'ungrouped' || right.kind === 'ungrouped') return left.kind === right.kind
  if (left.kind === 'group' && right.kind === 'group') return left.groupId === right.groupId
  if (left.kind === 'row' && right.kind === 'row') {
    return left.groupId === right.groupId && left.workspaceId === right.workspaceId && left.half === right.half
  }
  return false
}

/** Whether two member lists hold the same ids in the same order. */
function sameMembers(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index])
}

/** Whether two documents are structurally identical, group order included. */
function sameGroups(left: readonly WorkspaceGroup[], right: readonly WorkspaceGroup[]): boolean {
  return left.length === right.length && left.every((group, index) => {
    const other = right[index]
    return other !== undefined && group.id === other.id && group.name === other.name
      && sameMembers(group.workspaceIds, other.workspaceIds)
  })
}

/** Every group with `workspaceId` removed from its member list. */
function withoutWorkspace(groups: readonly WorkspaceGroup[], workspaceId: string): WorkspaceGroup[] {
  return groups.map((group) => {
    if (!group.workspaceIds.includes(workspaceId)) return group
    return { ...group, workspaceIds: group.workspaceIds.filter(id => id !== workspaceId) }
  })
}

/**
 * Apply one drop to the group document.
 *
 * One pass resolves source and destination together, so a cross-group move can
 * never leave the Workspace listed twice. The source is removed before the
 * insert anchor is looked up: the target's index in the shortened list is what
 * makes "after the row below me" mean the same thing whether the source sat
 * above or below it.
 * @param groups - the current document's groups.
 * @param workspaceId - the Workspace being dragged.
 * @param drop - where it was released.
 * @returns the next groups, or `undefined` when the document would not change
 * (including a stale target or a drop on the source itself).
 */
export function applyWorkspaceDrop(
  groups: readonly WorkspaceGroup[],
  workspaceId: string,
  drop: WorkspaceDrop,
): WorkspaceGroup[] | undefined {
  if (drop.kind === 'ungrouped') {
    if (!groups.some(group => group.workspaceIds.includes(workspaceId))) return undefined
    const next = withoutWorkspace(groups, workspaceId)
    return sameGroups(next, groups) ? undefined : next
  }

  if (drop.kind === 'group') {
    const target = groups.find(group => group.id === drop.groupId)
    if (target === undefined) return undefined
    const next = withoutWorkspace(groups, workspaceId).map(group => (
      group.id === drop.groupId ? { ...group, workspaceIds: [...group.workspaceIds, workspaceId] } : group
    ))
    return sameGroups(next, groups) ? undefined : next
  }

  if (drop.workspaceId === workspaceId) return undefined
  const target = groups.find(group => group.id === drop.groupId)
  if (target === undefined || !target.workspaceIds.includes(drop.workspaceId)) return undefined
  const shortened = withoutWorkspace(groups, workspaceId)
  const destination = shortened.find(group => group.id === drop.groupId)
  if (destination === undefined) return undefined
  const anchor = destination.workspaceIds.indexOf(drop.workspaceId)
  if (anchor === -1) return undefined
  const index = drop.half === 'before' ? anchor : anchor + 1
  const next = shortened.map((group) => {
    if (group.id !== drop.groupId) return group
    return {
      ...group,
      workspaceIds: [
        ...group.workspaceIds.slice(0, index),
        workspaceId,
        ...group.workspaceIds.slice(index),
      ],
    }
  })
  return sameGroups(next, groups) ? undefined : next
}

/**
 * The before/after half of a row the pointer is in.
 * @param row - the row element.
 * @param clientY - pointer position, in client coordinates.
 * @returns `before` above the row's midpoint, `after` below it.
 */
function rowHalf(row: HTMLElement, clientY: number): 'before' | 'after' {
  const rect = row.getBoundingClientRect()
  return clientY < rect.top + rect.height / 2 ? 'before' : 'after'
}

/**
 * Resolve the drop target under a dragged pointer.
 *
 * Targets are found from the event target outward, so the pointer may sit on
 * any child of a row. A row carries both its group and its own id, and the
 * workspace lookup runs first: a row is a more specific target than the group
 * header it shares an attribute with.
 * @param target - the DOM node the drag event fired on.
 * @param clientY - pointer position, in client coordinates.
 * @returns the drop target, or `undefined` over inert chrome.
 */
export function workspaceDropAt(target: EventTarget | null, clientY: number): WorkspaceDrop | undefined {
  if (!(target instanceof Element)) return undefined
  const row = target.closest<HTMLElement>('[data-drop-workspace]')
  if (row !== null) {
    const workspaceId = row.dataset.dropWorkspace
    const groupId = row.dataset.dropGroup
    if (workspaceId === undefined || workspaceId === '' || groupId === undefined || groupId === '') {
      return undefined
    }
    return { kind: 'row', groupId, workspaceId, half: rowHalf(row, clientY) }
  }
  const group = target.closest<HTMLElement>('[data-drop-group]')
  if (group !== null) {
    const groupId = group.dataset.dropGroup
    return groupId === undefined || groupId === '' ? undefined : { kind: 'group', groupId }
  }
  return target.closest('[data-drop-ungrouped]') === null ? undefined : { kind: 'ungrouped' }
}
