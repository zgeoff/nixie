import { expect, test } from 'bun:test';
import { replaceGeneratedBlock } from './replace-generated-block.ts';

test('it replaces the text between the markers of the named block', () => {
  expect(
    replaceGeneratedBlock(
      '# Doc\n\n<!-- generated:tags -->\n\nold table\n\n<!-- end generated:tags -->\n\nAfter.\n',
      'tags',
      'new table',
    ),
  ).toBe(
    '# Doc\n\n<!-- generated:tags -->\n\nnew table\n\n<!-- end generated:tags -->\n\nAfter.\n',
  );
});

test('it returns null for a doc that holds only a block with another name', () => {
  expect(
    replaceGeneratedBlock(
      '<!-- generated:packages -->\n\nold\n\n<!-- end generated:packages -->\n',
      'tags',
      'new',
    ),
  ).toBeNull();
});

test.each([
  { case: 'no end marker', doc: '<!-- generated:tags -->\n\nold\n' },
  { case: 'the end marker first', doc: '<!-- end generated:tags -->\n<!-- generated:tags -->\n' },
])('it returns null for a doc with $case', (row) => {
  expect(replaceGeneratedBlock(row.doc, 'tags', 'new')).toBeNull();
});
