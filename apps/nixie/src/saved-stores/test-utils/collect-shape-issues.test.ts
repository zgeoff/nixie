import { expect, test } from 'bun:test';
import { collectShapeIssues } from './collect-shape-issues.ts';

test('it names each written line that is not recorded, and the command to run', () => {
  const planted = 'garden.planted clear{} payload{} references[] attachments[]';
  const mown = 'garden.mown clear{} payload{} references[] attachments[]';

  expect(collectShapeIssues([mown, planted], [planted, 'an older line'])).toStrictEqual([
    `shapes.txt lacks this line; run bun run stores:save: ${mown}`,
  ]);
});
