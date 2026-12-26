import { listNixieOwners } from './list-nixie-owners.ts';
import { readRevisionLines } from './read-revision-lines.ts';

const lines = await readRevisionLines(listNixieOwners());

await Bun.write(Bun.stdout, `${lines.join('\n')}\n`);
