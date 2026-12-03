/**
 * The drag-and-drop document rules, tested without mounting the browser.
 *
 * A drop either changes the stored order or is a no-op, and the difference is
 * easy to get wrong exactly where it hurts: next to the row that was dragged,
 * across a group boundary, or on the source itself. These cases pin the insert
 * math down before any DOM enters the picture.
 */
import { describe, expect, it } from 'vitest'
import type { WorkspaceGroup } from '../src/shared/contract.ts'
import {
  applyWorkspaceDrop,
  sameWorkspaceDrop,
  workspaceDropAt,
  type WorkspaceDrop,
} from '../src/client/drag.ts'

/** One group with the members it lists. */
function group(id: string, ...workspaceIds: string[]): WorkspaceGroup {
  return { id, name: id, workspaceIds }
}

/** A DOM element carrying one drop-target attribute set. */
function element(data: Record<string, string>): HTMLElement {
  const node = document.createElement('div')
  for (const [key, value] of Object.entries(data)) node.dataset[key] = value
  return node
}

describe('applyWorkspaceDrop', () => {
  it('appends a workspace to the group whose header it was dropped on', () => {
    const groups = [group('g1', 'a'), group('g2', 'b', 'c')]
    expect(applyWorkspaceDrop(groups, 'b', { kind: 'group', groupId: 'g1' })).toEqual([
      group('g1', 'a', 'b'),
      group('g2', 'c'),
    ])
  })

  it('moves a workspace to the end of its own group', () => {
    const groups = [group('g1', 'a', 'b', 'c')]
    expect(applyWorkspaceDrop(groups, 'a', { kind: 'group', groupId: 'g1' })).toEqual([
      group('g1', 'b', 'c', 'a'),
    ])
  })

  it('does not rewrite a group whose last member is already the source', () => {
    const groups = [group('g1', 'a', 'b')]
    expect(applyWorkspaceDrop(groups, 'b', { kind: 'group', groupId: 'g1' })).toBeUndefined()
  })

  it('inserts after a row in another group', () => {
    const groups = [group('g1', 'a'), group('g2', 'b', 'c')]
    expect(applyWorkspaceDrop(groups, 'a', {
      kind: 'row', groupId: 'g2', workspaceId: 'b', half: 'after',
    })).toEqual([
      group('g1'),
      group('g2', 'b', 'a', 'c'),
    ])
  })

  it('inserts before the first row of another group', () => {
    const groups = [group('g1', 'a'), group('g2', 'b')]
    expect(applyWorkspaceDrop(groups, 'a', {
      kind: 'row', groupId: 'g2', workspaceId: 'b', half: 'before',
    })).toEqual([
      group('g1'),
      group('g2', 'a', 'b'),
    ])
  })

  it('reorders inside one group with the target index read after the removal', () => {
    // `c` sits after `b`, so removing it first is what makes "before b" index 1
    // rather than 2 in the shortened list.
    const groups = [group('g1', 'a', 'b', 'c')]
    expect(applyWorkspaceDrop(groups, 'c', {
      kind: 'row', groupId: 'g1', workspaceId: 'b', half: 'before',
    })).toEqual([group('g1', 'a', 'c', 'b')])
  })

  it('treats a drop back into the same slot as no change', () => {
    const groups = [group('g1', 'a', 'b')]
    expect(applyWorkspaceDrop(groups, 'a', {
      kind: 'row', groupId: 'g1', workspaceId: 'b', half: 'before',
    })).toBeUndefined()
    expect(applyWorkspaceDrop(groups, 'b', {
      kind: 'row', groupId: 'g1', workspaceId: 'a', half: 'after',
    })).toBeUndefined()
  })

  it('ignores a drop on the dragged row itself', () => {
    const groups = [group('g1', 'a', 'b')]
    expect(applyWorkspaceDrop(groups, 'a', {
      kind: 'row', groupId: 'g1', workspaceId: 'a', half: 'after',
    })).toBeUndefined()
  })

  it('ignores a stale group or an anchor that no longer belongs to it', () => {
    const groups = [group('g1', 'a'), group('g2', 'b')]
    expect(applyWorkspaceDrop(groups, 'a', { kind: 'group', groupId: 'gone' })).toBeUndefined()
    expect(applyWorkspaceDrop(groups, 'a', {
      kind: 'row', groupId: 'g1', workspaceId: 'b', half: 'after',
    })).toBeUndefined()
  })

  it('ungroups a grouped workspace and leaves the other groups alone', () => {
    const groups = [group('g1', 'a', 'b'), group('g2', 'c')]
    expect(applyWorkspaceDrop(groups, 'a', { kind: 'ungrouped' })).toEqual([
      group('g1', 'b'),
      group('g2', 'c'),
    ])
  })

  it('does not rewrite a workspace that is already ungrouped', () => {
    const groups = [group('g1', 'a')]
    expect(applyWorkspaceDrop(groups, 'loose', { kind: 'ungrouped' })).toBeUndefined()
  })

  it('moves an ungrouped workspace into a group', () => {
    const groups = [group('g1', 'a'), group('g2', 'b')]
    expect(applyWorkspaceDrop(groups, 'loose', { kind: 'group', groupId: 'g2' })).toEqual([
      group('g1', 'a'),
      group('g2', 'b', 'loose'),
    ])
  })

  it('inserts an ungrouped workspace between two grouped rows', () => {
    const groups = [group('g1', 'a', 'b')]
    expect(applyWorkspaceDrop(groups, 'loose', {
      kind: 'row', groupId: 'g1', workspaceId: 'b', half: 'before',
    })).toEqual([group('g1', 'a', 'loose', 'b')])
  })
})

describe('sameWorkspaceDrop', () => {
  const cases: Array<[string, WorkspaceDrop | null, WorkspaceDrop | null, boolean]> = [
    ['both absent', null, null, true],
    ['one absent', null, { kind: 'ungrouped' }, false],
    ['same ungrouped', { kind: 'ungrouped' }, { kind: 'ungrouped' }, true],
    ['same group', { kind: 'group', groupId: 'g1' }, { kind: 'group', groupId: 'g1' }, true],
    ['different group', { kind: 'group', groupId: 'g1' }, { kind: 'group', groupId: 'g2' }, false],
    [
      'same row half',
      { kind: 'row', groupId: 'g1', workspaceId: 'a', half: 'before' },
      { kind: 'row', groupId: 'g1', workspaceId: 'a', half: 'before' },
      true,
    ],
    [
      'other half',
      { kind: 'row', groupId: 'g1', workspaceId: 'a', half: 'before' },
      { kind: 'row', groupId: 'g1', workspaceId: 'a', half: 'after' },
      false,
    ],
    [
      'other row',
      { kind: 'row', groupId: 'g1', workspaceId: 'a', half: 'after' },
      { kind: 'row', groupId: 'g1', workspaceId: 'b', half: 'after' },
      false,
    ],
    [
      'row against group',
      { kind: 'row', groupId: 'g1', workspaceId: 'a', half: 'after' },
      { kind: 'group', groupId: 'g1' },
      false,
    ],
  ]

  it.each(cases)('%s', (_name, left, right, expected) => {
    expect(sameWorkspaceDrop(left, right)).toBe(expected)
  })
})

describe('workspaceDropAt', () => {
  it('resolves a group header and the ungrouped strip', () => {
    expect(workspaceDropAt(element({ dropGroup: 'g1' }), 0)).toEqual({ kind: 'group', groupId: 'g1' })
    expect(workspaceDropAt(element({ dropUngrouped: '' }), 0)).toEqual({ kind: 'ungrouped' })
  })

  it('resolves a workspace row and the half the pointer is in', () => {
    const row = element({ dropGroup: 'g1', dropWorkspace: 'a' })
    row.getBoundingClientRect = () => ({ top: 10, height: 20 } as DOMRect)
    expect(workspaceDropAt(row, 15)).toEqual({
      kind: 'row', groupId: 'g1', workspaceId: 'a', half: 'before',
    })
    expect(workspaceDropAt(row, 25)).toEqual({
      kind: 'row', groupId: 'g1', workspaceId: 'a', half: 'after',
    })
  })

  it('resolves through a child of the row', () => {
    const row = element({ dropGroup: 'g1', dropWorkspace: 'a' })
    row.getBoundingClientRect = () => ({ top: 0, height: 20 } as DOMRect)
    const title = document.createElement('span')
    row.append(title)
    expect(workspaceDropAt(title, 2)).toEqual({
      kind: 'row', groupId: 'g1', workspaceId: 'a', half: 'before',
    })
  })

  it('offers nothing over inert chrome or a node that is not an element', () => {
    expect(workspaceDropAt(document.createElement('div'), 0)).toBeUndefined()
    expect(workspaceDropAt(null, 0)).toBeUndefined()
  })
})
