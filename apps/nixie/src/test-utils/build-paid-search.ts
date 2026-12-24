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
  if (room.resetsOn === null) {
    return "Web search has stopped, and a new day won't start it again. The Spending page says why and what to do.";
  }

  const used = room.period === 'day' ? "today's allowance" : `its allowance for the ${room.period}`;

  return `Web search has used ${used}. It works again on ${room.resetsOn}.`;
}
