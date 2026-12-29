/**
 * Client-side contract of the grouped browser.
 *
 * The registered component is a shadowing entry for `sidebar.workspaces`, so it
 * receives the owner share and the framework's standard hooks, plus the one
 * business face this entry injects for itself: the official operations it
 * drives. The official entry's own injected face is NOT forwarded to a
 * shadowing registration, which is why every operation crosses through a
 * lazily-resolved Cordis service instead of arriving as a prop.
 */
import type { WorkspaceId, WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { ContextMenuTargetMap } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { LOCALE_NS } from './i18n.ts'

/**
 * Recover a branded Workspace id from the plain string the group document
 * stores. The document is JSON, so its ids are strings; the validator accepts any
 * bounded non-empty string, so this is a contract-level trust rather than a proof
 * — an id that no Workspace answers to simply fails at the service.
 * @param value - the stored id.
 * @returns the same id, branded for the official client services.
 */
export function asWorkspaceId(value: string): WorkspaceId {
  return value as WorkspaceId
}

/**
 * One Session as the shell's shared context menu addresses it.
 *
 * The shell's own shape rather than a copy: a field it adds must reach this
 * plugin with the release that starts passing it, not one refactor later.
 */
export type SessionMenuTarget = ContextMenuTargetMap['session']

/**
 * The official operations the browser drives.
 *
 * Every member resolves its service at call time, so an absent optional service
 * degrades one action instead of failing the mount.
 */
export interface Services {
  /** Select a Session and show its Conversation. */
  openSession: (sessionId: SessionId) => void
  /** Reuse-or-create the Workspace's provisional blank Session and open it. */
  startSession: (workspaceId: WorkspaceId) => void
  /** Archive a Session; `stopActivity` retries a refusal caused by running work. */
  archiveSession: (sessionId: SessionId, options?: { stopActivity?: boolean }) => Promise<void>
  /** Remove a Session from the registry-global archived set. */
  unarchiveSession: (sessionId: SessionId) => Promise<void>
  /** Rename a Workspace on the Host. */
  renameWorkspace: (workspaceId: WorkspaceId, title: string) => Promise<void>
  /**
   * Whether the running ui-workspace exposes its 0.4 "Edit workspace" dialog.
   *
   * The dialog owns both the title and the workspace's folders. The plugin
   * only opens it so every edit follows the shell's own validation, save, and
   * notice path.
   */
  hasWorkspaceEditor: () => boolean
  /** Open the DSH 0.4+ Edit workspace dialog for one Workspace. */
  editWorkspace: (workspaceId: WorkspaceId) => void
  /** Rename a Session through its own controller binding. */
  renameSession: (sessionId: SessionId, title: string) => Promise<void>
  /** Delete a Workspace registration; directory and logs stay. */
  deleteWorkspace: (workspaceId: WorkspaceId) => Promise<void>
  /** Check one workspace-resource action against the current peer's access. */
  canAccessWorkspace: (workspaceId: WorkspaceId, action: 'workspace/delete') => boolean
  /** Check one Session-resource action against the current peer's access. */
  canAccessSession: (sessionId: SessionId, action: 'workspace/archiveSession') => boolean
  /** Adopt a picked host directory as a Workspace. */
  createWorkspace: (input: { path: string }) => Promise<WorkspaceView>
  /** Ask the environment for a directory, or `null` when it has no picker. */
  pickDirectory: () => Promise<string | null>
  /**
   * Open the shell's shared context menu for one Session at a viewport point.
   *
   * The menu is resolved by the shell from every registered `session`
   * contribution, which is what keeps a grouped row's verbs the same set the
   * shipped browser offers — pin, rename, fork, copy id, archive — and brings
   * whatever other installed plugins contribute. The shell also owns the
   * dialogs and notices those rows raise, so this plugin implements none of them
   * twice.
   */
  openSessionMenu: (target: SessionMenuTarget, at: { x: number; y: number }) => void
  /** Dismiss the shared context menu, whenever it is open. */
  closeSessionMenu: () => void
  /**
   * The Session the shared context menu currently addresses, if any.
   *
   * A row keeps its action strip visible while the shared popup belongs to it,
   * exactly as the shipped row does. The value is a plain id so it can be read
   * through `useSyncExternalStore` without an unstable snapshot.
   */
  sessionMenuOn: () => SessionId | null
  /** Subscribe to changes of {@link Services.sessionMenuOn}. */
  subscribeSessionMenu: (listener: () => void) => () => void
  /** Pin a Session ahead of unpinned ones. */
  pinSession: (sessionId: SessionId) => Promise<void>
  /** Remove a Session's pin, leaving its saved positions alone. */
  unpinSession: (sessionId: SessionId) => Promise<void>
}

/** The business face this entry injects into its own registration. */
export interface OrganizeBrowserInjected {
  services: Services
}

/** Props of the registered browser: runtime shares, the locale seat, plus its injected face. */
export type OrganizeBrowserProps = PropsRuntime<'sidebar.workspaces'> & OrganizeBrowserInjected & PropsLocale<typeof LOCALE_NS>
