import { parseStored } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { SEEN_KIND } from '../constants.ts';
import type { SettledItem } from '../sends/settled-item.ts';
import { fileFacts } from './file-facts.ts';
import type { FileFacts } from './file-facts.ts';

export interface KeptFile extends Pick<SettledItem, 'googleID' | 'version'> {
  readonly facts: FileFacts;
}

// What nixie kept of the file that a call names.
export function parseFileFacts(item: SettledItem | null): KeptFile {
  invariant(item !== null, 'the call names a file');

  return {
    googleID: item.googleID,
    version: item.version,
    facts: parseStored(SEEN_KIND, fileFacts, item.facts),
  };
}
