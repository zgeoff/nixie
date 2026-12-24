import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/events';
import { parseActionPayload } from './parse-action-payload.ts';

test.each([
  ['kernel.action-started', { input: { bed: 'north' }, actor: { id: 'owner', label: 'Owner' } }],
  [
    'kernel.action-edited',
    {
      input: { bed: 'south' },
      edits: [
        { path: ['bed'], label: 'Bed', value: 'south' },
        { path: ['why'], label: 'Why', value: 'It is dry.', isPrivate: true },
      ],
    },
  ],
  [
    'kernel.action-ruled',
    {
      text: 'a rule',
      credits: [{ item: { type: 'garden.rule', id: 'rule-1' }, version: 2 }],
      contacts: [],
    },
  ],
  ['kernel.action-ruled', { text: 'a rule', credits: [], contacts: 'any' }],
  [
    'kernel.action-ruled',
    {
      text: 'a rule',
      credits: [],
      contacts: [
        { origin: 'https://garden.test', within: null },
        { origin: 'https://shed.test', within: '192.168.1.0/24' },
      ],
      destination: { kind: 'web', id: 'garden.test' },
    },
  ],
  [
    'kernel.action-described',
    {
      sentence: 'Plant a bed',
      fields: [
        { label: 'Bed', value: 'north' },
        { label: 'Why', isPrivate: true },
      ],
    },
  ],
  ['kernel.action-settled', { result: { kind: 'done', actionID: 'action-1', value: null } }],
  ['kernel.action-settled', { routine: true }],
  ['kernel.action-settled', { kept: 'kind' }],
] as const)('it reads the fields of %s %o', (kind, stored) => {
  const read: unknown = parseActionPayload(kind, stored);

  expect(read).toStrictEqual(stored);
});

test('it drops a field it does not know, at every level', () => {
  const payload = parseActionPayload('kernel.action-ruled', {
    text: 'a rule',
    credits: [
      { item: { type: 'garden.rule', id: 'rule-1', stale: true }, version: 2, stale: true },
    ],
    contacts: [{ origin: 'https://garden.test', within: null, stale: true }],
    stale: true,
  });

  expect(payload).toStrictEqual({
    text: 'a rule',
    credits: [{ item: { type: 'garden.rule', id: 'rule-1' }, version: 2 }],
    contacts: [{ origin: 'https://garden.test', within: null }],
  });
});

test('it drops a field of a result that it does not know, and keeps the whole value', () => {
  const stored = {
    result: { kind: 'done', actionID: 'action-1', value: { bed: 'north' }, extra: 1 },
  };

  const read: unknown = parseActionPayload('kernel.action-settled', stored);

  expect(read).toStrictEqual({
    result: { kind: 'done', actionID: 'action-1', value: { bed: 'north' } },
  });
});

test.each([
  ['kernel.action-started', { input: null, actor: { id: 'owner' } }, 'actor.label'],
  ['kernel.action-ruled', { text: 'a rule', credits: [{ version: 2 }] }, 'credits.0.item'],
  ['kernel.action-ruled', { text: 'a rule', credits: [] }, 'contacts'],
  ['kernel.action-ruled', { text: 'a rule', credits: [], contacts: null }, 'contacts'],
  [
    'kernel.action-ruled',
    { text: 'a rule', credits: [], contacts: [], destination: { kind: 'web' } },
    'destination.id',
  ],
  ['kernel.action-described', { sentence: 'Plant a bed' }, 'fields'],
  ['kernel.action-edited', 'south', 'content'],
  ['kernel.action-settled', { result: 'done' }, 'content'],
  ['kernel.action-settled', { result: { kind: 42 } }, 'content'],
  ['kernel.action-settled', { result: { kind: 'done', actionID: 'action-1' } }, 'content'],
] as const)('it refuses %s with %o, and names the field', (kind, stored, field) => {
  expect(() => parseActionPayload(kind, stored)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});
