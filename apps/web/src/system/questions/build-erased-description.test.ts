import { expect, test } from 'bun:test';
import { buildErasedDescription } from './build-erased-description.ts';

test.each([
  { name: 'the label of its button', isActionForgotten: false, sentence: 'Forget the seed list' },
  { name: 'its operation', isActionForgotten: true, sentence: 'garden.forget' },
])('it names an erased card by $name when the action forgotten is $isActionForgotten', (row) => {
  const drawn = {
    sentence: 'Forget the list of two bags of beans',
    approveLabel: 'Forget the seed list',
    fields: [{ label: 'Text', value: 'two bags of beans' }],
  };

  expect(buildErasedDescription(drawn, 'garden.forget', row.isActionForgotten)).toStrictEqual({
    sentence: row.sentence,
    approveLabel: 'Forget the seed list',
    fields: [],
  });
});
