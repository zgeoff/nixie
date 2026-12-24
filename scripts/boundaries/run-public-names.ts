import { join } from 'node:path';
import { PUBLIC_NAMES_PATH } from './constants.ts';
import { readPublicNames } from './read-public-names.ts';

// Writes the list of the kernel's public names. `bun run boundaries` fails while it is stale.
const root = join(import.meta.dir, '../..');

const names = await readPublicNames(root);

await Bun.write(join(root, PUBLIC_NAMES_PATH), `${names.expected.join('\n')}\n`);
