import { expect, expectTypeOf, test } from 'bun:test';
import type { NeedsUserError } from './needs-user-error.ts';
import { SendRefusedError } from './send-refused-error.ts';

type Refusal = ConstructorParameters<typeof SendRefusedError>;

type Ask = ConstructorParameters<typeof NeedsUserError>;

test('#SendRefusedError takes no refusal that leaves out whether anything changed', () => {
  expectTypeOf<[string]>().not.toExtend<Refusal>();
  expectTypeOf<[string, { canClear: true }]>().not.toExtend<Refusal>();
  expectTypeOf<[string, { changed: 'nothing'; canClear: true }]>().toExtend<Refusal>();
});

test('#SendRefusedError takes no refusal that may have changed something and could clear', () => {
  const refusal = new SendRefusedError('the gate stuck', { changed: 'unknown' });

  expectTypeOf<Extract<Refusal[1], { changed: 'unknown' }>>().toEqualTypeOf<{
    readonly changed: 'unknown';
  }>();

  expect(refusal).toMatchObject({ changed: 'unknown', canClear: false, retryAfterMs: null });
});

test('#NeedsUserError takes no question that leaves out whether anything changed', () => {
  expectTypeOf<[string]>().not.toExtend<Ask>();
  expectTypeOf<[string, { fields: [] }]>().not.toExtend<Ask>();
  expectTypeOf<[string, { changed: 'nothing' }]>().toExtend<Ask>();
});
