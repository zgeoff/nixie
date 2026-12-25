import { expect, onTestFinished, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import invariant from 'tiny-invariant';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubSockets } from '../../system/test-utils/build-stub-sockets.ts';
import { render } from '../../system/test-utils/render.tsx';
import { ScreensProvider } from './screens-provider.tsx';

test('it tells nixie the new theme of a browser that draws no screen', async () => {
  const sockets = buildStubSockets<'screens.view'>();
  const root = globalThis.document.documentElement;

  root.dataset['theme'] = 'light';

  onTestFinished(() => {
    delete root.dataset['theme'];
  });

  render(<ScreensProvider onSignedOut={() => {}}>{null}</ScreensProvider>, {
    nixie: { ...buildStubNixie({}).nixie, openSocket: sockets.openSocket },
  });

  const socket = sockets.opened.at(-1);

  invariant(socket !== undefined, 'the provider opened a socket');

  act(() => {
    socket.accept({ screenID: 'scn_desk' });
  });

  root.dataset['theme'] = 'dark';

  await waitFor(() => {
    const newest = String(socket.sent.at(-1));

    expect(JSON.parse(newest)).toMatchObject({ kind: 'size', theme: 'dark', isDrawn: false });
  });
});
