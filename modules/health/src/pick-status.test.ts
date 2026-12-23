import { expect, test } from 'bun:test';
import { pickStatus } from './pick-status.ts';

test.each([
  { title: 'every part is ready', failing: [], status: 'ready' },
  { title: 'only advice fails', failing: ['advice'], status: 'ready' },
  { title: 'a dependency fails', failing: ['dependency', 'advice'], status: 'degraded' },
  { title: 'a required part fails', failing: ['required'], status: 'unready' },
  {
    title: 'a required part and a dependency both fail',
    failing: ['required', 'dependency'],
    status: 'unready',
  },
] as const)('it is $status when $title', (row) => {
  const failing: readonly string[] = row.failing;

  const status = pickStatus(
    (['required', 'dependency', 'advice'] as const).map((weight) => ({
      weight,
      isReady: !failing.includes(weight),
    })),
  );

  expect(status).toBe(row.status);
});
