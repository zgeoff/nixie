import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import type { UserEdit } from '../../types.ts';

export interface PinnedCard {
  readonly text: string;
  readonly edits: readonly UserEdit[];
}

export interface TestBoardOptions {
  readonly prepare: (signal: AbortSignal) => Promise<void>;

  // Throws to fail the check of a card with the text.
  readonly check: (text: string) => void;
  readonly onPinned: (card: PinnedCard) => void;
}

// A feature that pins cards to a board. A card uses its place, which goes when its text changes.
// count writes an event of the board's own, as a hook of the distribution would.
export function buildTestBoard(options: TestBoardOptions) {
  const kit = defineFeature<object>()({
    name: 'board',
    subjects: {
      card: { shortIDPrefix: 'crd', forget: 'plain' },
      place: { shortIDPrefix: 'plc', forget: 'plain' },
      tally: { shortIDPrefix: 'tly', forget: 'plain' },
    },
    migrations: [],
  });

  const cards = kit.projection({
    name: 'cards',
    version: 1,
    kinds: ['board.card-pinned', 'board.answer-counted'],
    reset: () => Promise.resolve(),
    apply: () => Promise.resolve(),
    forget: () => Promise.resolve(),
  });

  const text = z.string().min(1);
  const place = z.string().optional();

  const pin = kit.operation({
    description: 'Pins a card.',
    input: z.object({ text, place }),
    content: ['text'],
    output: z.object({ card: z.string() }),
    check: (input) => {
      options.check(input.text);

      return [];
    },
    impact: (input) => ({
      changesData: true,
      undoable: true,
      destinations: [],
      widensAccess: false,
      uses: input.place === undefined ? [] : [{ type: 'board.place', id: input.place }],
    }),
    describe: (input) => ({
      sentence: 'Pin a card',
      fields: [
        {
          label: 'Text',
          value: input.text,
          edit: { path: ['text'], kind: 'text', clears: [['place']] },
        },
      ],
    }),
    prepare: (_input, context) => options.prepare(context.signal),
    apply: async (tx, input) => {
      options.onPinned({ text: input.text, edits: tx.action.edits });

      const card = tx.newSubject('board.card');

      await tx.append({ kind: 'board.card-pinned', subject: card });

      return done({ card: card.id });
    },
  });

  const count = kit.port((tx) =>
    tx.append({ kind: 'board.answer-counted', subject: tx.newSubject('board.tally') }),
  );

  return {
    feature: kit.feature({ projections: [cards], operations: { 'board.pin': pin } }),
    count,
  };
}
