import { expect, test } from 'bun:test';
import { parseImagesClear } from './parse-images-clear.ts';

test('it reads an older edit that kept the IDs of reference pictures', () => {
  const clear = {
    file: 'file-1',
    from: 'source-1',
    profile: 'main',
    model: 'model-a',
    size: '100x50',
  };

  const edit = parseImagesClear('images.drawn', { ...clear, references: ['reference-1'] });

  expect(edit).toStrictEqual({ kind: 'images.drawn', clear });
});
