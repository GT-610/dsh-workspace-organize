/**
 * The registered browser, mounted in jsdom against the primitives double.
 *
 * These prove the plugin's own wiring: which rows appear for a given catalog,
 * what a row's verbs do, and that the group and workspace menus reach the right
 * operation. The shipped primitives' appearance is the shell's business.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionListState, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { MAX_GROUP_NAME_LENGTH, type WorkspaceGroup } from '../src/shared/contract.ts'
import { GroupedBrowser } from '../src/client/Browser.tsx'
import type { SessionStatusSnapshot } from '../src/client/select.ts'
import type { OrganizeBrowserProps, Services } from '../src/client/contract.ts'
import { ARCHIVED_FILTER_STORAGE_KEY, EXPANSION_STORAGE_KEY } from '../src/client/groups.ts'
import { messages, translate } from './i18n.ts'
import { dragPreviewCalls } from './stubs/primitives.tsx'

const id = (value: string): SessionId => value as SessionId

/** One list row with the fields the browser reads. */
function sessionRow(value: string, overrides: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id: id(value),
    title: value,
    displayTitle: value,
    running: false,
    blank: false,
    updatedAt: Date.now(),
    retainedBy: {},
    ...overrides,
  } as SessionSummary
}

/** One workspace view over the sessions it accounts for. */
function workspaceView(title: string, members: readonly string[]): WorkspaceView {
  return {
    workspaceId: title,
    path: `C:/repos/${title}`,
    title,
    sessionIds: members.map(id),
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  } as unknown as WorkspaceView
}

/** The operations a mounted browser should reach, recorded per call. */
function fakeServices(): Services {
  return {
    openSession: vi.fn(),
    startSession: vi.fn(),
    archiveSession: vi.fn().mockResolvedValue(undefined),
    unarchiveSession: vi.fn().mockResolvedValue(undefined),
    renameSession: vi.fn().mockResolvedValue(undefined),
    deleteWorkspace: vi.fn().mockResolvedValue(undefined),
    canAccessWorkspace: vi.fn(() => true),
    canAccessSession: vi.fn(() => true),
    createWorkspace: vi.fn().mockResolvedValue(undefined),
    pickDirectory: vi.fn().mockResolvedValue(null),
    openSessionMenu: vi.fn(),
    closeSessionMenu: vi.fn(),
    sessionMenuOn: vi.fn((): SessionId | null => null),
    subscribeSessionMenu: vi.fn(() => () => undefined),
    editWorkspace: vi.fn(),
    pinSession: vi.fn().mockResolvedValue(undefined),
    unpinSession: vi.fn().mockResolvedValue(undefined),
  }
}

/** One target the browser handed the shell's shared-menu trigger during render. */
type BoundTarget = { kind: string; value: { sessionId: string; displayTitle: string } }

/**
 * Targets the mounted rows bound this run.
 *
 * The shared popup itself belongs to the shell, so what a component test can
 * prove is the binding: which Session each row offers it, and that a placeholder
 * offers none.
 */
let boundTargets: BoundTarget[] = []

/** The Host's running-work refusal, in the shape the browser reads. */
function archiveRefusal(sessionId: string, activity: readonly unknown[] = [{ kind: 'turn' }]) {
  return Object.assign(new Error('session-active'), {
    name: 'WorkspaceArchiveError',
    rpcError: { code: 'workspace/session-active', details: { sessionId, activity } },
  })
}

/**
 * Props for one mount: real hooks, fake snapshots, recorded operations.
 * @param listPhase - arrival lifecycle of the session catalog; `pending` is an
 * empty catalog that has not arrived rather than one that is empty in fact.
 */
function propsFor(
  workspaces: readonly WorkspaceView[],
  sessions: readonly SessionSummary[],
  services: Services,
  statuses: SessionStatusSnapshot = new Map(),
  archived: readonly string[] = [],
  listPhase: SessionListState['phase'] = 'ready',
  wide = true,
  pinned: readonly string[] = [],
  denied: readonly string[] = [],
): OrganizeBrowserProps {
  const list = {
    ids: sessions.map(row => row.id),
    byId: Object.fromEntries(sessions.map(row => [row.id, row])),
    projectionsBySession: {},
    phase: listPhase,
  } as unknown as SessionListState
  const workspaceSnapshot = {
    items: workspaces,
    archivedSessionIds: archived.map(id),
    pinnedSessionIds: pinned.map(id),
    state: 'idle',
    phase: 'ready',
  }
  return {
    wide,
    expandSidebar: vi.fn(),
    useWorkspaces: <T,>(select: (snapshot: unknown) => T): T => select(workspaceSnapshot),
    useSessions: <T,>(select: (snapshot: unknown) => T): T => select(list),
    useSessionStatus: <T,>(select: (snapshot: unknown) => T): T => select(statuses),
    usePanelInfo: <T,>(select: (snapshot: unknown) => T): T => select({ activePanelId: null }),
    // The shell's access seat: a denied endpoint hides the control that would
    // use it, exactly as the shipped strip does. It consumes a hook on purpose —
    // the real seat is one, so a conditional call would break the row's hook
    // order instead of passing silently.
    useSessionAccess: (_sessionId: string, action: string): boolean => {
      useState(0)
      return !denied.includes(action)
    },
    useWorkspaceAccess: (_workspaceId: string, action: string): boolean => {
      useState(0)
      return !denied.includes(action)
    },
    // The shared-menu hook hands back DOM bindings; this double records the
    // captured target of every row that bound one.
    useContextMenu: () => ({
      getTriggerProps: (target: BoundTarget, handlers: Record<string, unknown> = {}) => {
        boundTargets.push(target)
        return {
          ...handlers,
          tabIndex: 0,
          onContextMenu: (event: { preventDefault: () => void }) => { event.preventDefault() },
        }
      },
    }),
    t: translate(),
    services,
  } as unknown as OrganizeBrowserProps
}

/**
 * The catalog one mount renders: one group holding one workspace.
 * @param services - the operations the mount should reach.
 * @param pinned - pin-set members, most recently pinned first.
 * @param denied - endpoints the fake peer may not call.
 * @returns the mount and its recorded operations.
 */
function mountBrowser(
  services: Services = fakeServices(),
  pinned: readonly string[] = [],
  denied: readonly string[] = [],
) {
  const current = sessionRow('blank-current', {
    blank: true,
    retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
  })
  const spent = sessionRow('blank-spent', { blank: true })
  const named = sessionRow('named')
  const repo = workspaceView('repo', ['named', 'blank-spent', 'blank-current'])
  const other = workspaceView('other', [])
  render(<GroupedBrowser {...propsFor(
    [repo, other], [current, spent, named], services,
    new Map(), [], 'ready', true, pinned, denied,
  )} />)
  return { services }
}

beforeEach(() => {
  localStorage.clear()
  boundTargets = []
  // The browser loads its group document on mount; the Host answers with a group
  // holding `repo` so the grouped path renders instead of the ungrouped one.
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => ({
    ok: true,
    json: async () => (init?.method === 'POST'
      ? { version: 1, groups: [] }
      : { version: 1, groups: [{ id: 'g1', name: 'Work', workspaceIds: ['repo'] }] }),
  })))
})

afterEach(() => {
  // No globals in this config, so Testing Library's automatic cleanup is off:
  // without this, every mount would leave its tree behind and text queries
  // would start matching several copies.
  cleanup()
  vi.unstubAllGlobals()
})

describe('GroupedBrowser rows', () => {
  it('renders the group, its workspace, and only the visible sessions', async () => {
    mountBrowser()
    expect(await screen.findByText('Work')).toBeDefined()
    expect(screen.getByText('repo')).toBeDefined()
    expect(screen.getByText('other')).toBeDefined()
    // The retained placeholder and the real session; the spent draft is gone.
    expect(screen.getByText(messages.blankSession)).toBeDefined()
    expect(screen.getByText('named')).toBeDefined()
    expect(screen.queryByText('blank-spent')).toBeNull()
  })

  it('gives the placeholder no timestamp and no verbs', async () => {
    mountBrowser()
    await screen.findByText(messages.blankSession)
    const placeholder = document.querySelector('[data-row-key="session:blank-current"]')
    expect(placeholder).not.toBeNull()
    expect(placeholder?.querySelector('.dwo-time')).toBeNull()
    expect(placeholder?.querySelector('.dwo-actions')).toBeNull()
    // The real session in the same workspace keeps both.
    const named = document.querySelector('[data-row-key="session:named"]')
    expect(named?.querySelector('.dwo-time')).not.toBeNull()
    expect(named?.querySelector('.dwo-actions')).not.toBeNull()
  })

  it('opens a session when its row is clicked', async () => {
    const { services } = mountBrowser()
    await screen.findByText('named')
    await userEvent.click(screen.getByText('named'))
    expect(services.openSession).toHaveBeenCalledWith('named')
  })

  it('rolls member statuses up into the group row', async () => {
    const statuses: SessionStatusSnapshot = new Map([
      [id('named'), {
        running: true, pendingInteraction: undefined, completionUnread: false, completionFailed: false,
      }],
    ])
    const services = fakeServices()
    const current = sessionRow('blank-current', { blank: true, retainedBy: { mainView: 1 } as SessionSummary['retainedBy'] })
    const named = sessionRow('named')
    const repo = workspaceView('repo', ['named', 'blank-current'])
    render(<GroupedBrowser {...propsFor([repo], [current, named], services, statuses)} />)
    await screen.findByText('Work')
    const count = document.querySelector('.dwo-count')
    expect(count?.textContent).toContain(`1 ${messages.unitWorkspaces}`)
    expect(count?.textContent).toContain(`1 ${messages.unitRunning}`)
    expect(count?.querySelector('[data-state-dot="ongoing"]')).not.toBeNull()
  })

  it('leaves a subagent child to the parent header that shows it', async () => {
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    const named = sessionRow('named')
    // The catalog carries spawned children; the shipped browser never gives them
    // a top-level row of their own, and neither may this tree.
    const child = sessionRow('spawned', { origin: 'subagent', parentId: id('named') })
    const repo = workspaceView('repo', ['named', 'spawned', 'blank-current'])
    render(<GroupedBrowser {...propsFor([repo], [current, named, child], fakeServices())} />)
    await screen.findByText('named')
    expect(document.querySelector('[data-row-key="session:spawned"]')).toBeNull()
  })

  it('leaves a side-origin session out of the sidebar', async () => {
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    const named = sessionRow('named')
    const side = sessionRow('side', { origin: 'side', parentId: id('named') })
    const repo = workspaceView('repo', ['named', 'side', 'blank-current'])
    render(<GroupedBrowser {...propsFor([repo], [current, named, side], fakeServices())} />)
    await screen.findByText('named')
    expect(document.querySelector('[data-row-key="session:side"]')).toBeNull()
  })

  it('paints an unread failed completion with the error dot', async () => {
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    const named = sessionRow('named')
    const repo = workspaceView('repo', ['named', 'blank-current'])
    const statuses: SessionStatusSnapshot = new Map([
      [id('named'), {
        running: false,
        pendingInteraction: undefined,
        completionUnread: true,
        completionFailed: true,
      }],
    ])
    render(<GroupedBrowser {...propsFor([repo], [current, named], fakeServices(), statuses)} />)
    await screen.findByText('named')
    const row = document.querySelector('[data-row-key="session:named"]')
    expect(row?.querySelector('[data-state-dot="error"]')).not.toBeNull()
    expect(row?.querySelector('.dwo-visually-hidden')?.textContent).toBe(messages.statusFailed)
  })

  it('selects the visible parent row when the main view holds a side session', async () => {
    const parent = sessionRow('parent')
    const side = sessionRow('side', {
      origin: 'side',
      parentId: id('parent'),
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    const repo = workspaceView('repo', ['parent', 'side'])
    render(<GroupedBrowser {...propsFor([repo], [parent, side], fakeServices())} />)
    await screen.findByText('parent')
    expect(document.querySelector('[data-row-key="session:side"]')).toBeNull()
    expect(document.querySelector('[data-row-key="session:parent"]')?.getAttribute('aria-selected')).toBe('true')
  })
})

/** The menu trigger one Session row carries, if it renders one. */
function triggerOf(sessionId: string): HTMLElement | null {
  return document.querySelector(`[data-row-key="session:${sessionId}"]`)
    ?.querySelector('button[aria-haspopup="menu"]') ?? null
}

/** One Session row's button carrying a localized label, if it renders one. */
function buttonOf(sessionId: string, label: string): HTMLElement | null {
  return document.querySelector(`[data-row-key="session:${sessionId}"]`)
    ?.querySelector(`button[aria-label="${label}"]`) ?? null
}

describe('GroupedBrowser session actions', () => {

  it('binds every session row to the shell\'s shared session menu', async () => {
    mountBrowser()
    await screen.findByText('named')
    // The captured target is what the shell resolves its contributions against:
    // pin, rename, fork, copy id, archive, plus any other installed plugin's
    // rows. A row this plugin invented — the placeholder — offers no menu.
    expect(boundTargets).toContainEqual({ kind: 'session', value: { sessionId: 'named', displayTitle: 'named' } })
    expect(boundTargets.some(target => target.value.sessionId === 'blank-current')).toBe(false)
  })

  it('opens the shared session menu from the row trigger', async () => {
    const { services } = mountBrowser()
    await screen.findByText('named')
    await userEvent.click(triggerOf('named') as HTMLElement)
    expect(services.openSessionMenu).toHaveBeenCalledWith(
      { sessionId: 'named', displayTitle: 'named' },
      { x: expect.any(Number), y: expect.any(Number) },
    )
    expect(services.closeSessionMenu).not.toHaveBeenCalled()
  })

  it('closes the shared menu when its own row trigger is pressed again', async () => {
    const services = fakeServices()
    // The shell reports the popup as belonging to this Session.
    services.sessionMenuOn = vi.fn(() => id('named'))
    mountBrowser(services)
    await screen.findByText('named')
    expect(document.querySelector('[data-row-key="session:named"]')?.className).toContain('menu-open')
    await userEvent.click(triggerOf('named') as HTMLElement)
    expect(services.closeSessionMenu).toHaveBeenCalledTimes(1)
    expect(services.openSessionMenu).not.toHaveBeenCalled()
  })

  it('pins and unpins a session from its row action', async () => {
    const pinned = mountBrowser()
    await screen.findByText('named')
    await userEvent.click(buttonOf('named', messages.pinSession) as HTMLElement)
    expect(pinned.services.pinSession).toHaveBeenCalledWith('named')
    cleanup()

    const unpinned = mountBrowser(fakeServices(), ['named'])
    await screen.findByText('named')
    expect(buttonOf('named', messages.pinSession)).toBeNull()
    await userEvent.click(buttonOf('named', messages.unpinSession) as HTMLElement)
    expect(unpinned.services.unpinSession).toHaveBeenCalledWith('named')
  })

  it('marks a pinned row and leads its workspace with it', async () => {
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    const newer = sessionRow('newer')
    const older = sessionRow('older')
    // Pinned last in the account's own order: the pin rank, not recency or the
    // saved order, is what fronts it.
    const repo = workspaceView('repo', ['newer', 'older', 'blank-current'])
    render(<GroupedBrowser {...propsFor(
      [repo], [current, newer, older], fakeServices(),
      new Map(), [], 'ready', true, ['older'],
    )} />)
    await screen.findByText('older')
    const order = [...document.querySelectorAll('[data-row-key^="session:"]')]
      .map(node => node.getAttribute('data-row-key'))
    // The placeholder still leads; the pinned row comes before the rest.
    expect(order).toEqual(['session:blank-current', 'session:older', 'session:newer'])
    const marker = document.querySelector('[data-row-key="session:older"] .dwo-pin')
    expect(marker?.getAttribute('aria-label')).toBe(messages.pinned)
    expect(document.querySelector('[data-row-key="session:newer"] .dwo-pin')).toBeNull()
  })

  it('offers no pin on an archived row', async () => {
    const services = mountWithArchive()
    await screen.findByText('named')
    await chooseViewOption(messages.showArchived)
    expect(await screen.findByText('gone')).toBeDefined()
    expect(buttonOf('gone', messages.pinSession)).toBeNull()
    // The archive verb flips to restore, as the shipped strip's does.
    expect(buttonOf('gone', messages.unarchive)).not.toBeNull()
    expect(services.unarchiveSession).not.toHaveBeenCalled()
  })

  it('keeps a row mounted while it is archived in place', async () => {
    // The filter that shows archived rows keeps the row mounted across the
    // flip, so its strip re-renders with `archived` set. Both access queries
    // must still run: one is a hook, and dropping it would unmount the tree
    // through the shell's slot error boundary.
    localStorage.setItem(ARCHIVED_FILTER_STORAGE_KEY, 'show')
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    const named = sessionRow('named')
    const repo = workspaceView('repo', ['named', 'blank-current'])
    const view = render(<GroupedBrowser {...propsFor([repo], [current, named], fakeServices())} />)
    await screen.findByText('named')
    expect(buttonOf('named', messages.archiveSession)).not.toBeNull()
    view.rerender(<GroupedBrowser {...propsFor(
      [repo], [current, named], fakeServices(), new Map(), ['named'],
    )} />)
    await screen.findByText('named')
    expect(buttonOf('named', messages.unarchive)).not.toBeNull()
    expect(buttonOf('named', messages.pinSession)).toBeNull()
  })

  it('hides an action the peer may not run', async () => {
    mountBrowser(fakeServices(), [], ['workspace/pinSession', 'workspace/archiveSession'])
    await screen.findByText('named')
    expect(buttonOf('named', messages.pinSession)).toBeNull()
    expect(buttonOf('named', messages.archiveSession)).toBeNull()
    // The menu is still offered: its rows gate themselves.
    expect(triggerOf('named')).not.toBeNull()
  })

  it('hides workspace verbs the peer may not run', async () => {
    const services = fakeServices()
    mountBrowser(services, [], [
      'workspace/rename', 'workspace/archiveAllSessions', 'workspace/delete',
      'session/create',
    ])
    await screen.findByText('repo')
    const row = document.querySelector('[data-row-key="workspace:repo"]') as Element
    await userEvent.click(rowButtons(row)[0] as HTMLElement)
    const menu = await screen.findByRole('menu', { hidden: true })
    expect(within(menu).queryByText(messages.editWorkspace)).toBeNull()
    expect(within(menu).queryByText(messages.archiveWorkspace)).toBeNull()
    expect(within(menu).queryByText(messages.deleteWorkspace)).toBeNull()
    expect(within(menu).queryByText(messages.newSession)).toBeNull()
    // Grouping is the plugin's own document and remains available.
    expect(within(menu).getByText(messages.removeFromGroup)).toBeDefined()
  })
})

/**
 * A catalog whose only Workspace owns one Session, while further Sessions
 * belong to no Workspace at all — the shipped browser's Ungrouped bucket.
 * @param services - the operations the mount should reach.
 * @param extra - Sessions to place in the catalog outside every Workspace.
 * @param archived - archive-set members.
 * @returns the mount and its recorded operations.
 */
function mountUnowned(
  services: Services = fakeServices(),
  extra: readonly SessionSummary[] = [sessionRow('loose', { title: 'Loose conversation', displayTitle: 'Loose conversation' })],
  archived: readonly string[] = [],
) {
  const named = sessionRow('named')
  const repo = workspaceView('repo', ['named'])
  render(<GroupedBrowser {...propsFor([repo], [named, ...extra], services, new Map(), archived)} />)
  return { services }
}

/** The unowned bucket's node, found by its header row. */
function bucket(): Element | null | undefined {
  return document.querySelector('[data-row-key="unowned"]')?.parentElement
}

/** The stored disclosure choices, as the mirror holds them. */
function storedExpansion(): Record<string, boolean> {
  return JSON.parse(localStorage.getItem(EXPANSION_STORAGE_KEY) ?? '{}') as Record<string, boolean>
}

describe('GroupedBrowser unowned bucket', () => {
  it('renders a session no workspace owns, with no workspace row to reach it through', async () => {
    mountUnowned()
    expect(await screen.findByText(messages.ungroupedSessions)).toBeDefined()
    const row = document.querySelector('[data-row-key="session:loose"]')
    expect(row).not.toBeNull()
    expect(row?.textContent).toContain('Loose conversation')
    // The bucket counts what it holds, so a folded bucket still says it is there.
    expect(bucket()?.querySelector('.dwo-count')?.textContent).toContain(`1 ${messages.unitSessions}`)
  })

  it('opens an unowned session when its row is clicked', async () => {
    const { services } = mountUnowned()
    const row = await screen.findByText('Loose conversation')
    await userEvent.click(row)
    expect(services.openSession).toHaveBeenCalledWith('loose')
  })

  it('counts an unowned archived row as content under the archived-only filter', async () => {
    mountUnowned(fakeServices(), [sessionRow('archived-loose')], ['archived-loose'])
    await chooseViewOption(messages.onlyArchived)
    await screen.findByText(messages.ungroupedSessions)
    expect(document.querySelector('[data-row-key="session:archived-loose"]')).not.toBeNull()
    expect(screen.queryByText(messages.archivedOnlyEmpty)).toBeNull()
  })

  it('folds away when its header is clicked, and remembers the choice', async () => {
    mountUnowned()
    const header = await screen.findByText(messages.ungroupedSessions)
    expect(document.querySelector('[data-row-key="session:loose"]')).not.toBeNull()
    await userEvent.click(header)
    await waitFor(() => {
      expect(document.querySelector('[data-row-key="session:loose"]')).toBeNull()
    })
    // The bucket's key belongs to no workspace, so it is its own disclosure slot.
    expect(storedExpansion()['u:unowned']).toBe(false)
  })

  it('keeps its fold choice while a search hides every row of it', async () => {
    mountUnowned()
    await userEvent.click(await screen.findByText(messages.ungroupedSessions))
    await waitFor(() => { expect(storedExpansion()['u:unowned']).toBe(false) })
    // A query that matches nothing in the bucket: the bucket leaves the tree,
    // but it still has rows to come back to, so pruning must not read the
    // filtered derivation and throw the choice away.
    await userEvent.click(document.querySelector('.dwo-search-btn') as HTMLElement)
    await userEvent.type(document.querySelector('.dwo-search-input') as HTMLInputElement, 'nothing-matches')
    await waitFor(() => { expect(document.querySelector('[data-row-key="unowned"]')).toBeNull() })
    expect(storedExpansion()['u:unowned']).toBe(false)
    // Clearing the search brings the bucket back the way the operator left it.
    await userEvent.clear(document.querySelector('.dwo-search-input') as HTMLInputElement)
    await screen.findByText(messages.ungroupedSessions)
    expect(bucket()?.querySelector('[data-row-key="unowned"]')?.getAttribute('aria-expanded')).toBe('false')
  })

  it('drops the fold choice once no unowned session is left', async () => {
    // The bucket is gone for good here, so its key is stale like any other.
    localStorage.setItem(EXPANSION_STORAGE_KEY, JSON.stringify({ 'u:unowned': false }))
    mountUnowned(fakeServices(), [])
    await screen.findByText('Work')
    await waitFor(() => { expect(storedExpansion()['u:unowned']).toBeUndefined() })
  })

  it('waits for the session catalog before pruning', async () => {
    // A `pending` catalog is empty because it has not arrived, not because there
    // is nothing in it: pruning on it would drop a bucket choice a moment before
    // the rows that justify it show up.
    localStorage.setItem(EXPANSION_STORAGE_KEY, JSON.stringify({ 'u:unowned': false }))
    render(<GroupedBrowser {...propsFor([workspaceView('repo', [])], [], fakeServices(), new Map(), [], 'pending')} />)
    await screen.findByText('Work')
    expect(storedExpansion()['u:unowned']).toBe(false)
  })

  it('reports no workspaces only when nothing at all would render', async () => {
    // No groups in the document, so every Workspace — including the unowned
    // bucket — is judged on its own.
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ version: 1, groups: [] }) })))
    const view = render(<GroupedBrowser {...propsFor([], [], fakeServices())} />)
    await waitFor(() => { expect(screen.getByText(messages.noWorkspaces)).toBeDefined() })
    view.unmount()
    // A loose session is a row even with no Workspace at all, so the empty state
    // must not claim the tree is empty.
    render(<GroupedBrowser {...propsFor([], [sessionRow('loose')], fakeServices())} />)
    await screen.findByText(messages.ungroupedSessions)
    expect(screen.queryByText(messages.noWorkspaces)).toBeNull()
  })
})

/**
 * The verb buttons of one row.
 *
 * They live in a hover strip (`display:none` until the row is hovered), so role
 * queries must include hidden elements to reach them.
 * @param row - the row element to search.
 * @returns its buttons, in DOM order.
 */
function rowButtons(row: Element): HTMLElement[] {
  return within(row as HTMLElement).getAllByRole('button', { hidden: true })
}

/**
 * One button of a row, addressed by its accessible name.
 *
 * A session row's strip starts with its menu trigger and its verbs are gated by
 * the peer's access, so a position says nothing about which verb sits there.
 * @param row - the row element.
 * @param label - the button's localized label.
 * @returns the button.
 */
function rowButton(row: Element, label: string): HTMLElement {
  return within(row as HTMLElement).getByRole('button', { hidden: true, name: label })
}

describe('GroupedBrowser keyboard and search', () => {
  it('does not let the row swallow a child control\'s Enter', async () => {
    const { services } = mountBrowser()
    await screen.findByText('named')
    const row = document.querySelector('[data-row-key="session:named"]') as Element
    const archive = rowButton(row, messages.archiveSession)
    archive.focus()
    // jsdom has no native button activation on Enter, but the regression is the
    // bubbled row handler: it used to preventDefault and open the Session.
    await userEvent.keyboard('{Enter}')
    expect(services.openSession).not.toHaveBeenCalled()
    await userEvent.click(archive)
    await waitFor(() => { expect(services.archiveSession).toHaveBeenCalledWith('named') })
  })

  it('keeps a newer dialog when an older archive refusal arrives', async () => {
    const services = fakeServices()
    let refuse: ((error: unknown) => void) | undefined
    services.archiveSession = vi.fn(() => new Promise<void>((_resolve, reject) => { refuse = reject }))
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    const named = sessionRow('named')
    render(<GroupedBrowser {...propsFor([workspaceView('repo', ['named', 'blank-current'])], [current, named], services)} />)
    await screen.findByText('named')
    const row = document.querySelector('[data-row-key="session:named"]') as Element
    await userEvent.click(rowButton(row, messages.archiveSession))
    await chooseViewOption(messages.newGroup)
    const dialog = await screen.findByRole('dialog', { hidden: true })
    expect(within(dialog).getByText(messages.newGroup)).toBeDefined()
    await act(async () => { refuse?.(archiveRefusal('named')) })
    // The delayed rejection must not replace the dialog the operator opened.
    expect(screen.getByRole('dialog', { hidden: true })).toBe(dialog)
    expect(within(dialog).getByText(messages.newGroup)).toBeDefined()
  })

  it('searches the title a row displays, not its directory fallback', async () => {
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    const auto = sessionRow('auto', { title: undefined, displayTitle: 'dir-name' })
    render(<GroupedBrowser {...propsFor([workspaceView('repo', ['auto', 'blank-current'])], [current, auto], fakeServices())} />)
    await screen.findByText(messages.untitled)
    await userEvent.click(document.querySelector('.dwo-search-btn') as HTMLElement)
    const input = await screen.findByPlaceholderText(messages.search)
    await userEvent.type(input, 'untitled')
    await waitFor(() => {
      expect(document.querySelector('[data-row-key="session:auto"]')).not.toBeNull()
    })
    await userEvent.clear(input)
    await userEvent.type(input, 'dir-name')
    await waitFor(() => {
      expect(document.querySelector('[data-row-key="session:auto"]')).toBeNull()
    })
  })
})

describe('GroupedBrowser shipped chrome', () => {
  it('uses the shipped New Session glyph on a workspace row', async () => {
    mountBrowser()
    await screen.findByText('repo')
    const row = document.querySelector('[data-row-key="workspace:repo"]') as Element
    expect(rowButtons(row)[1]?.querySelector('[data-icon="new-chat"]')).not.toBeNull()
  })

  it('publishes row keys that match the rendered rows', async () => {
    mountBrowser()
    await screen.findByText('Work')
    const list = document.querySelector('[data-row-keys]') as HTMLElement
    expect(list).not.toBeNull()
    const declared = list.getAttribute('data-row-keys')?.split('|') ?? []
    const rendered = Array.from(list.querySelectorAll('[data-row-key]'))
      .map(element => element.getAttribute('data-row-key'))
    expect(declared).toEqual(rendered)
  })

  it('keeps the search field mounted and expands it through the header', async () => {
    mountBrowser()
    await screen.findByText('Work')
    expect(document.querySelector('.dwo-search-input')).not.toBeNull()
    expect(document.querySelector('.dwo-search.open')).toBeNull()
    await userEvent.click(document.querySelector('.dwo-search-btn') as HTMLElement)
    expect(document.querySelector('.dwo-search.open')).not.toBeNull()
    expect(document.querySelector('.dwo-search-clear')).not.toBeNull()
    await userEvent.click(document.querySelector('.dwo-search-clear') as HTMLElement)
    expect(document.querySelector('.dwo-search.open')).toBeNull()
  })
})

describe('GroupedBrowser menus', () => {
  it('opens a workspace menu at the pointer, as the shell\'s own context popups do', async () => {
    mountBrowser()
    const row = (await screen.findByText('repo')).closest('[data-row-key]') as HTMLElement
    fireEvent.contextMenu(row, { clientX: 120, clientY: 240 })
    const menu = await screen.findByRole('menu', { hidden: true })
    // A card that names no pointer coordinate hangs off this entry's own
    // zero-size wrapper instead — visibly nowhere near the click, and empty in
    // every DSH release since 0.2.2-rc.2 dropped the old anchor rect.
    expect(menu.getAttribute('data-menu-anchor-point')).toBe('120,240')
    expect(menu.getAttribute('data-menu-contextual')).toBe('')
    // The row that owns the gesture takes the keyboard back when the card closes.
    expect(menu.getAttribute('data-menu-return-focus')).toBe('workspace:repo')
    expect(within(menu).getByText(messages.editWorkspace)).toBeDefined()
  })

  it('closes an open shared session menu before opening a local menu', async () => {
    const { services } = mountBrowser()
    await screen.findByText('repo')
    const row = document.querySelector('[data-row-key="workspace:repo"]') as Element
    await userEvent.click(rowButtons(row)[0] as HTMLElement)
    expect(services.closeSessionMenu).toHaveBeenCalled()
    expect(screen.queryByRole('menu', { hidden: true })).not.toBeNull()
  })

  it('closes its own menu before opening the shared session menu', async () => {
    const { services } = mountBrowser()
    await screen.findByText('named')
    const row = document.querySelector('[data-row-key="workspace:repo"]') as Element
    await userEvent.click(rowButtons(row)[0] as HTMLElement)
    expect(screen.queryByRole('menu', { hidden: true })).not.toBeNull()
    await userEvent.click(triggerOf('named') as HTMLElement)
    expect(screen.queryByRole('menu', { hidden: true })).toBeNull()
    expect(services.openSessionMenu).toHaveBeenCalledWith(
      { sessionId: 'named', displayTitle: 'named' },
      { x: expect.any(Number), y: expect.any(Number) },
    )
  })

  it('closes its own menu when another surface opens a session menu', async () => {
    const services = fakeServices()
    let active: SessionId | null = null
    const listeners = new Set<() => void>()
    services.sessionMenuOn = vi.fn(() => active)
    services.subscribeSessionMenu = vi.fn((listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    })
    services.openSessionMenu = vi.fn((target: { sessionId: string; displayTitle: string }) => {
      active = id(target.sessionId)
      for (const listener of listeners) listener()
    })
    mountBrowser(services)
    await screen.findByText('repo')
    const row = document.querySelector('[data-row-key="workspace:repo"]') as Element
    await userEvent.click(rowButtons(row)[0] as HTMLElement)
    expect(screen.queryByRole('menu', { hidden: true })).not.toBeNull()
    act(() => {
      services.openSessionMenu({ sessionId: id('named'), displayTitle: 'named' }, { x: 1, y: 2 })
    })
    await waitFor(() => {
      expect(screen.queryByRole('menu', { hidden: true })).toBeNull()
    })
  })

  it('opens the shipped Edit workspace dialog from the workspace menu', async () => {
    const services = fakeServices()
    mountBrowser(services)
    const row = (await screen.findByText('repo')).closest('[data-row-key]') as HTMLElement
    fireEvent.contextMenu(row, { clientX: 120, clientY: 240 })
    const menu = await screen.findByRole('menu', { hidden: true })
    expect(within(menu).getByText(messages.editWorkspace)).toBeDefined()
    await userEvent.click(within(menu).getByText(messages.editWorkspace))
    expect(services.editWorkspace).toHaveBeenCalledWith('repo')
    // The shipped dialog owns the fields, saving, validation, and failure copy.
    expect(screen.queryByRole('dialog', { hidden: true })).toBeNull()
  })

  it('asks before retrying a workspace inside the installation directory', async () => {
    const services = fakeServices()
    const path = '/Applications/DSH/workspace'
    services.pickDirectory = vi.fn().mockResolvedValue(path)
    services.createWorkspace = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error('withheld'), {
        name: 'WorkspaceCreateError',
        rpcError: { code: 'workspace/installation-directory', details: { path } },
      }))
      .mockResolvedValueOnce(workspaceView('inside', []))
    mountBrowser(services)
    await screen.findByText('Work')
    await userEvent.click(screen.getByRole('button', { name: messages.addWorkspace }))
    const dialog = await screen.findByRole('dialog', { hidden: true })
    expect(within(dialog).getByText(messages.installationDirectoryTitle)).toBeDefined()
    expect(within(dialog).getByText(messages.installationDirectoryBody)).toBeDefined()
    expect(services.createWorkspace).toHaveBeenCalledWith({ path })
    await userEvent.click(within(dialog).getByText(messages.installationDirectoryProceed))
    await waitFor(() => {
      expect(services.createWorkspace).toHaveBeenLastCalledWith({
        path, acceptInstallationDirectory: true,
      })
    })
    expect(services.startSession).toHaveBeenCalledWith('inside')
  })

  it('leaves a session row\'s menu to the shell instead of drawing one', async () => {
    mountBrowser()
    const row = (await screen.findByText('named')).closest('[data-row-key]') as HTMLElement
    fireEvent.contextMenu(row, { clientX: 40, clientY: 55 })
    // The row bound the shell's shared-menu trigger (see the session-actions
    // cases); this plugin draws no card of its own for a Session, which is what
    // keeps the menu identical to the shipped browser's.
    expect(boundTargets).toContainEqual({ kind: 'session', value: { sessionId: 'named', displayTitle: 'named' } })
    expect(screen.queryByRole('menu', { hidden: true })).toBeNull()
  })

  it('opens the workspace menu and moves the workspace out of its group', async () => {
    const { services } = mountBrowser()
    await screen.findByText('repo')
    const row = document.querySelector('[data-row-key="workspace:repo"]')
    expect(row).not.toBeNull()
    await userEvent.click(rowButtons(row as Element)[0] as HTMLElement)
    const menu = await screen.findByRole('menu', { hidden: true })
    expect(within(menu).getByText(messages.editWorkspace)).toBeDefined()
    await userEvent.click(within(menu).getByText(messages.removeFromGroup))
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ method: 'POST' }))
    })
    expect(services.editWorkspace).not.toHaveBeenCalled()
  })

  it('starts a session from the workspace menu', async () => {
    const { services } = mountBrowser()
    await screen.findByText('repo')
    const row = document.querySelector('[data-row-key="workspace:repo"]') as Element
    await userEvent.click(rowButtons(row)[1] as HTMLElement)
    expect(services.startSession).toHaveBeenCalledWith('repo')
  })

  it('confirms a workspace deletion through the modal', async () => {
    const { services } = mountBrowser()
    await screen.findByText('repo')
    const row = document.querySelector('[data-row-key="workspace:repo"]') as Element
    await userEvent.click(rowButtons(row)[0] as HTMLElement)
    const menu = await screen.findByRole('menu', { hidden: true })
    await userEvent.click(within(menu).getByText(messages.deleteWorkspace))
    const dialog = await screen.findByRole('dialog', { hidden: true })
    expect(within(dialog).getByText(messages.deleteWorkspace)).toBeDefined()
    await userEvent.click(within(dialog).getByText(messages.ok))
    await waitFor(() => { expect(services.deleteWorkspace).toHaveBeenCalledWith('repo') })
  })

  it('offers "move out of group" only where there is a group to leave', async () => {
    mountBrowser()
    // `other` belongs to no group, so the only entry that could address its
    // placement is "move to group"; `repo` sits in `Work` and keeps both.
    const ungroupedRow = (await screen.findByText('other')).closest('[data-row-key]') as Element
    await userEvent.click(rowButtons(ungroupedRow)[0] as HTMLElement)
    const menu = await screen.findByRole('menu', { hidden: true })
    expect(within(menu).queryByText(messages.removeFromGroup)).toBeNull()
    expect(within(menu).getByText(messages.moveToGroup)).toBeDefined()
  })

  it('gives a group name field the document cap', async () => {
    // A longer name would make every save of the document a 400, which the tree
    // could only show as a save that never settles.
    mountBrowser()
    await screen.findByText('Work')
    await chooseViewOption(messages.newGroup)
    const dialog = await screen.findByRole('dialog', { hidden: true })
    const field = within(dialog).getByLabelText(messages.nameGroup) as HTMLInputElement
    expect(field.getAttribute('maxlength')).toBe(String(MAX_GROUP_NAME_LENGTH))
  })

  it('collapses every workspace from the view menu', async () => {
    mountBrowser()
    await screen.findByText('repo')
    const viewButton = document.querySelector('.dwo-head-actions .dwo-icon-btn') as HTMLElement
    await userEvent.click(viewButton)
    const menu = await screen.findByRole('menu', { hidden: true })
    await userEvent.click(within(menu).getByText(messages.collapseAll))
    await waitFor(() => {
      const stored = storedExpansion()
      expect(stored['ws:repo']).toBe(false)
      expect(stored['g:g1']).toBe(false)
    })
  })

  it('drops disclosure choices for nodes that no longer exist', async () => {
    // Keyed for a group and a workspace the catalog does not have: the mirror
    // must not accumulate them forever.
    localStorage.setItem(EXPANSION_STORAGE_KEY, JSON.stringify({
      'g:g1': true,
      'ws:repo': false,
      'g:deleted': true,
      'ws:gone-away': false,
    }))
    mountBrowser()
    await screen.findByText('Work')
    await waitFor(() => {
      const stored = storedExpansion()
      expect(Object.keys(stored).toSorted()).toEqual(['g:g1', 'ws:repo'])
      expect(stored['g:g1']).toBe(true)
      expect(stored['ws:repo']).toBe(false)
    })
  })

  it('hides group actions the peer may not run', async () => {
    const services = fakeServices()
    services.canAccessSession = vi.fn(() => false)
    services.canAccessWorkspace = vi.fn(() => false)
    mountBrowser(services)
    await screen.findByText('Work')
    const groupRow = document.querySelector('[data-row-key="group:g1"]') as Element
    await userEvent.click(rowButtons(groupRow)[0] as HTMLElement)
    const menu = await screen.findByRole('menu', { hidden: true })
    expect(within(menu).queryByText(messages.archiveGroup)).toBeNull()
    expect(within(menu).queryByText(messages.deleteGroupWorkspaces)).toBeNull()
    expect(within(menu).getByText(messages.renameGroup)).toBeDefined()
  })

  it('keeps a failed workspace deletion in its group and reports the error', async () => {
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    const named = sessionRow('named')
    const repo = workspaceView('repo', ['named', 'blank-current'])
    const other = workspaceView('other', [])
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => ({
      ok: true,
      json: async () => (init?.method === 'POST'
        ? { version: 1, groups: [] }
        : { version: 1, groups: [{ id: 'g1', name: 'Work', workspaceIds: ['repo', 'other'] }] }),
    })))
    const services = fakeServices()
    services.deleteWorkspace = vi.fn(async (workspaceId: string) => {
      if (workspaceId === 'repo') throw new Error('denied')
    })
    render(<GroupedBrowser {...propsFor([repo, other], [current, named], services)} />)
    await screen.findByText('Work')
    const groupRow = document.querySelector('[data-row-key="group:g1"]') as Element
    await userEvent.click(rowButtons(groupRow)[0] as HTMLElement)
    const menu = await screen.findByRole('menu', { hidden: true })
    await userEvent.click(within(menu).getByText(messages.deleteGroupWorkspaces))
    const dialog = await screen.findByRole('dialog', { hidden: true })
    await userEvent.click(within(dialog).getByText(messages.ok))

    expect(await screen.findByText(messages.deleteGroupFailed(1))).toBeDefined()
    await waitFor(() => {
      expect(postedGroups().at(-1)).toEqual([
        { id: 'g1', name: 'Work', workspaceIds: ['repo'] },
      ])
    })
    expect(screen.getByRole('dialog', { hidden: true }).textContent)
      .toContain(messages.deleteGroupWorkspacesBody(1))
  })
})

/**
 * The catalog for the archived-row cases: one group holding one workspace with
 * a live session, an archived one, and the retained placeholder.
 *
 * The placeholder matters: it keeps `repo` open, which is the shipped resting
 * shape and what makes its session rows reachable at all.
 * @returns the recorded operations the mount exposes.
 */
function mountWithArchive() {
  const current = sessionRow('blank-current', {
    blank: true,
    retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
  })
  const named = sessionRow('named')
  const gone = sessionRow('gone')
  const repo = workspaceView('repo', ['named', 'gone', 'blank-current'])
  const services = fakeServices()
  render(<GroupedBrowser {...propsFor([repo], [current, named, gone], services, new Map(), ['gone'])} />)
  return services
}

/**
 * Choose one row of the view options menu.
 * @param label - the row's visible label.
 */
async function chooseViewOption(label: string): Promise<void> {
  const viewButton = document.querySelector('.dwo-head-actions .dwo-icon-btn') as HTMLElement
  await userEvent.click(viewButton)
  const menu = await screen.findByRole('menu', { hidden: true })
  await userEvent.click(within(menu).getByText(label))
  await waitFor(() => { expect(screen.queryByRole('menu', { hidden: true })).toBeNull() })
}

/**
 * Create one group through the view menu and its dialog.
 * @param name - the name to type into the field.
 */
async function createGroup(name: string): Promise<void> {
  await chooseViewOption(messages.newGroup)
  const dialog = await screen.findByRole('dialog', { hidden: true })
  await userEvent.type(within(dialog).getByLabelText(messages.nameGroup), name)
  await userEvent.click(within(dialog).getByText(messages.ok))
  await waitFor(() => { expect(screen.queryByRole('dialog', { hidden: true })).toBeNull() })
}

describe('GroupedBrowser archived rows', () => {
  it('hides an archived row by default', async () => {
    mountWithArchive()
    await screen.findByText('named')
    expect(screen.queryByText('gone')).toBeNull()
  })

  it('shows an archived row beside the live ones and restores it', async () => {
    const services = mountWithArchive()
    await screen.findByText('named')
    await chooseViewOption(messages.showArchived)
    expect(await screen.findByText('gone')).toBeDefined()
    // An archived row keeps its hover restore button instead of an archive one.
    const row = document.querySelector('[data-row-key="session:gone"]') as Element
    await userEvent.click(rowButton(row, messages.unarchive))
    await waitFor(() => { expect(services.unarchiveSession).toHaveBeenCalledWith('gone') })
    expect(services.archiveSession).not.toHaveBeenCalled()
  })

  it('does not open an archived row', async () => {
    const services = mountWithArchive()
    await screen.findByText('named')
    await chooseViewOption(messages.showArchived)
    await userEvent.click(await screen.findByText('gone'))
    expect(services.openSession).not.toHaveBeenCalled()
  })

  it('lists nothing but archived rows under the archived-only filter', async () => {
    mountWithArchive()
    await screen.findByText('named')
    await chooseViewOption(messages.onlyArchived)
    expect(await screen.findByText('gone')).toBeDefined()
    expect(screen.queryByText('named')).toBeNull()
    expect(screen.queryByText(messages.blankSession)).toBeNull()
  })

  it('offers the way back when nothing is archived', async () => {
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    const named = sessionRow('named')
    const repo = workspaceView('repo', ['named', 'blank-current'])
    render(<GroupedBrowser {...propsFor([repo], [current, named], fakeServices())} />)
    await screen.findByText('named')
    await chooseViewOption(messages.onlyArchived)
    expect(await screen.findByText(messages.archivedOnlyEmpty)).toBeDefined()
    await userEvent.click(screen.getByText(messages.viewOtherSessions))
    expect(await screen.findByText('named')).toBeDefined()
  })

  it('says "no matches" when the archive holds rows the query misses', async () => {
    mountWithArchive()
    await screen.findByText('named')
    await chooseViewOption(messages.onlyArchived)
    expect(await screen.findByText('gone')).toBeDefined()
    // `gone` is archived but does not match: the empty state must name the
    // search, not claim the archive is empty.
    await userEvent.click(document.querySelector('.dwo-search-btn') as HTMLElement)
    await userEvent.type(await screen.findByPlaceholderText(messages.search), 'zzz')
    expect(await screen.findByText(messages.noMatches)).toBeDefined()
    expect(screen.queryByText(messages.archivedOnlyEmpty)).toBeNull()
    expect(screen.queryByText(messages.viewOtherSessions)).toBeNull()
  })

  it('remembers the filter across a reload', async () => {
    mountWithArchive()
    await screen.findByText('named')
    await chooseViewOption(messages.onlyArchived)
    expect(localStorage.getItem(ARCHIVED_FILTER_STORAGE_KEY)).toBe('only')
  })

  it('archives a group counting only live, non-blank sessions', async () => {
    const services = mountWithArchive()
    await screen.findByText('repo')
    const groupRow = document.querySelector('[data-row-key="group:g1"]') as Element
    await userEvent.click(rowButtons(groupRow)[0] as HTMLElement)
    const menu = await screen.findByRole('menu', { hidden: true })
    await userEvent.click(within(menu).getByText(messages.archiveGroup))
    const dialog = await screen.findByRole('dialog', { hidden: true })
    // One live session: `gone` is already archived and the placeholder has no
    // content, so neither is promised nor touched.
    expect(within(dialog).getByText(messages.archiveGroupBody(1))).toBeDefined()
    await userEvent.click(within(dialog).getByText(messages.ok))
    await waitFor(() => { expect(services.archiveSession).toHaveBeenCalledWith('named') })
    expect(services.archiveSession).not.toHaveBeenCalledWith('gone')
    expect(services.archiveSession).not.toHaveBeenCalledWith('blank-current')
  })

  it('archives every live session in one workspace from its own menu', async () => {
    const services = mountWithArchive()
    await screen.findByText('repo')
    const workspaceRow = document.querySelector('[data-row-key="workspace:repo"]') as Element
    await userEvent.click(rowButtons(workspaceRow)[0] as HTMLElement)
    const menu = await screen.findByRole('menu', { hidden: true })
    await userEvent.click(within(menu).getByText(messages.archiveWorkspace))
    const dialog = await screen.findByRole('dialog', { hidden: true })
    expect(within(dialog).getByText(messages.archiveWorkspace)).toBeDefined()
    expect(within(dialog).getByText(messages.archiveWorkspaceBody(1))).toBeDefined()
    await userEvent.click(within(dialog).getByText(messages.ok))
    await waitFor(() => { expect(services.archiveSession).toHaveBeenCalledWith('named') })
    expect(services.archiveSession).not.toHaveBeenCalledWith('gone')
    expect(services.archiveSession).not.toHaveBeenCalledWith('blank-current')
  })

  it('asks before stopping running work for a workspace archive', async () => {
    const services = fakeServices()
    const refusal = archiveRefusal('named')
    services.archiveSession = vi.fn()
      .mockRejectedValueOnce(refusal)
      .mockResolvedValue(undefined)
    const named = sessionRow('named', { running: true })
    const repo = workspaceView('repo', ['named'])
    render(<GroupedBrowser {...propsFor([repo], [named], services)} />)
    await screen.findByText('repo')
    const workspaceRow = document.querySelector('[data-row-key="workspace:repo"]') as Element
    await userEvent.click(rowButtons(workspaceRow)[0] as HTMLElement)
    const menu = await screen.findByRole('menu', { hidden: true })
    await userEvent.click(within(menu).getByText(messages.archiveWorkspace))
    const dialog = await screen.findByRole('dialog', { hidden: true })
    expect(within(dialog).getByText(
      `${messages.archiveWorkspaceBody(1)} ${messages.archiveGroupRunning(1)}`,
    )).toBeDefined()
    await userEvent.click(within(dialog).getByText(messages.ok))
    await waitFor(() => {
      expect(services.archiveSession).toHaveBeenNthCalledWith(1, 'named')
      expect(services.archiveSession).toHaveBeenNthCalledWith(2, 'named', { stopActivity: true })
    })
  })

  it('asks before stopping running work, then archives', async () => {
    const services = fakeServices()
    // The Host's refusal shape: the class name and RPC code are what the
    // browser reads; class identity is not shared across bundles.
    const refusal = Object.assign(new Error('session-active'), {
      name: 'WorkspaceArchiveError',
      rpcError: {
        code: 'workspace/session-active',
        details: { sessionId: 'named', activity: [{ kind: 'turn' }] },
      },
    })
    services.archiveSession = vi.fn()
      .mockRejectedValueOnce(refusal)
      .mockResolvedValue(undefined)
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    const named = sessionRow('named')
    render(<GroupedBrowser {...propsFor([workspaceView('repo', ['named', 'blank-current'])], [current, named], services)} />)
    await screen.findByText('named')
    const row = document.querySelector('[data-row-key="session:named"]') as Element
    await userEvent.click(rowButton(row, messages.archiveSession))
    const dialog = await screen.findByRole('dialog', { hidden: true })
    expect(within(dialog).getByText(messages.archiveConfirmTitle)).toBeDefined()
    expect(within(dialog).getByText(messages.activityTurn)).toBeDefined()
    // Nothing was stopped before the operator confirmed.
    expect(services.archiveSession).toHaveBeenCalledTimes(1)
    await userEvent.click(within(dialog).getByText(messages.archiveConfirmAction))
    await waitFor(() => {
      expect(services.archiveSession).toHaveBeenNthCalledWith(1, 'named')
      expect(services.archiveSession).toHaveBeenNthCalledWith(2, 'named', { stopActivity: true })
    })
  })

  it('does not stop work for a failure that is not a running-work refusal', async () => {
    const services = fakeServices()
    services.archiveSession = vi.fn().mockRejectedValue(new Error('carrier down'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    const named = sessionRow('named')
    render(<GroupedBrowser {...propsFor([workspaceView('repo', ['named', 'blank-current'])], [current, named], services)} />)
    await screen.findByText('named')
    const row = document.querySelector('[data-row-key="session:named"]') as Element
    await userEvent.click(rowButton(row, messages.archiveSession))
    await waitFor(() => {
      expect(warn).toHaveBeenCalledWith('workspace-organize: archive refused', 'named', expect.any(Error))
    })
    expect(services.archiveSession).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog', { hidden: true })).toBeNull()
  })

  it('reports a refused restore instead of leaving it unhandled', async () => {
    const services = mountWithArchive()
    services.unarchiveSession = vi.fn().mockRejectedValue(new Error('carrier down'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await screen.findByText('named')
    await chooseViewOption(messages.showArchived)
    const row = document.querySelector('[data-row-key="session:gone"]') as Element
    await userEvent.click(rowButton(row, messages.unarchive))
    await waitFor(() => {
      expect(warn).toHaveBeenCalledWith('workspace-organize: restore refused', 'gone', expect.any(Error))
    })
  })
})

/**
 * A `fetch` double whose writes are held until the test settles them.
 *
 * The GET the browser opens with answers directly; each POST is recorded and left
 * pending, so a test can decide the order the Host answers in — and see whether
 * the client got that far at all.
 * @returns the write bodies in issue order, and one settle function per write.
 */
function heldWrites() {
  const bodies: string[] = []
  const settles: Array<(ok: boolean) => void> = []
  vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => {
    if (init?.method !== 'POST') {
      return Promise.resolve({
        ok: true,
        json: async () => ({ version: 1, groups: [{ id: 'g1', name: 'Work', workspaceIds: ['repo'] }] }),
      })
    }
    bodies.push(String(init.body))
    return new Promise((resolve) => {
      settles.push(ok => resolve({
        ok,
        status: ok ? 200 : 500,
        text: async () => (ok ? '' : 'invalid group document'),
      }))
    })
  }))
  return { bodies, settles }
}

/** The group names of the writes issued so far, newest group of each document. */
function writeNames(bodies: readonly string[]): Array<string | undefined> {
  return bodies.map((body) => {
    const doc = JSON.parse(body) as { groups: Array<{ name: string }> }
    return doc.groups.at(-1)?.name
  })
}

describe('GroupedBrowser saves', () => {
  it('issues one write at a time, in the order the edits were made', async () => {
    // The Host serializes by arrival, not by edit order, so two POSTs racing each
    // other can commit an older document last. The second edit must wait.
    const { bodies, settles } = heldWrites()
    mountBrowser()
    await screen.findByText('Work')
    await createGroup('First')
    await createGroup('Second')
    expect(settles).toHaveLength(1)
    await act(async () => { settles[0]?.(true) })
    await waitFor(() => { expect(settles).toHaveLength(2) })
    expect(writeNames(bodies)).toEqual(['First', 'Second'])
  })

  it('stops saying "saving" only when the last write answers', async () => {
    const { settles } = heldWrites()
    mountBrowser()
    await screen.findByText('Work')
    await createGroup('First')
    await createGroup('Second')
    // The first answer says nothing about the edit still waiting behind it.
    await act(async () => { settles[0]?.(true) })
    await waitFor(() => { expect(settles).toHaveLength(2) })
    expect(document.querySelector('.dwo-saving')).not.toBeNull()
    await act(async () => { settles[1]?.(true) })
    await waitFor(() => { expect(document.querySelector('.dwo-saving')).toBeNull() })
  })

  it('shows a retry control when the last write fails', async () => {
    const { settles } = heldWrites()
    mountBrowser()
    await screen.findByText('Work')
    await createGroup('First')
    await createGroup('Second')
    await act(async () => { settles[0]?.(true) })
    await waitFor(() => { expect(settles).toHaveLength(2) })
    await act(async () => { settles[1]?.(false) })
    await waitFor(() => { expect(document.querySelector('.dwo-save-failed')).not.toBeNull() })
    expect(document.querySelector('.dwo-saving')).toBeNull()
    // The retry control says why the Host refused the document, not just that
    // it did: a bare "not saved" cannot be acted on.
    const label = document.querySelector('.dwo-save-failed')
      ?.closest('[data-tooltip]')?.getAttribute('data-tooltip') ?? ''
    expect(label).toContain('HTTP 500')
    expect(label).toContain('invalid group document')
  })
})

describe('GroupedBrowser rail', () => {
  it('renders the two rail controls instead of the tree', async () => {
    const props = propsFor(
      [workspaceView('repo', ['named'])],
      [sessionRow('named')],
      fakeServices(),
      new Map(),
      [],
      'ready',
      false,
    )
    render(<GroupedBrowser {...props} />)
    await waitFor(() => { expect(document.querySelector('.dwo-browse.rail')).not.toBeNull() })
    expect(screen.queryByRole('tree')).toBeNull()
    expect(screen.queryByText('repo')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: messages.addWorkspace }))
    await userEvent.click(screen.getByRole('button', { name: messages.search }))
    expect(props.expandSidebar).toHaveBeenCalledTimes(2)
  })
})

describe('GroupedBrowser loading', () => {
  it('does not offer a new group before the document arrives', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)))
    render(<GroupedBrowser {...propsFor([], [], fakeServices())} />)
    await screen.findByText(messages.loading)
    await userEvent.click(document.querySelector('.dwo-head-actions .dwo-icon-btn') as HTMLElement)
    const item = await screen.findByText(messages.newGroup)
    expect((item.closest('button') as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('GroupedBrowser labels', () => {
  it('shows Untitled for a session with no stored title and the default workspace name', async () => {
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    const auto = sessionRow('auto', { title: undefined })
    const workspace = workspaceView('default-workspace', ['auto', 'blank-current'])
    render(<GroupedBrowser {...propsFor([workspace], [current, auto], fakeServices())} />)
    expect(await screen.findByText(messages.defaultWorkspace)).toBeDefined()
    expect(await screen.findByText(messages.untitled)).toBeDefined()
  })

  it('renders the copy of the language the locale seat selects', async () => {
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    const repo = workspaceView('repo', ['blank-current'])
    const props = propsFor([repo], [current], fakeServices())
    render(<GroupedBrowser {...props} t={translate('zh')} />)
    expect(await screen.findByText('工作区')).toBeDefined()
    expect(await screen.findByText('新会话')).toBeDefined()
  })
})

describe('GroupedBrowser stop-and-archive consent', () => {
  it('asks again for a session that started running after the dialog opened', async () => {
    const services = fakeServices()
    services.archiveSession = vi.fn((sessionId: string, options?: { stopActivity?: boolean }) => {
      if (options?.stopActivity === true) return Promise.resolve()
      // `run` was running when the dialog opened and may be stopped; `idle`
      // started running while it was up, so this refusal must ask again.
      return Promise.reject(archiveRefusal(sessionId))
    })
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    const run = sessionRow('run')
    const idle = sessionRow('idle')
    const repo = workspaceView('repo', ['run', 'idle', 'blank-current'])
    const statuses: SessionStatusSnapshot = new Map([
      [id('run'), {
        running: true, pendingInteraction: undefined, completionUnread: false, completionFailed: false,
      }],
      [id('idle'), {
        running: false, pendingInteraction: undefined, completionUnread: false, completionFailed: false,
      }],
    ])
    render(<GroupedBrowser {...propsFor([repo], [current, run, idle], services, statuses)} />)
    await screen.findByText('Work')
    const groupRow = document.querySelector('[data-row-key="group:g1"]') as Element
    await userEvent.click(rowButtons(groupRow)[0] as HTMLElement)
    const menu = await screen.findByRole('menu', { hidden: true })
    await userEvent.click(within(menu).getByText(messages.archiveGroup))
    const dialog = await screen.findByRole('dialog', { hidden: true })
    expect(within(dialog).getByText(
      `${messages.archiveGroupBody(2)} ${messages.archiveGroupRunning(1)}`,
    )).toBeDefined()
    await userEvent.click(within(dialog).getByText(messages.ok))
    await waitFor(() => {
      expect(services.archiveSession).toHaveBeenCalledWith('run', { stopActivity: true })
    })
    expect(services.archiveSession).not.toHaveBeenCalledWith('idle', { stopActivity: true })
    const followUp = await screen.findByText(messages.archiveRefusedBody(1))
    const followDialog = followUp.closest('[role="dialog"]') as HTMLElement
    expect(within(followDialog).getByText('idle')).toBeDefined()
    await userEvent.click(within(followDialog).getByText(messages.archiveConfirmAction))
    await waitFor(() => {
      expect(services.archiveSession).toHaveBeenCalledWith('idle', { stopActivity: true })
    })
  })

  it('asks again for background work the dialog did not know was running', async () => {
    const services = fakeServices()
    const activity = [
      { kind: 'job', items: [1] },
      { kind: 'schedule', items: [1, 2] },
    ]
    services.archiveSession = vi.fn((sessionId: string, options?: { stopActivity?: boolean }) => (
      sessionId === 'named' && options?.stopActivity !== true
        ? Promise.reject(archiveRefusal('named', activity))
        : Promise.resolve()
    ))
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    const named = sessionRow('named')
    render(<GroupedBrowser {...propsFor(
      [workspaceView('repo', ['named', 'blank-current'])], [current, named], services,
    )} />)
    await screen.findByText('repo')
    const workspaceRow = document.querySelector('[data-row-key="workspace:repo"]') as Element
    await userEvent.click(rowButtons(workspaceRow)[0] as HTMLElement)
    const menu = await screen.findByRole('menu', { hidden: true })
    await userEvent.click(within(menu).getByText(messages.archiveWorkspace))
    const dialog = await screen.findByRole('dialog', { hidden: true })
    await userEvent.click(within(dialog).getByText(messages.ok))

    const followUp = await screen.findByText(messages.archiveRefusedBody(1))
    const followDialog = followUp.closest('[role="dialog"]') as HTMLElement
    expect(within(followDialog).getByText(messages.activityJob(1))).toBeDefined()
    expect(within(followDialog).getByText(messages.activitySchedule(2))).toBeDefined()
    await userEvent.click(within(followDialog).getByText(messages.archiveConfirmAction))
    await waitFor(() => {
      expect(services.archiveSession).toHaveBeenLastCalledWith('named', { stopActivity: true })
    })
    expect(services.archiveSession).toHaveBeenCalledTimes(3)
  })

  it('asks again when a running session reports new background work', async () => {
    const services = fakeServices()
    const run = sessionRow('run')
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    const activity = [{ kind: 'turn' }, { kind: 'job', items: [1] }]
    services.archiveSession = vi.fn((sessionId: string, options?: { stopActivity?: boolean }) => (
      sessionId === 'run' && options?.stopActivity !== true
        ? Promise.reject(archiveRefusal('run', activity))
        : Promise.resolve()
    ))
    const statuses: SessionStatusSnapshot = new Map([
      [id('run'), {
        running: true, pendingInteraction: undefined, completionUnread: false, completionFailed: false,
      }],
    ])
    render(<GroupedBrowser {...propsFor(
      [workspaceView('repo', ['run', 'blank-current'])], [current, run], services, statuses,
    )} />)
    await screen.findByText('repo')
    const workspaceRow = document.querySelector('[data-row-key="workspace:repo"]') as Element
    await userEvent.click(rowButtons(workspaceRow)[0] as HTMLElement)
    const menu = await screen.findByRole('menu', { hidden: true })
    await userEvent.click(within(menu).getByText(messages.archiveWorkspace))
    const dialog = await screen.findByRole('dialog', { hidden: true })
    await userEvent.click(within(dialog).getByText(messages.ok))

    const followUp = await screen.findByText(messages.archiveRefusedBody(1))
    const followDialog = followUp.closest('[role="dialog"]') as HTMLElement
    expect(within(followDialog).getByText(messages.activityJob(1))).toBeDefined()
    expect(services.archiveSession).not.toHaveBeenCalledWith('run', { stopActivity: true })
    await userEvent.click(within(followDialog).getByText(messages.archiveConfirmAction))
    await waitFor(() => {
      expect(services.archiveSession).toHaveBeenLastCalledWith('run', { stopActivity: true })
    })
  })

  it('asks again when a confirmed refusal now reports a schedule', async () => {
    const services = fakeServices()
    const named = sessionRow('named')
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    let noStopCalls = 0
    services.archiveSession = vi.fn((sessionId: string, options?: { stopActivity?: boolean }) => {
      if (sessionId !== 'named' || options?.stopActivity === true) return Promise.resolve()
      noStopCalls += 1
      return Promise.reject(archiveRefusal('named', noStopCalls === 1
        ? [{ kind: 'job', items: [1] }]
        : [{ kind: 'job', items: [1] }, { kind: 'schedule', items: [1] }]))
    })
    render(<GroupedBrowser {...propsFor(
      [workspaceView('repo', ['named', 'blank-current'])], [current, named], services,
    )} />)
    await screen.findByText('repo')
    const workspaceRow = document.querySelector('[data-row-key="workspace:repo"]') as Element
    await userEvent.click(rowButtons(workspaceRow)[0] as HTMLElement)
    const menu = await screen.findByRole('menu', { hidden: true })
    await userEvent.click(within(menu).getByText(messages.archiveWorkspace))
    const dialog = await screen.findByRole('dialog', { hidden: true })
    await userEvent.click(within(dialog).getByText(messages.ok))
    const followUp = await screen.findByText(messages.archiveRefusedBody(1))
    await userEvent.click(within(followUp.closest('[role="dialog"]') as HTMLElement)
      .getByText(messages.archiveConfirmAction))

    expect(await screen.findByText(messages.activitySchedule(1))).toBeDefined()
    expect(services.archiveSession).not.toHaveBeenCalledWith('named', { stopActivity: true })
    const reconfirm = screen.getByRole('dialog', { hidden: true })
    await userEvent.click(within(reconfirm).getByText(messages.archiveConfirmAction))
    await waitFor(() => {
      expect(services.archiveSession).toHaveBeenLastCalledWith('named', { stopActivity: true })
    })
    expect(noStopCalls).toBe(3)
  })

  it('sends stop after an empty activity refusal is confirmed', async () => {
    const services = fakeServices()
    const named = sessionRow('named')
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    services.archiveSession = vi.fn((sessionId: string, options?: { stopActivity?: boolean }) => (
      sessionId === 'named' && options?.stopActivity !== true
        ? Promise.reject(archiveRefusal('named', []))
        : Promise.resolve()
    ))
    render(<GroupedBrowser {...propsFor(
      [workspaceView('repo', ['named', 'blank-current'])], [current, named], services,
    )} />)
    await screen.findByText('repo')
    const workspaceRow = document.querySelector('[data-row-key="workspace:repo"]') as Element
    await userEvent.click(rowButtons(workspaceRow)[0] as HTMLElement)
    const menu = await screen.findByRole('menu', { hidden: true })
    await userEvent.click(within(menu).getByText(messages.archiveWorkspace))
    const dialog = await screen.findByRole('dialog', { hidden: true })
    await userEvent.click(within(dialog).getByText(messages.ok))
    const followUp = await screen.findByText(messages.archiveRefusedBody(1))
    await userEvent.click(within(followUp.closest('[role="dialog"]') as HTMLElement)
      .getByText(messages.archiveConfirmAction))
    await waitFor(() => {
      expect(services.archiveSession).toHaveBeenLastCalledWith('named', { stopActivity: true })
    })
  })

  it('archives hidden side and subagent workspace members with the visible ones', async () => {
    const services = fakeServices()
    const named = sessionRow('named')
    const side = sessionRow('side', { origin: 'side', parentId: id('named') })
    const child = sessionRow('child', { origin: 'subagent', parentId: id('named') })
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    services.archiveSession = vi.fn((sessionId: string, options?: { stopActivity?: boolean }) => (
      sessionId === 'side' && options?.stopActivity !== true
        ? Promise.reject(archiveRefusal(sessionId))
        : Promise.resolve()
    ))
    const statuses: SessionStatusSnapshot = new Map([
      [id('side'), {
        running: true, pendingInteraction: undefined, completionUnread: false, completionFailed: false,
      }],
    ])
    render(<GroupedBrowser {...propsFor(
      [workspaceView('repo', ['named', 'side', 'child', 'blank-current'])],
      [current, named, side, child],
      services,
      statuses,
    )} />)
    await screen.findByText('repo')
    const workspaceRow = document.querySelector('[data-row-key="workspace:repo"]') as Element
    await userEvent.click(rowButtons(workspaceRow)[0] as HTMLElement)
    const menu = await screen.findByRole('menu', { hidden: true })
    await userEvent.click(within(menu).getByText(messages.archiveWorkspace))
    const dialog = await screen.findByRole('dialog', { hidden: true })
    expect(within(dialog).getByText(
      `${messages.archiveWorkspaceBody(3)} ${messages.archiveGroupRunning(1)}`,
    )).toBeDefined()
    await userEvent.click(within(dialog).getByText(messages.ok))
    await waitFor(() => {
      expect(services.archiveSession).toHaveBeenCalledWith('named')
      expect(services.archiveSession).toHaveBeenCalledWith('child')
      expect(services.archiveSession).toHaveBeenCalledWith('side', { stopActivity: true })
    })
    expect(services.archiveSession).not.toHaveBeenCalledWith('blank-current')
  })

  it('keeps a failed archive in the dialog and retries only the failed Session', async () => {
    const services = fakeServices()
    const named = sessionRow('named')
    const other = sessionRow('other')
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    let stopAttempts = 0
    const archiveSession = vi.fn(async (sessionId: string, options?: { stopActivity?: boolean }) => {
      if (sessionId !== 'named') return
      if (options?.stopActivity !== true) throw archiveRefusal(sessionId)
      stopAttempts += 1
      if (stopAttempts === 1) throw new Error('offline')
    })
    services.archiveSession = archiveSession
    render(<GroupedBrowser {...propsFor(
      [workspaceView('repo', ['named', 'other', 'blank-current'])],
      [current, named, other],
      services,
    )} />)
    await screen.findByText('repo')
    const workspaceRow = document.querySelector('[data-row-key="workspace:repo"]') as Element
    await userEvent.click(rowButtons(workspaceRow)[0] as HTMLElement)
    const menu = await screen.findByRole('menu', { hidden: true })
    await userEvent.click(within(menu).getByText(messages.archiveWorkspace))
    const dialog = await screen.findByRole('dialog', { hidden: true })
    await userEvent.click(within(dialog).getByText(messages.ok))

    const followUp = await screen.findByText(messages.archiveRefusedBody(1))
    const followDialog = followUp.closest('[role="dialog"]') as HTMLElement
    await userEvent.click(within(followDialog).getByText(messages.archiveConfirmAction))
    expect(await screen.findByText(messages.archiveRetryFailed(1))).toBeDefined()
    const failedDialog = screen.getByRole('dialog', { hidden: true })
    expect(within(failedDialog).getByText(messages.archiveRetryTitle)).toBeDefined()
    expect(within(failedDialog).getByText(/offline/)).toBeDefined()
    expect(within(failedDialog).getByText('named')).toBeDefined()

    await userEvent.click(within(failedDialog).getByText(messages.retry))
    // A retry never reuses the old stop approval: it calls the ordinary archive
    // action again and a new refusal must be confirmed once more.
    await waitFor(() => {
      expect(archiveSession).toHaveBeenCalledTimes(5)
      expect(archiveSession).toHaveBeenLastCalledWith('named')
    })
    const reconfirm = await screen.findByText(messages.archiveRefusedBody(1))
    await userEvent.click(within(reconfirm.closest('[role="dialog"]') as HTMLElement)
      .getByText(messages.archiveConfirmAction))
    await waitFor(() => {
      expect(archiveSession).toHaveBeenCalledTimes(7)
      expect(archiveSession).toHaveBeenLastCalledWith('named', { stopActivity: true })
    })
    // The Session that succeeded is not archived again.
    expect(archiveSession.mock.calls.filter(([sessionId]) => sessionId === 'other')).toHaveLength(1)
    await waitFor(() => { expect(screen.queryByRole('dialog', { hidden: true })).toBeNull() })
  })

  it('names every family of running work the Host reports', async () => {
    const services = fakeServices()
    services.archiveSession = vi.fn().mockRejectedValue(archiveRefusal('named', [
      { kind: 'turn' },
      { kind: 'subagent', items: [1, 2] },
      { kind: 'job', items: [1] },
      { kind: 'schedule', items: [1, 2, 3] },
      // A family this plugin has no copy for keeps the generic line rather than
      // printing a raw kind, and an absent `items` counts as the one item it
      // names.
      { kind: 'invented' },
    ]))
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    const named = sessionRow('named')
    render(<GroupedBrowser {...propsFor([workspaceView('repo', ['named', 'blank-current'])], [current, named], services)} />)
    await screen.findByText('named')
    const row = document.querySelector('[data-row-key="session:named"]') as Element
    await userEvent.click(rowButton(row, messages.archiveSession))
    const dialog = await screen.findByRole('dialog', { hidden: true })
    expect(within(dialog).getByText(messages.activityTurn)).toBeDefined()
    expect(within(dialog).getByText(messages.activitySubagent(2))).toBeDefined()
    expect(within(dialog).getByText(messages.activityJob(1))).toBeDefined()
    expect(within(dialog).getByText(messages.activitySchedule(3))).toBeDefined()
    expect(within(dialog).getByText(messages.activityOther(1))).toBeDefined()
  })

})

describe('GroupedBrowser save retry', () => {
  it('re-sends the newest document from the header control', async () => {
    const { settles } = heldWrites()
    mountBrowser()
    await screen.findByText('Work')
    await createGroup('First')
    await act(async () => { settles[0]?.(false) })
    const retry = await screen.findByRole('button', { name: messages.retrySave })
    await userEvent.click(retry)
    await waitFor(() => { expect(settles).toHaveLength(2) })
    await act(async () => { settles[1]?.(true) })
    await waitFor(() => { expect(document.querySelector('.dwo-save-failed')).toBeNull() })
  })
})

describe('GroupedBrowser archived-only listing', () => {
  it('drops a workspace with no archived row', async () => {
    const current = sessionRow('blank-current', {
      blank: true,
      retainedBy: { mainView: 1 } as SessionSummary['retainedBy'],
    })
    const named = sessionRow('named')
    const gone = sessionRow('gone')
    const repo = workspaceView('repo', ['named', 'gone', 'blank-current'])
    const other = workspaceView('other', ['named'])
    render(<GroupedBrowser {...propsFor([repo, other], [current, named, gone], fakeServices(), new Map(), ['gone'])} />)
    await chooseViewOption(messages.onlyArchived)
    expect(await screen.findByText('repo')).toBeDefined()
    expect(screen.queryByText('other')).toBeNull()
  })
})

/** A DataTransfer stand-in: jsdom has no constructor and the tree only reads setData's result. */
function dragData(): DataTransfer {
  const store = new Map<string, string>()
  return {
    effectAllowed: 'uninitialized',
    dropEffect: 'none',
    setData(type: string, value: string) { store.set(type, value) },
    getData(type: string) { return store.get(type) ?? '' },
  } as unknown as DataTransfer
}

/** One row by its published key. */
function rowOf(key: string): HTMLElement {
  const row = document.querySelector(`[data-row-key="${key}"]`)
  expect(row).not.toBeNull()
  return row as HTMLElement
}

/** Give a row a measurable box, since jsdom lays every element out at zero. */
function layout(row: Element, top = 100, height = 34): void {
  row.getBoundingClientRect = () => ({
    top, height, bottom: top + height, left: 0, right: 240, width: 240, x: 0, y: top,
    toJSON: () => ({}),
  }) as DOMRect
}

/** Every group document the client posted, in issue order. */
function postedGroups(): WorkspaceGroup[][] {
  return vi.mocked(fetch).mock.calls
    .filter(([, init]) => init?.method === 'POST')
    .map(([, init]) => (JSON.parse(String(init?.body)) as { groups: WorkspaceGroup[] }).groups)
}

/** The two-group catalog the drag cases share. */
function twoGroups(): WorkspaceGroup[] {
  return [
    { id: 'g1', name: 'Work', workspaceIds: ['repo'] },
    { id: 'g2', name: 'Archive', workspaceIds: ['alpha'] },
  ]
}

/**
 * Workspace-row dragging, mounted against the primitives double.
 *
 * jsdom implements no native drag gesture, so these cases drive the same DOM
 * events the browser would and assert the two things the plugin owns: which
 * marker each drop target publishes, and what document the drop saves.
 */
describe('GroupedBrowser workspace drag', () => {
  beforeEach(() => {
    // jsdom ships no DragEvent, and Testing Library's Event fallback drops the
    // pointer coordinates from the init — exactly the values the row-half math
    // reads. A MouseEvent subclass restores the browser's shape.
    vi.stubGlobal('DragEvent', class DragEvent extends MouseEvent {})
    dragPreviewCalls.start = 0
    dragPreviewCalls.clear = 0
  })

  const repo = workspaceView('repo', ['named'])
  const alpha = workspaceView('alpha', ['alpha-session'])
  const other = workspaceView('other', [])

  /** Mount the catalog every drag case shares: two groups and one loose Workspace. */
  function mountDragTree(groups: WorkspaceGroup[]): void {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => ({
      ok: true,
      json: async () => (init?.method === 'POST' ? { version: 1, groups: [] } : { version: 1, groups }),
    })))
    render(<GroupedBrowser {...propsFor(
      [repo, alpha, other],
      [sessionRow('named'), sessionRow('alpha-session')],
      fakeServices(),
    )} />)
  }

  it('makes each workspace row a drag source and each grouped row an insert target', async () => {
    mountDragTree(twoGroups())
    await screen.findByText('repo')
    const grouped = rowOf('workspace:repo')
    expect(grouped.getAttribute('draggable')).toBe('true')
    expect(grouped.dataset.dropGroup).toBe('g1')
    expect(grouped.dataset.dropWorkspace).toBe('repo')
    // The ungrouped list has no stored order, so its rows are sources only.
    const loose = rowOf('workspace:other')
    expect(loose.getAttribute('draggable')).toBe('true')
    expect(loose.dataset.dropWorkspace).toBeUndefined()
    expect(rowOf('group:g1').dataset.dropGroup).toBe('g1')
  })

  it('appends a workspace to the group header it is dropped on', async () => {
    mountDragTree(twoGroups())
    await screen.findByText('repo')
    const transfer = dragData()
    fireEvent.dragStart(rowOf('workspace:repo'), { dataTransfer: transfer })
    const target = rowOf('group:g2')
    fireEvent.dragOver(target, { clientY: 110, dataTransfer: transfer })
    expect(target.className).toContain('drop-into')
    fireEvent.drop(target, { clientY: 110, dataTransfer: transfer })
    await waitFor(() => { expect(postedGroups()).toHaveLength(1) })
    expect(postedGroups()[0]).toEqual([
      { id: 'g1', name: 'Work', workspaceIds: [] },
      { id: 'g2', name: 'Archive', workspaceIds: ['alpha', 'repo'] },
    ])
    // The release ends the drag, so the way out disappears with it.
    expect(document.querySelector('[data-drop-ungrouped]')).toBeNull()
  })

  it('inserts before the row it is dropped above', async () => {
    mountDragTree(twoGroups())
    await screen.findByText('alpha')
    const transfer = dragData()
    fireEvent.dragStart(rowOf('workspace:repo'), { dataTransfer: transfer })
    const target = rowOf('workspace:alpha')
    layout(target)
    fireEvent.dragOver(target, { clientY: 105, dataTransfer: transfer })
    expect(target.className).toContain('drop-before')
    fireEvent.drop(target, { clientY: 105, dataTransfer: transfer })
    await waitFor(() => { expect(postedGroups()).toHaveLength(1) })
    expect(postedGroups()[0]?.[1]?.workspaceIds).toEqual(['repo', 'alpha'])
  })

  it('reorders inside one group from the row half the pointer is in', async () => {
    mountDragTree([{ id: 'g1', name: 'Work', workspaceIds: ['repo', 'alpha'] }])
    await screen.findByText('alpha')
    const transfer = dragData()
    fireEvent.dragStart(rowOf('workspace:repo'), { dataTransfer: transfer })
    const target = rowOf('workspace:alpha')
    layout(target)
    fireEvent.dragOver(target, { clientY: 130, dataTransfer: transfer })
    expect(target.className).toContain('drop-after')
    fireEvent.drop(target, { clientY: 130, dataTransfer: transfer })
    await waitFor(() => { expect(postedGroups()).toHaveLength(1) })
    expect(postedGroups()[0]?.[0]?.workspaceIds).toEqual(['alpha', 'repo'])
  })

  it('offers the way out only while a grouped row is dragging, and ungroups on drop', async () => {
    mountDragTree(twoGroups())
    await screen.findByText('repo')
    // An ungrouped source has nothing to leave, so the strip stays away.
    fireEvent.dragStart(rowOf('workspace:other'), { dataTransfer: dragData() })
    expect(document.querySelector('[data-drop-ungrouped]')).toBeNull()
    fireEvent.dragEnd(rowOf('workspace:other'))

    const transfer = dragData()
    fireEvent.dragStart(rowOf('workspace:repo'), { dataTransfer: transfer })
    const strip = document.querySelector('[data-drop-ungrouped]') as HTMLElement
    expect(strip).not.toBeNull()
    expect(strip.textContent).toContain(messages.removeFromGroup)
    fireEvent.dragOver(strip, { clientY: 5, dataTransfer: transfer })
    expect(strip.className).toContain('drop-into')
    fireEvent.drop(strip, { clientY: 5, dataTransfer: transfer })
    await waitFor(() => { expect(postedGroups()).toHaveLength(1) })
    expect(postedGroups()[0]?.[0]?.workspaceIds).toEqual([])
    expect(document.querySelector('[data-drop-ungrouped]')).toBeNull()
  })

  it('accepts a drop on an empty group\'s hint', async () => {
    mountDragTree([...twoGroups(), { id: 'g3', name: 'Empty', workspaceIds: [] }])
    await screen.findByText('Empty')
    const hint = screen.getByText(messages.emptyGroup) as HTMLElement
    expect(hint.dataset.dropGroup).toBe('g3')
    const transfer = dragData()
    fireEvent.dragStart(rowOf('workspace:other'), { dataTransfer: transfer })
    fireEvent.dragOver(hint, { clientY: 5, dataTransfer: transfer })
    expect(hint.className).toContain('drop-into')
    fireEvent.drop(hint, { clientY: 5, dataTransfer: transfer })
    await waitFor(() => { expect(postedGroups()).toHaveLength(1) })
    expect(postedGroups()[0]?.[2]?.workspaceIds).toEqual(['other'])
  })

  it('inserts an ungrouped workspace above a grouped row', async () => {
    mountDragTree(twoGroups())
    await screen.findByText('alpha')
    const transfer = dragData()
    fireEvent.dragStart(rowOf('workspace:other'), { dataTransfer: transfer })
    const target = rowOf('workspace:alpha')
    layout(target)
    fireEvent.dragOver(target, { clientY: 105, dataTransfer: transfer })
    fireEvent.drop(target, { clientY: 105, dataTransfer: transfer })
    await waitFor(() => { expect(postedGroups()).toHaveLength(1) })
    expect(postedGroups()[0]?.[1]?.workspaceIds).toEqual(['other', 'alpha'])
  })

  it('does not save a drop on inert chrome', async () => {
    mountDragTree(twoGroups())
    await screen.findByText('repo')
    const transfer = dragData()
    fireEvent.dragStart(rowOf('workspace:repo'), { dataTransfer: transfer })
    fireEvent.drop(document.querySelector('.dwo-header') as HTMLElement, {
      clientY: 5,
      dataTransfer: transfer,
    })
    await act(async () => undefined)
    expect(postedGroups()).toHaveLength(0)
  })

  it('clears the marker when the pointer leaves a drop target', async () => {
    mountDragTree(twoGroups())
    await screen.findByText('repo')
    const transfer = dragData()
    fireEvent.dragStart(rowOf('workspace:repo'), { dataTransfer: transfer })
    const target = rowOf('group:g2')
    fireEvent.dragOver(target, { clientY: 5, dataTransfer: transfer })
    expect(target.className).toContain('drop-into')
    fireEvent.dragOver(document.querySelector('.dwo-header') as HTMLElement, {
      clientY: 5,
      dataTransfer: transfer,
    })
    expect(target.className).not.toContain('drop-into')
  })

  it('clears the preview on a resolved drop, not only on dragend', async () => {
    mountDragTree(twoGroups())
    await screen.findByText('repo')
    const transfer = dragData()
    fireEvent.dragStart(rowOf('workspace:repo'), { dataTransfer: transfer })
    expect(dragPreviewCalls.start).toBe(1)
    // A drop alone never fires dragend in jsdom; the resolved path has to clear
    // the preview itself, or it outlives a source row that React remounted.
    fireEvent.drop(rowOf('group:g2'), { clientY: 5, dataTransfer: transfer })
    expect(dragPreviewCalls.clear).toBe(1)
    await waitFor(() => { expect(postedGroups()).toHaveLength(1) })
  })

  it('opens a collapsed group when a row is dropped on its header', async () => {
    localStorage.setItem(EXPANSION_STORAGE_KEY, JSON.stringify({ 'g:g2': false }))
    mountDragTree(twoGroups())
    await screen.findByText('repo')
    // A folded group hides the rows that would otherwise show the append landed.
    expect(document.querySelector('[data-row-key="workspace:alpha"]')).toBeNull()
    const transfer = dragData()
    fireEvent.dragStart(rowOf('workspace:repo'), { dataTransfer: transfer })
    fireEvent.drop(rowOf('group:g2'), { clientY: 5, dataTransfer: transfer })
    await waitFor(() => { expect(storedExpansion()['g:g2']).toBe(true) })
    await screen.findByText('alpha')
    expect(postedGroups()[0]?.[1]?.workspaceIds).toEqual(['alpha', 'repo'])
  })

  it('does not save a drop back on the dragged row itself', async () => {
    mountDragTree(twoGroups())
    await screen.findByText('repo')
    const transfer = dragData()
    const source = rowOf('workspace:repo')
    fireEvent.dragStart(source, { dataTransfer: transfer })
    layout(source)
    fireEvent.dragOver(source, { clientY: 105, dataTransfer: transfer })
    expect(source.className).not.toContain('drop-')
    fireEvent.drop(source, { clientY: 105, dataTransfer: transfer })
    await act(async () => undefined)
    expect(postedGroups()).toHaveLength(0)
  })

  it('clears the source state and the way out when the drag ends', async () => {
    mountDragTree(twoGroups())
    await screen.findByText('repo')
    const source = rowOf('workspace:repo')
    fireEvent.dragStart(source, { dataTransfer: dragData() })
    expect(source.className).toContain('dragging')
    expect(document.querySelector('[data-drop-ungrouped]')).not.toBeNull()
    fireEvent.dragEnd(source)
    expect(source.className).not.toContain('dragging')
    expect(document.querySelector('[data-drop-ungrouped]')).toBeNull()
  })
})
