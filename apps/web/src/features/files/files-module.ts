import type { WebModule } from '../../system/modules/types.ts';
import { CodeRunOffers } from './code-run-offers.tsx';
import { SentFile } from './sent-file.tsx';

// Files that messages carry, and the offer to forget the code run a forgotten message came from. A
// forget can erase a file while a message still holds it, so each erase reads the files again.
export const filesModule: WebModule = {
  name: 'files',
  watches: [{ eventKindPrefix: 'events.erased', operations: ['files.open'] }],
  erasingOperations: ['code.forget'],
  programOperations: ['code.run'],
  FileView: SentFile,
  SourceOffer: CodeRunOffers,
};
