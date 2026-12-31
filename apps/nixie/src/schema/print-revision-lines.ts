import { listEventMigrations, listOwnerSchemas } from '@heynixie/kernel';
import { listNixieFeatures } from './list-nixie-features.ts';
import { readRevisionLines } from './read-revision-lines.ts';

const features = listNixieFeatures();

const lines = await readRevisionLines(listOwnerSchemas(features), listEventMigrations(features));

await Bun.write(Bun.stdout, `${lines.join('\n')}\n`);
