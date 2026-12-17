import { contract } from '@heynixie/contract';
import { implement } from '@orpc/server';
import type { RequestContext } from './types.ts';

export const apiImplementer = implement(contract).$context<RequestContext>();
