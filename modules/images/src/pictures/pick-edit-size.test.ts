import { expect, test } from 'bun:test';
import { pickEditSize } from './pick-edit-size.ts';

test.each([
  { stored: '1920x480', size: '1536x1024' },
  { stored: '1000x1000', size: '1024x1024' },
  { stored: '1000x1100', size: '1024x1024' },
  { stored: '480x1920', size: '1024x1536' },
  { stored: '1536x1024', size: '1536x1024' },
  { stored: '1024x1024', size: '1024x1024' },
])('it draws an edit of a $stored picture at $size', (row) => {
  expect(pickEditSize(row.stored)).toBe(row.size);
});
