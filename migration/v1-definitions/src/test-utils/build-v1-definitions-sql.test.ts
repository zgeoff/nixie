import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { buildV1DefinitionsSQL } from './build-v1-definitions-sql.ts';

test("it seeds a written skill whose files read back as v1's JSON, quotes included", () => {
  const opened = createV1TestSource({
    records: [],
    extraSQL: buildV1DefinitionsSQL({
      writtenSkills: [
        {
          approvalID: 'approval-1',
          proposalID: 'proposal-1',
          name: 'compost',
          skillHash: 'hash-1',
          state: 'in_force',
          approvedAt: 1000,
          updatedAt: 2000,
          files: { 'SKILL.md': "Turn the heap's top.\n" },
        },
      ],
      promptApprovals: [],
      seeds: [],
    }),
  });

  onTestFinished(() => {
    opened.close();
  });

  const rows = opened.source.all(
    'SELECT written.name, written.updated_at, version.files FROM written_skills AS written JOIN skill_versions AS version USING (skill_hash)',
  );

  expect(rows).toStrictEqual([
    { name: 'compost', updated_at: 2000, files: String.raw`{"SKILL.md":"Turn the heap's top.\n"}` },
  ]);
});

test('it seeds a written skill with no files as a row with no skill_versions row', () => {
  const opened = createV1TestSource({
    records: [],
    extraSQL: buildV1DefinitionsSQL({
      writtenSkills: [
        {
          approvalID: 'approval-1',
          proposalID: 'proposal-1',
          name: 'compost',
          skillHash: 'hash-1',
          state: 'in_force',
          approvedAt: 1000,
          updatedAt: 2000,
          files: null,
        },
      ],
      promptApprovals: [],
      seeds: [],
    }),
  });

  onTestFinished(() => {
    opened.close();
  });

  const rows = opened.source.all(
    'SELECT written.name, version.files FROM written_skills AS written LEFT JOIN skill_versions AS version USING (skill_hash)',
  );

  expect(rows).toStrictEqual([{ name: 'compost', files: null }]);
});
