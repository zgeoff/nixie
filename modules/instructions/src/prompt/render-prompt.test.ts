import { expect, test } from 'bun:test';
import { renderPrompt } from './render-prompt.ts';

function setupTest() {
  return {
    shape: {
      paths: ['persona', 'owner.name'],
      parts: {
        seed: { text: 'Put a seed from {{ owner.name }} in the tin.' },
        places: { text: 'Places: {{ parts.seed }}' },
      },
      template: '{{ persona }}\n\n{{ parts.places }}',
    },
  };
}

test('it keeps template braces in a value as plain text', () => {
  const ctx = setupTest();

  const rendered = renderPrompt(
    ctx.shape,
    { persona: 'You are {{ owner.name }}.', values: { 'owner.name': '{{ persona }}' } },
    undefined,
  );

  expect(rendered).toBe(
    'You are {{ owner.name }}.\n\nPlaces: Put a seed from {{ persona }} in the tin.',
  );
});

test('it renders an overridden template with the built-in parts', () => {
  const ctx = setupTest();

  const rendered = renderPrompt(
    ctx.shape,
    { persona: 'You are Pip.', values: { 'owner.name': 'Robin' } },
    { parts: {}, template: '{{ parts.seed }} {{ persona }}' },
  );

  expect(rendered).toBe('Put a seed from Robin in the tin. You are Pip.');
});

test('it fills an overridden part into a later part', () => {
  const ctx = setupTest();

  const rendered = renderPrompt(
    ctx.shape,
    { persona: '', values: { 'owner.name': 'Robin' } },
    { parts: { seed: 'Seeds go in a jar.' }, template: '{{ parts.places }}' },
  );

  expect(rendered).toBe('Places: Seeds go in a jar.');
});
