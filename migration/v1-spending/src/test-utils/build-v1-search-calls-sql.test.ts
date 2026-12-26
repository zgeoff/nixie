import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { buildV1SearchCallsSQL } from './build-v1-search-calls-sql.ts';

test('#buildV1SearchCallsSQL makes the table with a row per day', () => {
  const v1 = createV1TestSource({
    records: [],
    extraSQL: buildV1SearchCallsSQL(['2026-11-02']),
  });

  onTestFinished(() => {
    v1.close();
  });

  expect(v1.source.all('select * from search_calls')).toStrictEqual([
    { day: '2026-11-02', count: 3 },
  ]);
});
