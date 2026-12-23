import { match } from 'ts-pattern';
import { SAVED_STORES_FOLDER } from './constants.ts';
import { STORY_PARTS } from './story-parts.ts';
import { writeNextStore } from './write-next-store.ts';

// Runs the story for bun run stores:save. Pass --first only when the user asks for store 0001.
const step = await writeNextStore({
  folder: SAVED_STORES_FOLDER,
  parts: STORY_PARTS,
  isFirst: Bun.argv.includes('--first'),
});

const report = match(step)
  .with({ kind: 'rewrite' }, () => 'wrote shapes.txt; no store is kept yet, so none was saved')
  .with(
    { kind: 'save' },
    (saved) => `wrote shapes.txt and saved store ${saved.store}: ${saved.features.join(', ')}`,
  )
  .with({ kind: 'nothing' }, () => 'shapes.txt already holds every shape the story writes')
  .exhaustive();

await Bun.write(Bun.stdout, `${report}\n`);
