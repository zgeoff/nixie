import type { WebModule } from '../../system/modules/types.ts';
import { CodeRunOffers } from './code-run-offers.tsx';
import { SentFile } from './sent-file.tsx';

// Files that messages carry, and the offer to forget the code run a forgotten message came from.
export const filesModule: WebModule = {
  name: 'files',
  FileView: SentFile,
  SourceOffer: CodeRunOffers,
};
