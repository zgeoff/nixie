import { expect, test } from 'bun:test';
import { ruleBodySchema } from '../schema/rule-body-schema.ts';
import { makeRuleEdits } from './make-rule-edits.ts';

test('it draws the same edits and actions from the same seed', () => {
  const [first, second] = [makeRuleEdits(7), makeRuleEdits(7)].map((edits) => [
    edits.drawEdit(),
    edits.drawAction(),
    edits.drawRule(),
  ]);

  expect(first).toStrictEqual(second);
});

test('it draws rules that the schema takes', () => {
  const edits = makeRuleEdits(11);

  const isTaken = Array.from(
    { length: 200 },
    () => ruleBodySchema.safeParse(edits.drawEdit().after).success,
  );

  expect(isTaken).not.toContain(false);
});
