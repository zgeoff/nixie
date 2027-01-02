import { parseStored } from '@heynixie/kernel';
import { SEEN_KIND } from '../constants.ts';
import { getNamedItem } from '../sends/get-named-item.ts';
import type { SettledItem } from '../sends/settled-item.ts';
import { fileFacts } from './file-facts.ts';
import type { FileFacts } from './file-facts.ts';

export interface KeptFile extends Pick<SettledItem, 'googleID' | 'version'> {
  readonly facts: FileFacts;
}

// What nixie kept of the file that a call names.
export function parseFileFacts(item: SettledItem | null): KeptFile {
  const named = getNamedItem(item);

  return {
    googleID: named.googleID,
    version: named.version,
    facts: parseStored(SEEN_KIND, fileFacts, named.facts),
  };
}
