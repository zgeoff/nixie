import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { readV1RuleSource } from '../read-v1-rule-source.ts';
import { buildMockV1RuleSource } from './build-mock-v1-rule-source.ts';
import { buildV1RuleSQL } from './build-v1-rule-sql.ts';
import { buildV1SnapshotSQL } from './build-v1-snapshot-sql.ts';

test("it builds v1's definitions tables whose newest seed reads back as the tools' effects it was given", () => {
  const v1 = createV1TestSource({
    records: [],
    extraSQL: [
      ...buildV1RuleSQL(buildMockV1RuleSource([])),
      ...buildV1SnapshotSQL(new Map([["owner's.tool", ['read', 'send']]])),
    ],
  });

  onTestFinished(() => {
    v1.close();
  });

  expect(readV1RuleSource(v1.source).toolEffects).toStrictEqual(
    new Map([["owner's.tool", ['read', 'send']]]),
  );
});
