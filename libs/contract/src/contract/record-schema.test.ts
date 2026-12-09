import { expectTypeOf, test } from 'bun:test';
import type { LogRecord } from '../types';

test('it gives a record no worker field', () => {
  expectTypeOf<LogRecord>().not.toHaveProperty('worker');
});
