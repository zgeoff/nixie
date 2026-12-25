import { expect, test } from 'bun:test';
import type { OpenedFile } from '@heynixie/contract';
import { waitFor } from '@zgeoff/testing';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { registerStubIntersectionObserver } from '../test-utils/register-stub-intersection-observer.ts';
import { render } from '../test-utils/render.tsx';
import { Thumbnail } from './thumbnail.tsx';

function setupTest() {
  const view = registerStubIntersectionObserver();
  const nixie = buildStubNixie({}).nixie;
  const opened: unknown[] = [];

  return {
    view,
    opened,
    renderThumbnail: (answer: () => Promise<OpenedFile>) =>
      render(<Thumbnail alt="beds.png" fileID="fle_bean" />, {
        nixie: {
          ...nixie,
          client: {
            ...nixie.client,
            openFile: (file, options) => {
              opened.push([file, options]);

              return answer();
            },
          },
        },
      }),
  };
}

test('it loads the small picture once it scrolls into view, and not before', async () => {
  const ctx = setupTest();

  const rendered = ctx.renderThumbnail(() =>
    Promise.resolve({ kind: 'opened', file: new File(['x'], 'beds.png', { type: 'image/webp' }) }),
  );

  const before = [...ctx.opened];

  ctx.view.setIntersecting(rendered.getByText('Loading…'), true);

  const picture = await rendered.findByRole('img', { name: 'beds.png' });

  expect(picture).toHaveAttribute('src', expect.stringMatching(/^blob:/u));

  expect({ before, opened: ctx.opened }).toStrictEqual({
    before: [],
    opened: [['fle_bean', { size: 'thumbnail' }]],
  });
});

test('it draws nothing for a file that has no small picture', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderThumbnail(() => Promise.resolve({ kind: 'missing' }));

  ctx.view.setIntersecting(rendered.getByText('Loading…'), true);

  await waitFor(() => {
    expect(rendered.container).toBeEmptyDOMElement();
  });
});

test.each([
  ['is out of reach', () => Promise.reject(new Error('no network'))],
  ['refuses the file', () => Promise.resolve({ kind: 'refused', result: {} } as const)],
])('it says that the picture is unavailable when nixie %s', async (_what, answer) => {
  const ctx = setupTest();
  const rendered = ctx.renderThumbnail(answer);

  ctx.view.setIntersecting(rendered.getByText('Loading…'), true);

  await expect(rendered.findByText('Unavailable')).resolves.toBeInTheDocument();
});
