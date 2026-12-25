import { expect, test } from 'bun:test';
import { collectTimeline } from './collect-timeline.ts';
import { buildMockTurn } from './test-utils/build-mock-turn.ts';

test('it puts each turn after what it said, and one that still runs last', () => {
  const said = {
    messageID: 'm-1',
    who: 'user',
    atMs: 100,
    text: 'Mist it.',
    isCut: false,
  } as const;

  const replied = {
    messageID: 'm-2',
    who: 'assistant',
    atMs: 200,
    text: 'Misted.',
    isCut: false,
  } as const;

  const early = buildMockTurn({ turnID: 'early', startedAtMs: 10, endedAtMs: 20 });
  const ended = buildMockTurn({ turnID: 'ended', startedAtMs: 110, endedAtMs: 200 });
  const open = buildMockTurn({ turnID: 'open', startedAtMs: 210, endedAtMs: null, outcome: null });

  expect(collectTimeline([replied, said], [open, early, ended])).toStrictEqual([
    { kind: 'message', atMs: 100, entry: said },
    { kind: 'message', atMs: 200, entry: replied },
    { kind: 'turn', atMs: 200, turn: ended },
    { kind: 'turn', atMs: Number.POSITIVE_INFINITY, turn: open },
  ]);
});
