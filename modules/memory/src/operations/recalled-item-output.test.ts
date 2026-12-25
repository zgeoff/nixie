import { expect, test } from 'bun:test';
import { z } from 'zod';
import { collectOutsideFields } from '../test-utils/collect-outside-fields.ts';
import { recalledItemOutput } from './recalled-item-output.ts';

test('it marks every word of an item and a version from other sources, and none of your own', () => {
  const [own, outside] = recalledItemOutput.options.map((branch) =>
    collectOutsideFields(z.toJSONSchema(branch), '').toSorted(),
  );

  const versionWords = [
    '.history.gist',
    '.history.quote',
    '.history.sources.words',
    '.history.text',
    '.history.topic',
  ];

  expect({ own, outside }).toStrictEqual({
    own: versionWords,
    outside: ['.gist', ...versionWords, '.quote', '.sources.words', '.text', '.topic', '.triggers'],
  });
});
