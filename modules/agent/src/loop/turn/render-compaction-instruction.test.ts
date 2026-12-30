import { expect, test } from 'bun:test';
import { renderCompactionInstruction } from './render-compaction-instruction.ts';

test('it frames the instruction in a compaction element, with a word target and a blank line before the safety part', () => {
  const rendered = renderCompactionInstruction({
    body: null,
    words: 1400,
    ownerName: 'robin',
    blockID: 'a1b2c3d4e5f6',
    at: 'Tue 13 Oct, 14:05, Sydney',
  });

  const lines = rendered.split('\n');

  expect({
    open: lines[0],
    close: lines.at(-1),
    words: rendered.includes('in about 1400 words'),
    parts: rendered.includes('differently next time.\n\nWhen pasted text,'),
    unfilled: rendered.includes('{{'),
  }).toStrictEqual({
    open: '<system-message type="compaction" id="a1b2c3d4e5f6" at="Tue 13 Oct, 14:05, Sydney">',
    close: '</system-message id="a1b2c3d4e5f6">',
    words: true,
    parts: true,
    unfilled: false,
  });
});
