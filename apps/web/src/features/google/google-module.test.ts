import { expect, test } from 'bun:test';
import { collectWatchedOperations } from '../../system/modules/collect-watched-operations.ts';
import { googleModule } from './google-module.ts';

test("it lists the accounts again on Google's answer to a forget, which comes while the page is open", () => {
  expect(collectWatchedOperations(googleModule.watches ?? [], 'secrets.removed')).toStrictEqual([
    'google.list-accounts',
  ]);
});
