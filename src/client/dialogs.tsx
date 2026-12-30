/**
 * The dialog layer: one modal, the shape of what it edits, and the copy it shows.
 *
 * Extracted from the browser so the tree only has to hand it a `Dialog` and a
 * submit callback: every dialog kind is a variant of one type, and the copy for
 * each is a pure function of that variant.
 */
import type { SessionActivity, WorkspaceId } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { useState } from 'react'
import { Button, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { MAX_GROUP_NAME_LENGTH } from '../shared/contract.ts'
import type { Messages } from './i18n.ts'

/** One Session the Host refused to archive until its running work is stopped. */
export interface ArchiveRefusedSession {
  sessionId: SessionId
  title: string
  activity: readonly SessionActivity[]
}

/** One Session whose archive call failed for a reason other than known activity. */
export interface ArchiveFailure {
  sessionId: SessionId
  title: string
  message: string
}

/** Which dialog is on screen, and the facts it needs. */
export type Dialog =
  | { kind: 'createGroup' }
  | { kind: 'renameGroup'; groupId: string; current: string }
  | { kind: 'renameSession'; sessionId: SessionId; current: string }
  | {
    kind: 'archiveGroup'
    groupId: string
    /** Sessions the confirmation counted, frozen at open time. */
    targets: readonly SessionId[]
    /** How many of them were running when the dialog opened. */
    running: number
    /**
     * Activity families the first confirmation shows as already running, by
     * Session. Any other Host-reported activity needs another confirmation.
     */
    stopScopes: Readonly<Record<string, readonly string[]>>
  }
  | {
    kind: 'archiveWorkspace'
    workspaceId: WorkspaceId
    /** Sessions the confirmation counted, frozen at open time. */
    targets: readonly SessionId[]
    /** How many of them were running when the dialog opened. */
    running: number
    /**
     * Activity families the first confirmation shows as already running, by
     * Session. Any other Host-reported activity needs another confirmation.
     */
    stopScopes: Readonly<Record<string, readonly string[]>>
  }
  | {
    kind: 'deleteGroupWorkspaces'
    groupId: string
    /** Workspace ids the confirmation counted, frozen at open time. */
    workspaceIds: readonly string[]
  }
  | { kind: 'deleteWorkspace'; workspaceId: WorkspaceId }
  | { kind: 'archiveSession'; sessionId: SessionId; title: string; activity: readonly SessionActivity[] }
  | {
    kind: 'archiveRefused'
    items: readonly ArchiveRefusedSession[]
    failures: readonly ArchiveFailure[]
  }
  | { kind: 'confirmInstallationDirectory'; path: string }


/**
 * Name one activity family in the stop-and-archive confirmation.
 * @param activity - one family the Host reported.
 * @param messages - copy for the family and its count.
 * @returns the localized line.
 */
function activityLine(activity: SessionActivity, messages: Messages): string {
  const count = activity.items?.length ?? 1
  // The kind union is merged by other packages; this plugin only compiles the
  // augmentations it imports, so compare as a string and keep the default line.
  const kind: string = activity.kind
  switch (kind) {
    case 'turn': return messages.activityTurn
    case 'subagent': return messages.activitySubagent(count)
    case 'job': return messages.activityJob(count)
    case 'schedule': return messages.activitySchedule(count)
    default: return messages.activityOther(count)
  }
}

/** Identity of one dialog, so a new dialog starts from clean field values. */
export function dialogKey(current: Dialog): string {
  switch (current.kind) {
    case 'renameGroup': return `rename-group:${current.groupId}`
    case 'renameSession': return `rename-session:${current.sessionId}`
    case 'archiveGroup': return `archive-group:${current.groupId}`
    case 'archiveWorkspace': return `archive-workspace:${current.workspaceId}`
    case 'deleteGroupWorkspaces': return `delete-workspaces:${current.groupId}`
    case 'deleteWorkspace': return `delete-workspace:${current.workspaceId}`
    case 'archiveSession': return `archive-session:${current.sessionId}`
    case 'archiveRefused': return 'archive-refused'
    case 'confirmInstallationDirectory': return `installation-directory:${current.path}`
    default: return 'create-group'
  }
}

/** One field-bearing or confirming dialog, on the shipped modal. */
export function DialogHost({ dialog, busy, messages, close, submit }: {
  dialog: Dialog
  busy: boolean
  messages: Messages
  close: () => void
  submit: (name: string) => Promise<void>
}) {
  const [name, setName] = useState(() => currentName(dialog))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const needsName = dialogNeedsName(dialog)
  const disabled = busy || pending
  const confirmLabel = dialogConfirmLabel(dialog, messages)
  const confirm = (): void => {
    if (disabled) return
    setPending(true)
    setError(undefined)
    // The dialog stays open with the failure on screen: a refused stop or a
    // rejected rename must not look like it worked.
    void submit(name)
      .catch(reason => setError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setPending(false))
  }
  return (
    <Modal
      open
      onClose={() => { if (!disabled) close() }}
      title={dialogTitle(dialog, messages)}
      closeLabel={messages.close}
      description={dialogBody(dialog, messages)}
      footer={(
        <>
          <Button variant="outline" size="md" onClick={close} disabled={disabled}>{messages.cancel}</Button>
          <Button variant="primary" size="md" onClick={confirm} disabled={disabled}>
            {disabled ? messages.working : confirmLabel}
          </Button>
        </>
      )}
    >
      {dialog.kind === 'archiveSession' && dialog.activity.length > 0 && (
        <ul className="dwo-activity" aria-label={messages.activityLabel}>
          {dialog.activity.map((activity, index) => (
            <li key={`${activity.kind}-${String(index)}`}>{activityLine(activity, messages)}</li>
          ))}
        </ul>
      )}
      {dialog.kind === 'archiveRefused' && dialog.items.length > 0 && (
        <ul className="dwo-activity" aria-label={messages.activityLabel}>
          {dialog.items.map(item => (
            <li key={item.sessionId}>
              <strong>{item.title || messages.untitled}</strong>
              {item.activity.length > 0 && (
                <ul className="dwo-activity">
                  {item.activity.map((activity, index) => (
                    <li key={`${activity.kind}-${String(index)}`}>{activityLine(activity, messages)}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      {dialog.kind === 'archiveRefused' && dialog.failures.length > 0 && (
        <ul className="dwo-activity" aria-label={messages.archiveFailedLabel} role="alert">
          {dialog.failures.map(item => (
            <li key={item.sessionId}>
              <strong>{item.title || messages.untitled}</strong>: {item.message}
            </li>
          ))}
        </ul>
      )}
      {needsName && (
        <Input
          value={name}
          placeholder={dialogFieldLabel(dialog, messages)}
          aria-label={dialogFieldLabel(dialog, messages)}
          maxLength={dialogNameLimit(dialog)}
          data-modal-autofocus
          onChange={event => setName(event.target.value)}
        />
      )}
      {error !== undefined && <div className="dwo-dialog-error" role="alert">{error}</div>}
    </Modal>
  )
}

/** Whether one dialog edits a name. */
function dialogNeedsName(dialog: Dialog): boolean {
  return dialog.kind === 'createGroup'
    || dialog.kind === 'renameGroup'
    || dialog.kind === 'renameSession'
}

/**
 * The character cap of one dialog's name field, when the field has one.
 *
 * A group name is bounded by the group document, which the Host validates whole:
 * one name past {@link MAX_GROUP_NAME_LENGTH} and every save of that document is
 * refused as an invalid document — a refusal the retry control reports, but one
 * the operator can do nothing about. Capping the field keeps that state
 * unreachable. A Workspace or
 * Session title belongs to its own controller, which validates it itself, so
 * those dialogs carry no cap of their own.
 * @param dialog - the dialog being rendered.
 * @returns the field's `maxLength`, or `undefined` when it has none.
 */
function dialogNameLimit(dialog: Dialog): number | undefined {
  return dialog.kind === 'createGroup' || dialog.kind === 'renameGroup'
    ? MAX_GROUP_NAME_LENGTH
    : undefined
}

/** The name a rename dialog starts from. */
function currentName(dialog: Dialog): string {
  switch (dialog.kind) {
    case 'renameGroup':
    case 'renameSession':
      return dialog.current
    default:
      return ''
  }
}

/** One dialog's heading. */
function dialogTitle(dialog: Dialog, messages: Messages): string {
  switch (dialog.kind) {
    case 'createGroup': return messages.newGroup
    case 'renameGroup': return messages.renameGroup
    case 'renameSession': return messages.renameSession
    case 'archiveGroup': return messages.archiveGroup
    case 'archiveWorkspace': return messages.archiveWorkspace
    case 'deleteGroupWorkspaces': return messages.deleteGroupWorkspaces
    case 'deleteWorkspace': return messages.deleteWorkspace
    case 'archiveSession': return messages.archiveConfirmTitle
    case 'archiveRefused': return dialog.items.length > 0
      ? messages.archiveConfirmTitle
      : messages.archiveRetryTitle
    case 'confirmInstallationDirectory': return messages.installationDirectoryTitle
  }
}

/** One dialog's supporting sentence. */
function dialogBody(dialog: Dialog, messages: Messages): string | undefined {
  switch (dialog.kind) {
    case 'archiveGroup': {
      const body = messages.archiveGroupBody(dialog.targets.length)
      return dialog.running > 0 ? `${body} ${messages.archiveGroupRunning(dialog.running)}` : body
    }
    case 'archiveWorkspace': {
      const body = messages.archiveWorkspaceBody(dialog.targets.length)
      return dialog.running > 0 ? `${body} ${messages.archiveGroupRunning(dialog.running)}` : body
    }
    case 'deleteGroupWorkspaces': return messages.deleteGroupWorkspacesBody(dialog.workspaceIds.length)
    case 'deleteWorkspace': return messages.deleteWorkspaceBody
    case 'archiveSession': return messages.archiveConfirmBody(dialog.title)
    case 'archiveRefused': {
      const parts: string[] = []
      if (dialog.items.length > 0) parts.push(messages.archiveRefusedBody(dialog.items.length))
      if (dialog.failures.length > 0) parts.push(messages.archiveRetryFailed(dialog.failures.length))
      return parts.join(' ')
    }
    case 'confirmInstallationDirectory': return messages.installationDirectoryBody
    default: return undefined
  }
}

/** One dialog's primary-button label. */
function dialogConfirmLabel(dialog: Dialog, messages: Messages): string {
  if (dialog.kind === 'archiveSession') return messages.archiveConfirmAction
  if (dialog.kind === 'archiveRefused') {
    return dialog.items.length > 0 ? messages.archiveConfirmAction : messages.retry
  }
  return dialog.kind === 'confirmInstallationDirectory' ? messages.installationDirectoryProceed : messages.ok
}

/** One dialog's field label, doubling as its placeholder. */
function dialogFieldLabel(dialog: Dialog, messages: Messages): string {
  switch (dialog.kind) {
    case 'renameSession': return messages.nameSession
    default: return messages.nameGroup
  }
}
