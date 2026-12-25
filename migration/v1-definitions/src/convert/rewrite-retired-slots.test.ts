import { expect, test } from 'bun:test';
import { rewriteRetiredSlots } from './rewrite-retired-slots.ts';

test('it takes out each slot that is gone, with one reason for each kind', () => {
  expect(
    rewriteRetiredSlots(
      'Go.{{ parts.skillCatalog }}{{skillCatalog}} Report.{{ task.reportTargetSentence }}',
    ),
  ).toStrictEqual({
    text: 'Go. Report.',
    dropped: [
      'the list of skills now reaches the model beside the prompt, so the import leaves it out',
      'a report now always goes to the conversation, so the import leaves out the sentence that says where',
    ],
  });
});

test('it keeps every other slot, a misspelled one included', () => {
  expect(rewriteRetiredSlots('Ask {{ owner.name }} about {{ onwer.name }}.')).toStrictEqual({
    text: 'Ask {{ owner.name }} about {{ onwer.name }}.',
    dropped: [],
  });
});
