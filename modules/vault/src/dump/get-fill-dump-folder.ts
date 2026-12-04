import { join } from 'node:path';
import type { VaultContext } from '../types';

// The folder in the data folder that holds the page dumps of failed fills
export function getFillDumpFolder(context: Pick<VaultContext, 'log'>): string {
  return join(context.log.writer.dataDir, 'debug', 'fill');
}
