import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';

// A feature that writes and burns the pages of a diary, whose words only the user reads.
export function buildTestDiary() {
  const kit = defineFeature<object>()({
    name: 'diary',
    subjects: {
      page: { shortIDPrefix: 'pag', forget: 'plain' },
      book: { shortIDPrefix: 'bok', forget: 'plain' },
    },
    migrations: [],
  });

  const pages = kit.projection({
    name: 'pages',
    version: 1,
    kinds: ['diary.page-written'],
    reset: () => Promise.resolve(),
    apply: () => Promise.resolve(),
    forget: () => Promise.resolve(),
  });

  const write = kit.operation({
    description: 'Writes a page.',
    input: z.object({ body: z.string().min(1), book: z.string() }),
    content: ['body'],
    output: z.object({ page: z.string() }),
    impact: (input) => ({
      changesData: true,
      undoable: true,
      destinations: [],
      widensAccess: false,
      uses: [{ type: 'diary.book', id: input.book }],
    }),
    describe: (input) => ({
      sentence: 'Write a private page',
      fields: [
        { label: 'Book', value: input.book },
        {
          label: 'Text',
          value: input.body,
          edit: { path: ['body'], kind: 'text' },
          isPrivate: true,
        },
      ],
    }),
    apply: async (tx) => {
      const page = tx.newSubject('diary.page');

      await tx.append({ kind: 'diary.page-written', subject: page });

      return done({ page: page.id });
    },
  });

  // Leaves its private line's input out of content, so its card can't be drawn.
  const burn = kit.operation({
    description: 'Burns a page.',
    input: z.object({ why: z.string(), book: z.string() }),
    content: ['book'],
    output: z.null(),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: (input) => ({
      sentence: 'Burn a page',
      fields: [
        {
          label: 'Why',
          value: input.why,
          edit: { path: ['why'], kind: 'text' },
          isPrivate: true,
        },
      ],
    }),
    apply: () => done(null),
  });

  return kit.feature({
    projections: [pages],
    operations: { 'diary.write': write, 'diary.burn': burn },
  });
}
