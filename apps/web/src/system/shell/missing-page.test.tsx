import { expect, test } from 'bun:test';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { MissingPage } from './missing-page.tsx';

function setupTest() {
  return { nixie: buildStubNixie({}).nixie };
}

test('it names a missing page and gives a way home even without modules', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<MissingPage />, { nixie: ctx.nixie });

  const main = await rendered.findByRole('main');

  expect(rendered.getByRole('heading', { level: 1 })).toHaveTextContent('Page not found');
  expect(main).toHaveTextContent('This browser has no page at this address.');
  expect(rendered.getByRole('link', { name: 'Go to the first page' })).toHaveAttribute('href', '/');
});
