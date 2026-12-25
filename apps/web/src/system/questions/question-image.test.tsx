import { expect, test } from 'bun:test';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { render } from '../test-utils/render.tsx';
import { QuestionImage } from './question-image.tsx';

function setupTest() {
  const stub = buildStubNixie({
    'files.open': { name: 'plan', mediaType: 'application/pdf', bytes: 1_258_291 },
  });

  return {
    ...stub,

    // Answers the bytes of every file with this picture.
    renderPicture: (field: Parameters<typeof QuestionImage>[0]['field']) =>
      render(<QuestionImage field={field} />, {
        nixie: {
          ...stub.nixie,
          client: {
            ...stub.nixie.client,
            openFile: () =>
              Promise.resolve({
                kind: 'opened',
                file: new File(['x'], 'beds.png', { type: 'image/png' }),
              }),
          },
        },
      }),
  };
}

test('it shows a file by its name and its size', async () => {
  const ctx = setupTest();

  const rendered = render(
    <QuestionImage
      field={{
        label: 'File',
        file: { type: 'files.file', id: 'file-1' },
        facts: { name: 'plan.pdf', type: 'application/pdf' },
      }}
    />,
    { nixie: ctx.nixie },
  );

  await rendered.findByText('plan.pdf (1.2 MiB)');

  expect(ctx.calls.at(-1)).toStrictEqual({ operation: 'files.open', input: { file: 'file-1' } });
});

test('it shows a file by its name and its type when nixie gives no size', async () => {
  const ctx = setupTest();

  ctx.updateResult('files.open', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'no-file' },
  });

  const rendered = render(
    <QuestionImage
      field={{
        label: 'File',
        file: { type: 'files.file', id: 'file-1' },
        facts: { name: 'plan.pdf', type: 'application/pdf' },
      }}
    />,
    { nixie: ctx.nixie },
  );

  await expect(rendered.findByText('plan.pdf (application/pdf)')).resolves.toBeInTheDocument();
});

test('it shows a picture with its name and its size below', async () => {
  const ctx = setupTest();

  const rendered = ctx.renderPicture({
    label: 'File',
    file: { type: 'files.file', id: 'file-1' },
    facts: { name: 'beds.png', type: 'image/png' },
  });

  await rendered.findByRole('img', { name: 'beds.png (image/png)' });

  await expect(rendered.findByText('beds.png (1.2 MiB)')).resolves.toBeInTheDocument();
});

test('it shows a picture that an action points at with no words below', async () => {
  const ctx = setupTest();

  const rendered = ctx.renderPicture({
    label: 'Screen',
    file: { type: 'files.file', id: 'file-1' },
    facts: { name: 'beds.png', type: 'image/png' },
    point: { x: 0.5, y: 0.25 },
  });

  await rendered.findByRole('img', { name: 'beds.png (image/png), at the point 0.5, 0.25' });

  expect(rendered.container.textContent).toBe('');
});
