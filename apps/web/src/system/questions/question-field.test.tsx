import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { QuestionField } from './question-field.tsx';
import type { QuestionField as Field } from './types.ts';

test.each<[string, Field, string | null, RegExp]>([
  ['words', { label: 'Bed', value: 'Tomatoes' }, null, /^Tomatoes$/u],
  ['a private line', { label: 'Text', isPrivate: true }, null, /^<span [^>]*>Private<\/span>$/u],
  [
    'words being edited',
    { label: 'Text', value: 'They came.', edit: { path: ['text'], kind: 'text' } },
    'They came today.',
    /^<textarea aria-label="Text"[^>]*>They came today\.<\/textarea>$/u,
  ],
  [
    'a field that has only a form',
    { label: 'Code', edit: { path: ['code'], kind: 'text' } },
    null,
    /^<textarea aria-label="Code"[^>]*><\/textarea>$/u,
  ],
  [
    'HTML as it will look',
    { label: 'As it will look', html: '<p>They came.</p>' },
    null,
    /^<iframe [^>]*referrerPolicy="no-referrer" sandbox="" srcDoc="[^"]*&lt;p&gt;They came\.[^"]*" title="As it will look"><\/iframe>$/u,
  ],
  [
    'a file',
    {
      label: 'Photo',
      file: { type: 'files.file', id: 'file-1' },
      facts: { name: 'ferns.pdf', type: 'application/pdf' },
    },
    null,
    /^ferns\.pdf \(application\/pdf\)$/u,
  ],
  [
    'a long list',
    {
      label: 'Beds',
      value: '- a\n- b\n- c\n- d\n- e\n- f',
      edit: { kind: 'list' as const, path: ['beds'] },
    },
    null,
    /^<details><summary>6 items<\/summary>- a\n- b\n- c\n- d\n- e\n- f<\/details>$/u,
  ],
  [
    'a file nixie can no longer read',
    { label: 'Photo', file: { type: 'files.file', id: 'file-1' } },
    null,
    /^A stored file$/u,
  ],
])('it shows %s in words', (_name, field, draft, expected) => {
  const markup = renderToStaticMarkup(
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
      ticks={null}
      schemaDraft={null}
    />,
  );

  expect(markup).toMatch(expected);
});
