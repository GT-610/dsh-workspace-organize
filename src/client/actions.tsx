/**
 * The hover buttons at the end of one Session row: archive (or restore), then
 * pin (or unpin).
 *
 * The shipped browser renders those two entries into
 * `sidebar.workspaces.session.row.action`, a child hole of the `single` slot this
 * plugin shadows. Declaring a hole's children is the declaring entry's job, and
 * the shipped browser never mounts here, so that strip never renders and the two
 * built-in entries are restated instead — in their shipped order (archive 100,
 * pin 200) and under their shipped glyphs.
 *
 * Each button asks the same `useSessionAccess` endpoint its shipped counterpart
 * asks, so a peer that may not act on the Session sees no control for it, and an
 * archived row offers no pin: pinning an archived Session is an operation the
 * shipped strip does not have either.
 *
 * A component rather than a helper of `Browser.tsx` because `useSessionAccess` is
 * a hook and the tree builds its rows in a map.
 */
import {
  IconArchiveOutlineRegular,
  IconPinFillRegular,
  IconPinOutlineRegular,
  IconUnarchiveOutlineRegular,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { OrganizeBrowserProps } from './contract.ts'
import type { Messages } from './i18n.ts'

/** One row's strip: which Session it belongs to, and what its buttons do. */
export interface SessionRowActionsProps {
  /** Session the row shows. */
  sessionId: SessionId
  /** Whether the row is archived, which swaps archive for restore. */
  archived: boolean
  /** Whether the Session is pinned, which swaps pin for unpin. */
  pinned: boolean
  /** Copy for the button labels and tooltips. */
  messages: Messages
  /** Framework access seat: the answer that decides whether a button exists. */
  useSessionAccess: OrganizeBrowserProps['useSessionAccess']
  /** Archive the Session, asking before running work is stopped. */
  archive: () => void
  /** Remove the Session from the archive. */
  restore: () => void
  /** Pin the Session ahead of unpinned ones. */
  pin: () => void
  /** Take the Session out of the pin set. */
  unpin: () => void
}

/**
 * Render one Session row's quick-action buttons.
 *
 * A fragment, not a strip of its own: the row keeps the `dwo-actions` wrapper
 * around this and the menu trigger, because that wrapper is what the hover and
 * keyboard rules reveal as one unit.
 * @param props - the row's identity, its archived/pinned state, and its verbs.
 * @returns the allowed buttons, in the shipped strip's order.
 */
export function SessionRowActions(props: SessionRowActionsProps) {
  const { sessionId, archived, pinned, messages, useSessionAccess, archive, restore, pin, unpin } = props
  // The same endpoints the shipped entries check: pin is judged by the toggle
  // that would run, and archive by whether it would archive or restore.
  //
  // Both queries run on every render, including for an archived row that offers
  // no pin. `useSessionAccess` is a hook, and archiving a row in place — which
  // is exactly what the visible-with-archive filter allows — would otherwise
  // drop a hook between renders and take the whole tree down. The archived row
  // decides whether to *show* the button, never whether to ask.
  const canArchive = useSessionAccess(
    sessionId,
    archived ? 'workspace/unarchiveSession' : 'workspace/archiveSession',
  )
  const mayPin = useSessionAccess(
    sessionId,
    pinned ? 'workspace/unpinSession' : 'workspace/pinSession',
  )
  const canPin = !archived && mayPin
  return (
    <>
      {canArchive && (
        <Tooltip label={archived ? messages.unarchive : messages.archiveSession} side="bottom" align="end" delayMs={500} portal>
          <button
            type="button"
            className="dwo-act-btn"
            aria-label={archived ? messages.unarchive : messages.archiveSession}
            onClick={archived ? restore : archive}
          >
            {archived ? <IconUnarchiveOutlineRegular size={14} /> : <IconArchiveOutlineRegular size={14} />}
          </button>
        </Tooltip>
      )}
      {canPin && (
        <Tooltip label={pinned ? messages.unpinSession : messages.pinSession} side="bottom" align="end" delayMs={500} portal>
          <button
            type="button"
            className="dwo-act-btn"
            aria-label={pinned ? messages.unpinSession : messages.pinSession}
            onClick={pinned ? unpin : pin}
          >
            {pinned ? <IconPinFillRegular size={14} /> : <IconPinOutlineRegular size={14} />}
          </button>
        </Tooltip>
      )}
    </>
  )
}
