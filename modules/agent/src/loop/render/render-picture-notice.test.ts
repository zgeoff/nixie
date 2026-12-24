import { expect, test } from 'bun:test';
import { renderPictureNotice } from './render-picture-notice.ts';

test.each([
  {
    oversized: null,
    leftOut: 2,
    text: "To keep this conversation within its picture limit, nixie left out 2 older pictures. You can no longer see them: a marker stands where each one was, with the file's ID.",
  },
  {
    oversized: 'message' as const,
    leftOut: 3,
    text: "A message held more pictures than one request to this model carries, so nixie left out 3 pictures. You can no longer see them: a marker stands where each one was, with the file's ID.",
  },
  {
    oversized: 'result' as const,
    leftOut: 1,
    text: "A tool's result held more pictures than one request to this model carries, so nixie left out 1 picture. You can no longer see it: a marker stands where each one was, with the file's ID.",
  },
])('it says what was left out when the oversized record is $oversized', (row) => {
  expect(renderPictureNotice(row)).toBe(row.text);
});
