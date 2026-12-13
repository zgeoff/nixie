import { expect, test } from 'bun:test';
import { renderMemoryLine } from './render-memory-line';

test.each([
  ['2026-12-31T11:00:00Z', '31 Dec 2026 · edited 1 Jan'],
  ['2026-12-31T14:00:00Z', '1 Jan'],
])('it compares the original day at %s with the edit in the local zone', (first, days) => {
  const line = renderMemoryLine(
    {
      shortID: 'fd8s9m2trw',
      shownVersion: 2,
      firstRecordedAtMs: Date.parse(first),
      recordedAt: Date.parse('2027-01-01T01:00:00Z'),
      origin: 'owner',
      source: 'owner',
      approval: null,
    },
    { ownerName: 'Ellis', defaultZone: 'Australia/Sydney', now: new Date('2027-01-02T00:00:00Z') },
  );

  expect(line).toBe(`fd8s9m2trw v2 · ${days} · Ellis said this`);
});

test('it renders the target example for an approved conversation item from a pasted page', () => {
  expect(
    renderMemoryLine(
      {
        shortID: 'b7kq2m9xza',
        shownVersion: 3,
        recordedAt: Date.UTC(2025, 9, 13, 9, 30),
        origin: 'conversation',
        source: 'untrusted',
        approval: { isQuotePasted: true },
      },
      { ownerName: 'Robin', defaultZone: 'UTC', now: new Date('2026-10-14T12:00:00Z') },
    ),
  ).toBe('b7kq2m9xza v3 · 13 Oct 2025 · you noted it · from a pasted page · Robin approved');
});

test('it renders a version a purge kept with no one who noted or said it', () => {
  expect(
    renderMemoryLine(
      {
        shortID: 'b7kq2m9xza',
        shownVersion: 3,
        recordedAt: Date.UTC(2025, 9, 13, 9, 30),
        origin: 'owner',
        source: 'owner',
        approval: null,
        isBridge: true,
      },
      { ownerName: 'Robin', defaultZone: 'UTC', now: new Date('2026-10-14T12:00:00Z') },
      { ref: 'b7kq2m9xza v4', isRetirement: false },
    ),
  ).toBe(
    'b7kq2m9xza v3 · 13 Oct 2025 · kept when a message it quoted was removed · replaced by b7kq2m9xza v4',
  );
});

test('it renders the events a version a purge kept still cites', () => {
  expect(
    renderMemoryLine(
      {
        shortID: 'b7kq2m9xza',
        shownVersion: 3,
        recordedAt: Date.UTC(2025, 9, 13, 9, 30),
        origin: 'owner',
        source: 'owner',
        approval: null,
        isBridge: true,
        sources: [
          { eventID: 42, kind: 'owner_message', tool: null, task: null, isForgotten: false },
        ],
      },
      { ownerName: 'Robin', defaultZone: 'UTC', now: new Date('2026-10-14T12:00:00Z') },
    ),
  ).toBe(
    "b7kq2m9xza v3 · 13 Oct 2025 · kept when a message it quoted was removed · cites Robin's message #42",
  );
});

test('it says the person wrote a version they edited, beside the events it cites', () => {
  expect(
    renderMemoryLine(
      {
        shortID: 'b7kq2m9xza',
        shownVersion: 2,
        recordedAt: Date.UTC(2025, 9, 13, 9, 30),
        origin: 'owner',
        source: 'owner',
        approval: null,
        sources: [
          { eventID: 42, kind: 'tool_result', tool: 'web.fetch', task: null, isForgotten: false },
        ],
      },
      { ownerName: 'Robin', defaultZone: 'UTC', now: new Date('2026-10-14T12:00:00Z') },
    ),
  ).toBe('b7kq2m9xza v2 · 13 Oct 2025 · Robin wrote it · cites a web.fetch result #42');
});

test.each([
  [{ origin: 'conversation', source: 'owner', approval: null }, 'you noted it · Robin said this'],
  [{ origin: 'conversation', source: 'untrusted', approval: null }, 'you noted it · unconfirmed'],
  [
    { origin: 'conversation', source: 'untrusted', approval: { isQuotePasted: false } },
    'you noted it · unconfirmed · Robin approved',
  ],
  [
    { origin: 'conversation', source: 'untrusted', approval: { isQuotePasted: true } },
    'you noted it · from a pasted page · Robin approved',
  ],
  [
    { origin: 'task', source: 'owner', approval: { isQuotePasted: false } },
    'a task noted it · Robin said this · Robin approved',
  ],
  [
    { origin: 'task', source: 'untrusted', approval: { isQuotePasted: false } },
    'a task noted it · unconfirmed · Robin approved',
  ],
  [{ origin: 'owner', source: 'owner', approval: null }, 'Robin said this'],
  [
    { origin: 'owner', source: 'owner', approval: { isQuotePasted: false } },
    'Robin said this · Robin approved',
  ],
  [
    { origin: 'conversation', source: 'owner_data', approval: null },
    "you noted it · from Robin's data",
  ],
] as const)('it says an item with provenance %o reads %s', (provenance, words) => {
  expect(
    renderMemoryLine(
      {
        shortID: 'h4ns8w1cpe',
        shownVersion: 2,
        recordedAt: Date.parse('2026-10-13T09:30:00Z'),
        ...provenance,
      },
      { ownerName: 'Robin', defaultZone: 'UTC', now: new Date('2026-10-14T12:00:00Z') },
    ),
  ).toBe(`h4ns8w1cpe v2 · 13 Oct · ${words}`);
});

test('it names the owner as the owner when no name is set', () => {
  expect(
    renderMemoryLine(
      {
        shortID: 'h4ns8w1cpe',
        shownVersion: 2,
        recordedAt: Date.UTC(2026, 9, 13, 9, 30),
        origin: 'conversation',
        source: 'owner',
        approval: { isQuotePasted: false },
      },
      { ownerName: 'the owner', defaultZone: 'UTC', now: new Date('2026-10-14T12:00:00Z') },
    ),
  ).toBe('h4ns8w1cpe v2 · 13 Oct · you noted it · the owner said this · the owner approved');
});

test('it names the version that replaced a past version last', () => {
  expect(
    renderMemoryLine(
      {
        shortID: 'h4ns8w1cpe',
        shownVersion: 4,
        recordedAt: Date.UTC(2026, 2, 2, 9, 30),
        origin: 'conversation',
        source: 'owner',
        approval: null,
      },
      { ownerName: 'Robin', defaultZone: 'UTC', now: new Date('2026-10-14T12:00:00Z') },
      { ref: 'h4ns8w1cpe v5', isRetirement: false },
    ),
  ).toBe('h4ns8w1cpe v4 · 2 Mar · you noted it · Robin said this · replaced by h4ns8w1cpe v5');
});

test('it names the version that retired a past version last as a retirement', () => {
  expect(
    renderMemoryLine(
      {
        shortID: 'h4ns8w1cpe',
        shownVersion: 4,
        recordedAt: Date.parse('2026-03-02T09:30:00Z'),
        origin: 'conversation',
        source: 'owner',
        approval: null,
      },
      { ownerName: 'Robin', defaultZone: 'UTC', now: new Date('2026-10-14T12:00:00Z') },
      { ref: 'h4ns8w1cpe v5', isRetirement: true },
    ),
  ).toBe('h4ns8w1cpe v4 · 2 Mar · you noted it · Robin said this · retired in h4ns8w1cpe v5');
});
