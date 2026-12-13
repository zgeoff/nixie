import type { LogInclude } from './types';

export const logIncludeNames = [
  'owner',
  'assistant',
  'tools',
  'tasks',
  'calls',
] as const satisfies readonly LogInclude[];

export const defaultLimit = 20;
export const defaultInclude: readonly LogInclude[] = ['owner', 'assistant'];

export const belongsToOtherReadMessage =
  'after does not belong to this read: it comes from a search, so start the read again without it';
