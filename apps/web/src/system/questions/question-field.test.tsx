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
      facts: { name: 'ferns.jpg', type: 'image/jpeg' },
    },
    null,
    /^ferns\.jpg \(image\/jpeg\)$/u,
  ],
  [
    'a point on a file',
    {
      label: 'Click',
      file: { type: 'files.file', id: 'file-1' },
      point: { x: 120, y: 80 },
      facts: { name: 'screen.png', type: 'image/png' },
    },
    null,
    /^screen\.png \(image\/png\), at the point 120, 80$/u,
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
      onDraft={() => {}}
      onSchemaDraft={() => {}}
    />,
  );

  expect(markup).toMatch(expected);
});
