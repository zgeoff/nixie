import { expect, test } from 'bun:test';
import { pickFileText } from './pick-file-text.ts';

test.each([
  {
    title: 'one line per file after the text',
    files: [
      { shortID: 'fle_ab12', name: 'pond.png', mediaType: 'image/png', bytes: 8 },
      { shortID: 'fle_cd34', name: 'frogs.mp3', mediaType: 'audio/mpeg', bytes: 20 },
    ],
    expected:
      'look at these\n<file id="fle_ab12" name="pond.png" type="image/png" bytes="8"/>\n<file id="fle_cd34" name="frogs.mp3" type="audio/mpeg" bytes="20"/>',
  },
  {
    title: 'no line for a file that has gone',
    files: [null, { shortID: 'fle_cd34', name: 'reed.gif', mediaType: 'image/gif', bytes: 3 }],
    expected: 'look at these\n<file id="fle_cd34" name="reed.gif" type="image/gif" bytes="3"/>',
  },
  {
    title: 'a name escaped so it cannot close the line',
    files: [{ shortID: 'fle_ab12', name: 'a "b" <c> & d', mediaType: 'image/png', bytes: 1 }],
    expected:
      'look at these\n<file id="fle_ab12" name="a &quot;b&quot; &lt;c> &amp; d" type="image/png" bytes="1"/>',
  },
  {
    title: 'a name with line breaks on one line',
    files: [{ shortID: 'fle_ab12', name: 'two\nlines\r.png', mediaType: 'image/png', bytes: 1 }],
    expected:
      'look at these\n<file id="fle_ab12" name="two&#10;lines&#13;.png" type="image/png" bytes="1"/>',
  },
])('#pickFileText writes $title', (row) => {
  expect(pickFileText('look at these', row.files)).toBe(row.expected);
});
