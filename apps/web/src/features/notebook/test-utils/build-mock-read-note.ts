import type { ReadNote } from '../types.ts';

// A plain note of one version, with no links, as notebook.read answers it.
export function buildMockReadNote(overrides: Partial<ReadNote> = {}): ReadNote {
  return {
    kind: 'note',
    noteID: 'note-1',
    shortID: 'nte1',
    version: 1,
    newestVersion: 1,
    versionCount: 1,
    versionAtMs: 1_800_000_000_000,
    title: 'Spare key',
    tags: [],
    isPrivate: false,
    isRetired: false,
    isChecklist: false,
    checkedCount: 0,
    body: 'It is under the blue pot.',
    part: 1,
    parts: 1,
    links: [],
    linkCount: 0,
    linkedFrom: [],
    linkedFromCount: 0,
    retireAtMs: null,
    retiredAtMs: null,
    readAtMs: null,
    agentID: 'agent-1',
    isSystem: false,
    ...overrides,
  };
}
