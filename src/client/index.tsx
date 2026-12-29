/**
 * Client half of dsh-workspace-organize.
 *
 * Shadows the shipped `sidebar.workspaces` browser: the entry is registered at
 * `priority: -100`, and a single slot renders the lowest-priority live entry, so
 * the shipped entry stays registered — its declared child slots survive — while
 * this component wins the render. The tree is group > workspace > session.
 *
 * A shadowing entry receives only the owner share and the framework's standard
 * hooks; the official entry's injected action face is NOT forwarded. Every
 * business operation therefore resolves an official client service through
 * `ctx` at call time and arrives as this entry's own injected face.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { WorkspaceId } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { Component, type ErrorInfo, type ReactNode } from 'react'
// Load the slot-map, the shared-menu service and the standard-hook augmentations
// the browser composes from.
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
// `useSessionStatus` moved from ui-session to ui-session-status in 0.3.0. Both
// imports are type-only; the 0.2.2 build shims the second one in `types/`.
import type {} from '@deepseek-ai/dsh-client-ui-session-status/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { GroupedBrowser } from './Browser.tsx'
import { EN_DICT, LOCALE_NS, ZH_DICT } from './i18n.ts'
import type { OrganizeBrowserInjected, OrganizeBrowserProps, Services } from './contract.ts'

/** Required services: the render ledger and the locale registry. */
export const inject = ['slots', 'locale']

/**
 * Loud-failure guard. A render crash in this entry makes the slot abdicate and
 * fall back to the shipped browser — and abdication unmounts the crashing
 * boundary together with its `data-slot-error` anchor, so the failure leaves no
 * trace in the DOM. Log the real error first, then re-throw so the slot's own
 * boundary still performs that fallback.
 */
class CrashReporter extends Component<{ children: ReactNode }, { error: Error | undefined }> {
  override state: { error: Error | undefined } = { error: undefined }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('workspace-organize: grouped browser crashed', error, info.componentStack)
  }

  override render(): ReactNode {
    if (this.state.error !== undefined) throw this.state.error
    return this.props.children
  }
}

/**
 * Report one operation that has no service to drive it.
 *
 * A warning rather than a throw: the tree still renders, and the operator sees
 * which action did nothing instead of losing the whole sidebar.
 * @param operation - the operation that could not run.
 */
function unavailable(operation: string): void {
  console.warn(`workspace-organize: uiWorkspace is unavailable; ${operation} is a no-op`)
}

/**
 * The part of the 0.4 uiWorkspace service this plugin adds over 0.3.
 *
 * Kept structural so the same source compiles against the 0.3 packages, whose
 * service predates Edit workspace and has no `editProject` member.
 */
interface WorkspaceEditorFace {
  editProject?: (workspaceId: WorkspaceId) => void
}

/** One access answer from the shell's shared access service. */
interface RemoteAccessView {
  getSnapshot: () => boolean
}

/** Structural face of the shell's remoteAccess service used by group actions. */
interface RemoteAccessFace {
  source: (kind: 'workspace' | 'session', id: string, action: string) => RemoteAccessView
}

/**
 * Resolve the official operations once, lazily at call time.
 *
 * Every member reads its service from `ctx` when it runs, so an operation whose
 * service is absent degrades that one action instead of failing the mount, and
 * a service that activates later is picked up without re-registering.
 * @param ctx - client root context.
 * @returns the operation face the browser injects for itself.
 */
function createServices(ctx: Context): Services {
  const workspaces = () => {
    const service = ctx.get('workspaces')
    if (service === undefined) {
      throw new Error('workspace-organize: the workspaces service is unavailable')
    }
    return service
  }
  /** The shell's shared context-menu service, absent only outside the web shell. */
  const menus = () => ctx.get('contextMenus')
  /**
   * The UI face for a verb whose failure the caller reports.
   *
   * It is the only path for these commands, not a preference: the UI layer also
   * maintains the Host-side order and selection the shipped browser reads, while
   * the pure controller behind it only writes the registry. A shell without it
   * rejects, and the callers of these commands already report a rejection.
   *
   * Navigation that only changes what is on screen and the picker keep their
   * degrade-to-a-warning path below: a missing service there is a missing
   * surface, not a half-applied write.
   */
  const uiWorkspace = () => {
    const service = ctx.get('uiWorkspace')
    if (service === undefined) {
      throw new Error('workspace-organize: the uiWorkspace service is unavailable')
    }
    return service
  }
  /**
   * The optional 0.4 edit-dialog face of uiWorkspace.
   *
   * Read at call time, not cached, for the same reason as the other services:
   * the shell can replace its service while this plugin stays mounted.
   * @returns the face when this shell implements Edit workspace.
   */
  const workspaceEditor = (): WorkspaceEditorFace | undefined => {
    const service = ctx.get('uiWorkspace') as (WorkspaceEditorFace | undefined)
    return typeof service?.editProject === 'function' ? service : undefined
  }
  /**
   * Read one resource access answer from the same service the shipped rows and
   * context-menu providers use. A missing service fails closed.
   */
  const canAccess = (kind: 'workspace' | 'session', id: string, action: string): boolean => {
    const access = ctx.get('remoteAccess') as RemoteAccessFace | undefined
    if (typeof access?.source !== 'function') return false
    return access.source(kind, id, action).getSnapshot() === true
  }
  /**
   * Pin or unpin one Session.
   * @param pinned - whether to pin or unpin.
   * @param sessionId - the Session to move in or out of the pin set.
   */
  const setPinned = async (pinned: boolean, sessionId: SessionId): Promise<void> => {
    const ui = uiWorkspace()
    await (pinned ? ui.pinSession(sessionId) : ui.unpinSession(sessionId))
  }

  return {
    openSession: (sessionId: SessionId) => {
      const ui = ctx.get('uiWorkspace')
      if (ui === undefined) { unavailable('openSession'); return }
      ui.openSession(sessionId)
    },
    startSession: (workspaceId: WorkspaceId) => {
      const ui = ctx.get('uiWorkspace')
      if (ui === undefined) { unavailable('startSession'); return }
      // No draft options: inheriting the current Workspace, then the recent one,
      // is the shipped New Session behavior, and it neither clears nor prepares
      // a draft until the operator types.
      ui.startSession(workspaceId)
    },
    archiveSession: async (sessionId: SessionId, options?: { stopActivity?: boolean }) => {
      await uiWorkspace().archiveSession(sessionId, options)
    },
    unarchiveSession: async (sessionId: SessionId) => {
      await uiWorkspace().unarchiveSession(sessionId)
    },
    renameWorkspace: (workspaceId: WorkspaceId, title: string) =>
      workspaces().rename(workspaceId, title).then(() => undefined),
    hasWorkspaceEditor: () => workspaceEditor() !== undefined,
    editWorkspace: (workspaceId: WorkspaceId) => {
      const editor = workspaceEditor()
      if (editor?.editProject === undefined) {
        unavailable('editWorkspace')
        return
      }
      editor.editProject(workspaceId)
    },
    renameSession: async (sessionId: SessionId, title: string) => {
      // The shipped rename route: the session controller lends a reference whose
      // binding owns the rename, so the Host applies it through the same
      // operation source the official dialog uses.
      const sessions = ctx.get('sessions')
      if (sessions === undefined) {
        throw new Error('workspace-organize: the sessions service is unavailable')
      }
      const result = await sessions.using(
        sessionId,
        { source: 'workspaceOperation' },
        reference => reference.binding.session.rename(title),
      )
      if (!result.ok) throw new Error(result.error.message)
    },
    deleteWorkspace: (workspaceId: WorkspaceId) => workspaces().delete(workspaceId),
    canAccessWorkspace: (workspaceId, action) => canAccess('workspace', workspaceId, action),
    canAccessSession: (sessionId, action) => canAccess('session', sessionId, action),
    createWorkspace: (input: { path: string }) => workspaces().create(input),
    pickDirectory: () => {
      // The official picker is the only picker: a deployment that cannot show
      // one either answers null or has no uiWorkspace to ask.
      const ui = ctx.get('uiWorkspace')
      if (ui === undefined) {
        unavailable('pickDirectory')
        return Promise.resolve(null)
      }
      return ui.pickDirectory()
    },
    openSessionMenu: (target, at) => {
      const service = menus()
      if (service === undefined) { unavailable('openSessionMenu'); return }
      // No button instance: the row claimed a gesture, not a toggle control, so
      // a second right-click on the same point is what closes this — the
      // repeated-gesture rule the shipped row follows. The strip's ⋯ button
      // closes through `closeSessionMenu` instead.
      service.open({ kind: 'session', value: target }, at)
    },
    closeSessionMenu: () => { menus()?.close() },
    sessionMenuOn: () => {
      // `active` answers null rather than undefined when nothing is open.
      const target = menus()?.active.getSnapshot()
      return target?.kind === 'session' ? target.value.sessionId : null
    },
    subscribeSessionMenu: (listener) => {
      const service = menus()
      // A shell without the service never changes the answer, so there is
      // nothing to subscribe to and no later change to miss.
      return service === undefined ? () => undefined : service.active.subscribe(listener)
    },
    pinSession: (sessionId: SessionId) => setPinned(true, sessionId),
    unpinSession: (sessionId: SessionId) => setPinned(false, sessionId),
  }
}

/**
 * Register the grouped browser into the sidebar's workspace hole.
 * @param ctx - client root context.
 */
export function apply(ctx: Context): void {
  // Registering through `ctx.effect` ties the dictionaries to this plugin's
  // fiber, so unloading the plugin removes them with the browser entry.
  ctx.effect(
    () => ctx.locale.register(LOCALE_NS, { en: EN_DICT, zh: ZH_DICT }),
    'workspace-organize: dictionaries',
  )
  const services = createServices(ctx)
  // `slots.inject` waits for the sidebar to declare the hole: the declaration
  // belongs to ui-sidebar's apply, whose activation order is not guaranteed.
  ctx.slots.inject('sidebar.workspaces', () => ctx.slots.register(
    {
      name: 'sidebar.workspaces',
      // Shadow the shipped entry (default priority 0) and leave room between
      // the two for another plugin to slot in.
      priority: -100,
      // Puts the framework `t` seat on the component props; the copy follows
      // the language selected in DSH and switches without a reload.
      locale: LOCALE_NS,
      inject: (): OrganizeBrowserInjected => ({ services }),
    },
    function OrganizeBrowserEntry(props: OrganizeBrowserProps) {
      return (
        <CrashReporter>
          <GroupedBrowser {...props} />
        </CrashReporter>
      )
    },
  ))
}
