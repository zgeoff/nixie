import { join } from 'node:path';
import { readNixieListings } from './read-nixie-listings.ts';
import { renderOperationTypes } from './render-operation-types.ts';

const generatedPath = join(
  import.meta.dir,
  '../../../../../libs/contract/src/generated/operations.ts',
);

// Writes the operation types the web client imports, which operation-types.test.ts compares with
// the listings they come from.
const listings = await readNixieListings();

await Bun.write(generatedPath, renderOperationTypes(listings));
