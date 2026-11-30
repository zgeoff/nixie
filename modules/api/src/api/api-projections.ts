import type { Projection } from '@heynixie/log/records';
import { refusalsProjection } from '../refusal/refusals-projection';

export const apiProjections: readonly Projection[] = [refusalsProjection];
