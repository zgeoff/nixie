import { defineFeature, done, refuse } from '@heynixie/kernel';
import type { Room } from '@heynixie/spending';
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
          : refuse({ kind: room.kind, sentence: formatNoRoom(room, tx.nowMs) });
      },
    });

    return {
      features: [kit.feature({ operations: { 'stall.search': search } })],
      rows: { 'stall.search': ['you', 'conversation'] },
    };
  };
}

// It holds for an allowance that is used up, and for one that waits after a charge nixie can't read.
function formatNoRoom(room: Extract<Room, { kind: 'no-room' }>, nowMs: number): string {
  if (room.resetsOn === null) {
    return "Web search has stopped, and a new day won't start it again. The Spending page says why and what to do.";
  }

  const until = formatDay(room.resetsOn, nowMs);

  return `Web search has stopped until ${until}, because of its allowance for the ${room.period}. The Spending page says more.`;
}

// A date such as 2030-11-05 with the day first, and with its year when that isn't the year now.
function formatDay(date: string, nowMs: number): string {
  const day = new Date(`${date}T00:00:00Z`);

  return day.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    ...(day.getUTCFullYear() === new Date(nowMs).getUTCFullYear() ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  });
}
