import { expect, mock, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { registerStubIntersectionObserver } from '../test-utils/register-stub-intersection-observer.ts';
import { render } from '../test-utils/render.tsx';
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
    'a point on a file',
    {
      label: 'Click',
      file: { type: 'files.file', id: 'file-1' },
      point: { x: 120, y: 80 },
      facts: { name: 'plan.pdf', type: 'application/pdf' },
    },
    null,
    /^plan\.pdf \(application\/pdf\), at the point 120, 80$/u,
  ],
  [
    'a file nixie can no longer read',
    { label: 'Photo', file: { type: 'files.file', id: 'file-1' } },
    null,
    /^A stored file$/u,
  ],
])('it shows %s in words', (_name, field, draft, expected) => {
  const markup = renderToStaticMarkup(
    <QuestionField draft={draft} field={field} isReadOnly={false} onDraft={() => {}} />,
  );

  expect(markup).toMatch(expected);
});

test('it shows a picture above its name', async () => {
  const view = registerStubIntersectionObserver();
  const stub = buildStubNixie({});

  const openFile = mock<typeof stub.nixie.client.openFile>(() =>
    Promise.resolve({ kind: 'opened', file: new File(['x'], 'fence.png') }),
  );

  const rendered = render(
    <QuestionField
      draft={null}
      field={{
        label: 'Picture to change',
        file: { type: 'files.file', id: 'file-1' },
        facts: { name: 'fence.png', type: 'image/png' },
      }}
      isReadOnly={false}
      onDraft={() => {}}
    />,
    { nixie: { ...stub.nixie, client: { ...stub.nixie.client, openFile } } },
  );

  view.setIntersecting(rendered.getByText('Loading…'), true);

  const picture = await rendered.findByRole('img', { name: 'fence.png' });

  expect(picture).toBeVisible();
  expect(rendered.container).toHaveTextContent('fence.png (image/png)');
});
