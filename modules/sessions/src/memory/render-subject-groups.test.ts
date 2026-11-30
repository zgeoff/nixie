import { expect, test } from 'bun:test';
import { renderSubjectGroups } from './render-subject-groups';

test('it renders each subject under its own heading, shared after the owner and self last', () => {
  const lines = renderSubjectGroups(
    [
      {
        itemID: '7c1d9e2a-4b6f-4a83-9d05-3e8f1a2b6c47',
        shortID: 'q4wz8n2kpa',
        subject: 'self',
        model: 'claude-opus-5-5',
        version: 1,
        revision: 1,
        origin: 'conversation',
        source: 'untrusted',
        recordedAt: Date.UTC(2026, 9, 13, 9, 30),
        text: 'I like a story that ends on a small joke',
        evidenceQuote: null,
        approval: { isQuotePasted: false },
      },
      {
        itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01',
        shortID: 'b7kq2m9xza',
        subject: 'shared',
        model: null,
        version: 1,
        revision: 1,
        origin: 'conversation',
        source: 'owner',
        recordedAt: Date.UTC(2026, 9, 12, 9, 30),
        text: 'Robin and the assistant call the kettle Captain Steam',
        evidenceQuote: 'ask Captain Steam',
        approval: null,
      },
      {
        itemID: '5d2b1e0c-7f3a-4e8b-9c6d-2a1b3c4d5e6f',
        shortID: 'h4ns8w1cpe',
        subject: 'owner',
        model: null,
        version: 2,
        revision: 2,
        origin: 'owner',
        source: 'owner',
        recordedAt: Date.UTC(2026, 8, 14, 18, 0),
        text: 'Plays the cello on Sundays',
        evidenceQuote: null,
        approval: null,
      },
    ],
    { ownerName: 'Robin', defaultZone: 'UTC', now: new Date('2026-10-14T12:00:00Z') },
    () => 'f00000000001',
  );

  expect(lines.join('\n')).toMatchInlineSnapshot(`
    "About Robin:
    - <memory-text fence="f00000000001">
    Plays the cello on Sundays
    </memory-text fence="f00000000001">
      h4ns8w1cpe v2 · 14 Sep · Robin said this
    Between you and Robin:
    - <memory-text fence="f00000000001">
    Robin and the assistant call the kettle Captain Steam
    </memory-text fence="f00000000001">
      b7kq2m9xza v1 · 12 Oct · you noted it · Robin said this
      How it came up: <memory-quote fence="f00000000001">
    ask Captain Steam
    </memory-quote fence="f00000000001">
    About yourself, in your own words:
    - <memory-text fence="f00000000001">
    I like a story that ends on a small joke
    </memory-text fence="f00000000001">
      q4wz8n2kpa v1 · 13 Oct · you noted it · unconfirmed · Robin approved"
  `);
});

test('it leaves out the heading of a subject with no item', () => {
  const lines = renderSubjectGroups(
    [
      {
        itemID: '5d2b1e0c-7f3a-4e8b-9c6d-2a1b3c4d5e6f',
        shortID: 'h4ns8w1cpe',
        subject: 'owner',
        model: null,
        version: 1,
        revision: 1,
        origin: 'owner',
        source: 'owner',
        recordedAt: Date.UTC(2026, 8, 14, 18, 0),
        text: 'Plays the cello on Sundays',
        evidenceQuote: null,
        approval: null,
      },
    ],
    { ownerName: 'the owner', defaultZone: 'UTC', now: new Date('2026-10-14T12:00:00Z') },
    () => 'f00000000001',
  );

  expect(lines).toStrictEqual([
    'About the owner:',
    '- <memory-text fence="f00000000001">\nPlays the cello on Sundays\n</memory-text fence="f00000000001">',
    '  h4ns8w1cpe v1 · 14 Sep · the owner said this',
  ]);
});
