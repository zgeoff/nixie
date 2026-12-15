import type { Space } from '@heynixie/core';
import { feature, operation } from '@heynixie/core';
import { z } from 'zod';

export const note = z.object({ id: z.string(), title: z.string(), tag: z.string() });

export type Note = z.output<typeof note>;

const searchInput = z.object({ tag: z.string() });
const saveInput = z.object({ title: z.string() });
const notes = z.array(note);

export function notebook(space: Space) {
  const search = operation({
    help: 'Find notes by tag',
    example: { tag: 'orchard' },
    input: searchInput,
    output: notes,
    run: async (input) => {
      const stored = await space.list(note);

      return stored.filter((item) => item.tag === input.tag);
    },
  });

  const save = operation({
    help: 'Save a note in the inbox',
    example: { title: 'Inspect seedlings' },
    input: saveInput,
    output: note,
    run: (input, ctx) =>
      space.putOnce(ctx.attempt, { id: ctx.attempt, title: input.title, tag: 'inbox' }),
  });

  return feature('notebook', 'Find and save notes', { search, save });
}
