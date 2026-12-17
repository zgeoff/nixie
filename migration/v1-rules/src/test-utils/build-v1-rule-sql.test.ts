import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { readV1RuleSource } from '../read-v1-rule-source.ts';
import { buildMockV1RuleSource } from './build-mock-v1-rule-source.ts';
import { buildV1RuleSQL } from './build-v1-rule-sql.ts';

test("it builds v1's rule tables that read back as the rows it was given", () => {
  const rows = buildMockV1RuleSource(
    [{ id: "owner's-notes", outcome: 'allow', tools: ['notebook.write'] }],
    {
      folderRules: [{ rule_id: "owner's-notes", path: 'rules/notes.yaml' }],
      historyRows: {
        rule_revisions: 2,
        snapshot_rules: 0,
        seeded_rules: 1,
        rule_fires: 0,
        closed_rule_proposals: 2,
        suggested_rule_answers: 3,
        suggested_rule_checks: 1,
        suggested_rule_groups: 3,
      },
    },
  );

  const v1 = createV1TestSource({ records: [], extraSQL: buildV1RuleSQL(rows) });

  onTestFinished(() => {
    v1.close();
  });

  expect(readV1RuleSource(v1.source)).toStrictEqual(rows);
});
