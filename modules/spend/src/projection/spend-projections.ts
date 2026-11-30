import type { Projection } from '@heynixie/log/records';
import { spendProviderRaisesProjection } from './spend-provider-raises-projection';
import { spendRaisesProjection } from './spend-raises-projection';
import { spendRouteRaisesProjection } from './spend-route-raises-projection';
import { spendTurnsProjection } from './spend-turns-projection';

export const spendProjections: readonly Projection[] = [
  spendRaisesProjection,
  spendRouteRaisesProjection,
  spendProviderRaisesProjection,
  spendTurnsProjection,
];
