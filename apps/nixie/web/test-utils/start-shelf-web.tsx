import { PressWait, describeRequestError, runForValue, startWeb, useReveal } from '@heynixie/web';
import type { WebModule } from '@heynixie/web';
import { vaultModule } from '@heynixie/web/modules';
import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useParams } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';

// The web entry of a made-up distribution whose shelf shows one password at a time.
const shelfModules: readonly WebModule<string>[] = [
  vaultModule,
  {
    name: 'shelf',
    routes: (root: AnyRoute) => [
      createRoute({
        getParentRoute: () => root,
        path: '/shelf/$ref',
        component: ShelfPage,
      }),
    ],
  },
];

function ShelfPage(): ReactNode {
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const ref = params['ref'] ?? '';
  const press = useReveal();
  const [shown, setShown] = useState<string | null>(null);

  const showPassword = async (): Promise<void> => {
    try {
      const revealed = await runForValue(press, { ref });

      setShown(revealed.value);
    } catch (error) {
      setShown(describeRequestError(error));
    }
  };

  return (
    <main>
      <h1>The shelf</h1>
      <button
        onClick={() => {
          void showPassword();
        }}
        type="button"
      >
        Show password
      </button>
      <PressWait press={press} />
      {shown === null ? null : <p>{shown}</p>}
    </main>
  );
}

startWeb({ modules: shelfModules });
