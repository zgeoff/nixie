import { buildOperationKey } from '../../system/act/build-operation-query.ts';

// Starts the cache key of what was said on each call.
export const CALL_WORDS_KEY = [...buildOperationKey('threads.read'), 'call'] as const;
export const CALL_LINE_KEY = [...buildOperationKey('threads.read'), 'call-line'] as const;
