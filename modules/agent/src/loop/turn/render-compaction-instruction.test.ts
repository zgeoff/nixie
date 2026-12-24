import { expect, test } from 'bun:test';
import { renderCompactionInstruction } from './render-compaction-instruction.ts';

test("it frames the instruction in v1's compaction element, with the owner's name and a word target", () => {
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
    owner: rendered.includes('what robin asked for that is not done'),
    sentenceStart: rendered.includes("6. Robin's recurring jokes"),
    unnamed: rendered.includes('the owner'),
  }).toStrictEqual({
    open: '<system-message type="compaction" id="a1b2c3d4e5f6" at="Tue 13 Oct, 14:05, Sydney">',
    close: '</system-message id="a1b2c3d4e5f6">',
    words: true,
    owner: true,
    sentenceStart: true,
    unnamed: false,
  });
});
