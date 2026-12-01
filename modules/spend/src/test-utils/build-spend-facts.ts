import { buildMockGatewayStatus } from '@heynixie/models/test-utils';
import type { SpendFacts } from '../stop/pick-spend-stop';
import { buildSpendPeriods } from '../time/build-spend-periods';

// Facts at 16:42 UTC on 13 Nov 2026, with an answering gateway, no turns and no raise, under the
// default turn limits of 1000 a day, a cap of 2000 and 20000 a month.
export function buildSpendFacts(overrides: Partial<SpendFacts> = {}): SpendFacts {
  const now = Date.parse('2026-11-13T16:42:07Z');

  return {
    status: buildMockGatewayStatus(),
    turns: { day: 0, month: 0 },
    raise: null,
    routeRaises: {},
    providerRaises: {},
    limits: { dayTurns: 1000, dayTurnCap: 2000, monthTurns: 20_000 },
    now,
    statusAtMs: now,
    order: 1,
    periods: buildSpendPeriods(now, 'UTC'),
    ...overrides,
  };
}
