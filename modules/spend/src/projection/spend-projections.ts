import type { Projection } from '@heynixie/log/records';
import { spendProviderHoldsProjection } from './spend-provider-holds-projection';
import { spendProviderRaisesProjection } from './spend-provider-raises-projection';
import { spendProviderStopsProjection } from './spend-provider-stops-projection';
import { spendRaisesProjection } from './spend-raises-projection';
import { spendRouteHoldsProjection } from './spend-route-holds-projection';
import { spendRouteRaisesProjection } from './spend-route-raises-projection';
import { spendRouteStopsProjection } from './spend-route-stops-projection';
import { spendStopProjection } from './spend-stop-projection';
import { spendTurnsProjection } from './spend-turns-projection';

export const spendProjections: readonly Projection[] = [
  spendStopProjection,
  spendRouteStopsProjection,
  spendRouteHoldsProjection,
  spendProviderStopsProjection,
  spendProviderHoldsProjection,
  spendRaisesProjection,
  spendRouteRaisesProjection,
  spendProviderRaisesProjection,
  spendTurnsProjection,
];
