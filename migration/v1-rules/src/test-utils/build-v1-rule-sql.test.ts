import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { buildV1RuleSQL } from './build-v1-rule-sql.ts';

test("it builds v1's rule tables with each rule in force under its version, and each removed one under none", () => {
  const v1 = createV1TestSource({
    records: [],
    extraSQL: buildV1RuleSQL({
      inForce: [{ id: "sam's-notes", outcome: 'allow' }],
      removed: ['gone'],
      updatedAtMs: 1000,
      historyRows: 2,
    }),
  });

  onTestFinished(() => {
    v1.close();
  });

  expect({
    rules: v1.source.all('SELECT * FROM rules ORDER BY rule_id'),
    versions: v1.source.all('SELECT * FROM rule_versions'),
    fires: v1.source.get('SELECT count(*) AS count FROM rule_fires'),
  }).toStrictEqual({
    rules: [
      { rule_id: 'gone', rule_hash: null, updated_at: 1000 },
      { rule_id: "sam's-notes", rule_hash: "hash-sam's-notes", updated_at: 1000 },
    ],
    versions: [{ rule_hash: "hash-sam's-notes", rule: '{"id":"sam\'s-notes","outcome":"allow"}' }],
    fires: { count: 2 },
  });
});
