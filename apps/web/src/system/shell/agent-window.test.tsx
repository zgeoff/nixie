import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { AgentWindow } from './agent-window.tsx';

test('it follows the supplied order in the work window and keeps ties in installation order', async () => {
  const stub = buildStubNixie({});
  const user = userEvent.setup();

  const rendered = renderWithRouter(<AgentWindow />, {
    nixie: stub.nixie,
    modules: [
      {
        name: 'notes',
        Glance: () => <h3>Notes</h3>,
      },
      {
        name: 'jobs',
        glanceOrder: -1,
        Glance: () => <h3>Active work</h3>,
      },
      {
        name: 'plans',
        Glance: () => <h3>Plans</h3>,
      },
    ],
  });

  const show = await rendered.findByRole('button', { name: 'Show what nixie is doing' });

  await user.click(show);

  expect(
    rendered.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent),
  ).toStrictEqual(['Active work', 'Notes', 'Plans']);

  await user.click(rendered.getByRole('link', { name: 'See all activity' }));

  expect(rendered.queryByRole('dialog')).toBeNull();
  expect(rendered.router.state.location.pathname).toBe('/activity');
});
