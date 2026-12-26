import { buildOwner } from '@heynixie/storage';
import { ACTIONS_PROJECTION } from '../act/actions-projection.ts';
import { CREDITS_PROJECTION } from '../act/credits-projection.ts';
import { STOPPED_CAUSES_PROJECTION } from '../act/stopped-causes-projection.ts';
import type { Projection } from '../core-tier/types.ts';
import { HELD_ANSWERS_PROJECTION } from '../holds/held-answers-projection.ts';
import { HOLDS_PROJECTION } from '../holds/holds-projection.ts';
import { WORKER_FAILURES_PROJECTION } from '../host/workers/worker-failures-projection.ts';
import { NOTICES_PROJECTION } from '../notices/notices-projection.ts';
import { QUESTIONS_PROJECTION } from '../questions/questions-projection.ts';
import { REACH_RULINGS_PROJECTION } from '../reach/reach-rulings-projection.ts';
import { sendsProjection } from '../sends/sends-projection.ts';
import { KERNEL_MIGRATIONS } from './kernel-migrations.ts';
import type { KernelTables } from './kernel-tables.ts';

export const KERNEL_OWNER = buildOwner<KernelTables>('kernel', KERNEL_MIGRATIONS);

// Every kernel table but the installation and its actors is one of these projections.
export const KERNEL_PROJECTIONS: readonly Projection<KernelTables>[] = [
  ACTIONS_PROJECTION,
  CREDITS_PROJECTION,
  QUESTIONS_PROJECTION,
  sendsProjection,
  NOTICES_PROJECTION,
  WORKER_FAILURES_PROJECTION,
  STOPPED_CAUSES_PROJECTION,
  HOLDS_PROJECTION,
  HELD_ANSWERS_PROJECTION,
  REACH_RULINGS_PROJECTION,
];
