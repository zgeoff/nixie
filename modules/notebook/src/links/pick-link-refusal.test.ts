import { expect, test } from 'bun:test';
import { pickLinkRefusal } from './pick-link-refusal.ts';

test.each([
  [
    'a note to itself, before the reason',
    { to: { type: 'notebook.note', id: 'a' }, type: 'related' },
    'self-link',
  ],
  [
    'part-of to a memory',
    { to: { type: 'memory.item', id: 'm' }, type: 'part-of' },
    'wrong-target',
  ],
  [
    'supersedes to a message',
    { to: { type: 'threads.message', id: 't' }, type: 'supersedes' },
    'wrong-target',
  ],
  [
    'disputes to a moment',
    { to: { type: 'moments.moment', id: 'd' }, type: 'disputes' },
    'wrong-target',
  ],
  [
    'cites to a record that is none of these',
    { to: { type: 'reminders.reminder', id: 'r' }, type: 'cites' },
    'wrong-target',
  ],
  [
    'related with no reason',
    { to: { type: 'threads.message', id: 't' }, type: 'related' },
    'reason-required',
  ],
] as const)('it refuses %s', (_what, link, kind) => {
  const linksTo = {
    memory: ['memory.item'],
    moment: ['moments.moment'],
    event: ['threads.message'],
  };

  expect(pickLinkRefusal({ fromNoteID: 'a', linksTo, ...link })).toStrictEqual({ kind });
});

test.each([
  ['part-of to a note', { to: { type: 'notebook.note', id: 'b' }, type: 'part-of' }],
  ['disputes to a memory', { to: { type: 'memory.item', id: 'm' }, type: 'disputes' }],
  ['cites to a moment', { to: { type: 'moments.moment', id: 'd' }, type: 'cites' }],
  ['cites to a message', { to: { type: 'threads.message', id: 't' }, type: 'cites' }],
  [
    'related with a reason',
    { to: { type: 'threads.message', id: 't' }, type: 'related', reason: 'same bed' },
  ],
] as const)('it takes %s', (_what, link) => {
  const linksTo = {
    memory: ['memory.item'],
    moment: ['moments.moment'],
    event: ['threads.message'],
  };

  expect(pickLinkRefusal({ fromNoteID: 'a', linksTo, ...link })).toBeNull();
});
