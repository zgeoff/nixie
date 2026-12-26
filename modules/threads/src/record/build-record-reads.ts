import { search } from '@heynixie/search';
import type { ThreadsOptions } from '../service/types.ts';
import { RECORD_SEARCH } from './record-search.ts';

// What threads.read needs, or null for a plan that doesn't offer it.
export function buildRecordReads(
  options: Pick<ThreadsOptions, 'isRecordSearchable' | 'scrubText'>,
) {
  if (options.isRecordSearchable !== true) {
    return null;
  }

  if (options.scrubText === undefined) {
    throw new Error('isRecordSearchable needs scrubText; pass scrubText to threads.create()');
  }

  return { search: search.use(RECORD_SEARCH), scrubText: options.scrubText };
}
