import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { QuestionField } from './question-field.tsx';
import type { QuestionField as Field } from './types.ts';

function setupTest(field: Field, draft: string | null) {
  return (
    <QuestionField
      actionID="action-1"
      draft={draft}
      field={field}
      isEditing={false}
      isReadOnly={false}
      isRule={false}
      onDraft={() => {}}
      onSchemaDraft={() => {}}
      onTick={() => {}}
      schemaDraft={null}
      ticks={null}
    />
  );
}

test.each<[string, Field, string | null, RegExp]>([
  ['words', { label: 'Bed', value: 'Tomatoes' }, null, /^Tomatoes$/u],
  [
    'words being edited',
    { label: 'Text', value: 'They came.', edit: { path: ['text'], kind: 'text' } },
    'They came today.',
    /<label[^>]*>Text<\/label>.*<textarea[^>]*>They came today\.<\/textarea>/u,
  ],
  [
    'a field that has only a form',
    { label: 'Code', edit: { path: ['code'], kind: 'text' } },
    null,
    /<label[^>]*>Code<\/label>.*<textarea[^>]*><\/textarea>/u,
  ],
  [
    'HTML as it will look',
    { label: 'As it will look', html: '<p>They came.</p>' },
    null,
    /^<iframe [^>]*referrerPolicy="no-referrer" sandbox="" srcDoc="[^"]*&lt;p&gt;They came\.[^"]*" title="As it will look"><\/iframe>$/u,
  ],
  [
    'a file nixie can no longer read',
    { label: 'Photo', file: { type: 'files.file', id: 'file-1' } },
    null,
    /^A stored file$/u,
  ],
])('it shows %s in words', (_name, field, draft, expected) => {
  const markup = renderToStaticMarkup(setupTest(field, draft));

  expect(markup).toMatch(expected);
});

test('it folds a long list under its count and opens the full list on demand', async () => {
  const user = userEvent.setup();
  const words = '- a\n- b\n- c\n- d\n- e\n- f';
  const field: Field = { label: 'Beds', value: words, edit: { kind: 'list', path: ['beds'] } };
  const page = render(setupTest(field, null));
  const summary = page.getByText('6 items').closest('summary');

  expect(summary?.parentElement?.tagName).toBe('DETAILS');
  expect(summary?.parentElement).not.toHaveAttribute('open');

  await user.click(page.getByText('6 items'));

  expect(summary?.parentElement).toHaveAttribute('open');
  expect(summary?.nextElementSibling?.textContent).toBe(words);
});
