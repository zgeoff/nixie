import { defineFeature, done, refuse } from '@heynixie/kernel';
import type { Room } from '@heynixie/spending';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { AddToNixie } from '../start/test-utils/start-test-nixie.ts';

// A paid tool that stands in for web search, which costs the given dollars for each search. It says
// that it changes nothing, as a search does, and gives no money back.
export function buildPaidSearch(dollars: number): AddToNixie {
  return (_vault, spending) => {
    const paid = spending.paidFor('web.search');
    const kit = defineFeature<object>()({ name: 'stall', subjects: {}, migrations: [] });

    const search = kit.operation({
      description: 'Searches the market stall for a word.',
      input: z.object({ word: z.string() }),
      output: z.object({ found: z.string() }),
      refusal: z.object({ kind: z.literal('no-room'), sentence: z.string() }),
      describeRefusal: (refusal) => refusal.sentence,
      impact: () => ({
        changesData: false,
        undoable: false,
        destinations: [],
        widensAccess: false,
      }),
      describe: (input) => ({ sentence: `Search the stall for ${input.word}`, fields: [] }),
      apply: async (tx, input) => {
        const room = await paid.charge(tx.wired, { key: tx.action.id, dollars });

        return room.kind === 'room'
          ? done({ found: `Three stalls sell ${input.word}.` })
          : refuse({ kind: room.kind, sentence: formatNoRoom(room) });
      },
    });

    return {
      features: [kit.feature({ operations: { 'stall.search': search } })],
      rows: { 'stall.search': ['you', 'conversation'] },
    };
  };
}

function formatNoRoom(room: Extract<Room, { kind: 'no-room' }>): string {
  return room.resetsOn === null
    ? "nixie can't read the allowance of web.search. The Spending page says what to do."
    : `budget reached: web.search-${room.period}. ${formatReset(room.period, room.resetsOn)}`;
}

function formatReset(period: 'day' | 'week' | 'month', resetsOn: string): string {
  return match(period)
    .with('day', () => 'Resets at midnight.')
    .with('week', () => 'Resets on Monday.')
    .with('month', () => `Resets on ${formatMonthDay(resetsOn)}.`)
    .exhaustive();
}

function formatMonthDay(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}
