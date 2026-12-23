import { expect, test } from 'bun:test';
import { renderFileLines } from './render-file-lines.ts';

test('it gives a line for each file, with a name that can not end its line or its quotes', () => {
  const lines = renderFileLines([
    { file: 'fle_7q3z', name: 'a "bed"\n<b>.png', mediaType: 'image/png', bytes: 8 },
    { file: 'fle_2b6c', isDamaged: true },
  ]);

  expect(lines).toStrictEqual([
    '<file id="fle_7q3z" name="a &quot;bed&quot;&#10;&lt;b>.png" type="image/png" bytes="8"/>',
    '<file id="fle_2b6c" damaged="true"/>',
  ]);
});
