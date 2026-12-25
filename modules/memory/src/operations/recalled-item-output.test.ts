import { expect, test } from 'bun:test';
import { z } from 'zod';
import { collectOutsideFields } from '../test-utils/collect-outside-fields.ts';
import { recalledItemOutput } from './recalled-item-output.ts';

test('it marks every word of an item from other sources, the labels alone of your own with labels from elsewhere, and none of your own', () => {
  const [own, relabelled, outside] = recalledItemOutput.options.map((branch) => {
    const fields = new Set(collectOutsideFields(z.toJSONSchema(branch), ''));

    return [...fields].toSorted();
  });

  const versionWords = [
    '.history.gist',
    '.history.quote',
    '.history.sources.words',
    '.history.text',
    '.history.topic',
  ];

  expect({ own, relabelled, outside }).toStrictEqual({
    own: versionWords,
    relabelled: ['.gist', ...versionWords, '.topic', '.triggers'],
    outside: ['.gist', ...versionWords, '.quote', '.sources.words', '.text', '.topic', '.triggers'],
  });
});
