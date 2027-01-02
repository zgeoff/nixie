import { expect, test } from 'bun:test';
import { buildPromptRegistry } from './build-prompt-registry.ts';

test.each(['persona', 'instructions', 'shared'])(
  'it refuses an added prompt named %s, which is its own',
  (name) => {
    expect(() =>
      buildPromptRegistry({ prompts: { [name]: { values: [], parts: {}, template: '' } } }),
    ).toThrow(`instructions has its own ${name};`);
  },
);

test('it refuses an added prompt with a part named as the layout', () => {
  expect(() =>
    buildPromptRegistry({
      prompts: { label: { values: [], parts: { _template: 'Bean' }, template: '' } },
    }),
  ).toThrow('_template names the layout');
});
