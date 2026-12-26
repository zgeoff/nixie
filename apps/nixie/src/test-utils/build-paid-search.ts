import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';
import type { AddToNixie } from '../start/test-utils/start-test-nixie.ts';

// A paid tool that stands in for web search, which costs the given dollars for each search, or an
// unknown price for null. It says that it changes nothing, as a search does, and takes no charge back.
export function buildPaidSearch(dollars: number | null): AddToNixie {
  return (_vault, spending) => {
    const paid = spending.paidFor('web.search');
    const kit = defineFeature<object>()({ name: 'stall', subjects: {}, migrations: [] });

    const search = kit.operation({
      description: 'Searches the market stall for a word.',
      input: z.object({ word: z.string() }),
      output: z.object({ found: z.string() }),
      impact: () => ({
        changesData: false,
        undoable: false,
        destinations: [],
        widensAccess: false,
      }),
      describe: (input) => ({ sentence: `Search the stall for ${input.word}`, fields: [] }),
      apply: async (tx, input) => {
        await paid.charge(tx.wired, { key: tx.action.id, dollars });

        return done({ found: `Three stalls sell ${input.word}.` });
      },
    });

    return {
      features: [kit.feature({ operations: { 'stall.search': search } })],
      rows: { 'stall.search': ['you', 'conversation'] },
    };
  };
}
