import { SAVED_STORES_FOLDER } from './constants.ts';
import { STORY_PARTS } from './story-parts.ts';
import { writeNextStore } from './write-next-store.ts';

// Runs the story for bun run stores:save, which names the parts whose stores to save, if any.
const saved = Bun.argv.slice(2);
const names = STORY_PARTS.map((part) => part.name ?? part.feature);
const unknown = saved.filter((name) => !names.includes(name));

if (unknown.length > 0) {
  throw new Error(
    `The story has no part named ${unknown.join(', ')}. Its parts are: ${names.join(', ')}`,
  );
}

const store = await writeNextStore({ folder: SAVED_STORES_FOLDER, parts: STORY_PARTS, saved });

const report =
  store === null
    ? 'wrote shapes.txt'
    : `wrote shapes.txt and saved store ${store}: ${saved.join(', ')}`;

await Bun.write(Bun.stdout, `${report}\n`);
