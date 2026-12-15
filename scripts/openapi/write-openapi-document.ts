import { join } from 'node:path';
import { buildOpenAPIDocument } from '../../libs/contract/src/contract/build-openapi-document.ts';

const path = join(import.meta.dir, '..', '..', 'libs', 'contract', 'openapi.json');

const document = await buildOpenAPIDocument();

await Bun.write(path, `${JSON.stringify(document, null, 2)}\n`);

process.stdout.write(`wrote ${path}\n`);
