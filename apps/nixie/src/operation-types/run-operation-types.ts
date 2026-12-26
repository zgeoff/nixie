import { join } from 'node:path';
import { readNixieListings } from './read-nixie-listings.ts';
import { renderOperationTypes } from './render-operation-types.ts';

const generatedPath = join(import.meta.dir, '../../web/operations.ts');

// Writes the operation types beside the web entry, which run-operation-types.test.ts compares with
// the listings they come from.
const listings = await readNixieListings();

await Bun.write(generatedPath, renderOperationTypes(listings));
