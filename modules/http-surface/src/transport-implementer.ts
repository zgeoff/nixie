import { contract } from '@heynixie/contract';
import { implement } from '@orpc/server';
import type { RequestContext } from './types.ts';

export const transportImplementer = implement(contract).$context<RequestContext>();
