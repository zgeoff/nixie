import { expect, test } from 'bun:test';
import { useQuery } from '@tanstack/react-query';
import { createRoute } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { useCatchingUp } from '../live/use-catching-up.ts';
import type { WebModule } from '../modules/types.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { buildStubNixie } from './build-stub-nixie.ts';
import { renderLivePages } from './render-live-pages.tsx';

function setupTest() {
  const watched = 'kernel.actors';

  // The number of actors that the page last read.
  const ActorCount = (): ReactNode => {
    const nixie = useNixieClient();
    const actors = useQuery(buildOperationQuery(nixie, watched, {}));
    const isCatchingUp = useCatchingUp(watched);

    return (
      <p>
        {isCatchingUp ? 'Catching up with' : 'Actors:'} {actors.data?.length}
      </p>
    );
  };

  const module: WebModule<string> = {
    name: 'shed',
    routes: (root) => [
      createRoute({ getParentRoute: () => root, path: '/shed', component: ActorCount }),
    ],
    watches: [{ eventKindPrefix: 'events.erased', operations: [watched] }],
  };

  return { module, stub: buildStubNixie({ 'kernel.actors': [] }) };
}

test('it reads a page again after an erase', async () => {
  const ctx = setupTest();
  const rendered = renderLivePages({ ...ctx, path: '/shed' });

  await rendered.findByText('Actors: 0');

  ctx.stub.updateValue('kernel.actors', [{ id: 'actor-wren', role: 'assistant', label: 'Wren' }]);

  await rendered.readAgainAfterErase('kernel.actors');

  await expect(rendered.findByText('Actors: 1')).resolves.toBeInTheDocument();
});

test('it catches up once the page is back on screen and its next stream opens', async () => {
  const ctx = setupTest();
  const rendered = renderLivePages({ ...ctx, path: '/shed' });

  await rendered.findByText('Actors: 0');

  rendered.page.hide();

  await rendered.findByText('Catching up with 0');

  ctx.stub.updateValue('kernel.actors', [{ id: 'actor-wren', role: 'assistant', label: 'Wren' }]);
  rendered.page.show();

  await rendered.openStream(2);

  await expect(rendered.findByText('Actors: 1')).resolves.toBeInTheDocument();
});
