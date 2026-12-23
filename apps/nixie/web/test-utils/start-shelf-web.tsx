import { PressWait, runForValue, startWeb, usePress } from '@heynixie/web';
import type { WebModule } from '@heynixie/web';
import { useMutation } from '@tanstack/react-query';
import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useParams } from '@tanstack/react-router';
import type { ReactNode } from 'react';

// The web entry of a made-up distribution whose shelf shows one password at a time.
const shelfModules: readonly WebModule[] = [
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
  const press = usePress('secrets.reveal', ref);
  const reveal = useMutation({ mutationFn: () => runForValue(press, { ref }) });

  return (
    <main>
      <h1>The shelf</h1>
      <button
        onClick={() => {
          reveal.mutate();
        }}
        type="button"
      >
        Show password
      </button>
      <PressWait press={press} />
      {reveal.isError ? <p role="alert">{reveal.error.message}</p> : null}
      {reveal.isSuccess ? <p>{reveal.data.value}</p> : null}
    </main>
  );
}

startWeb({ modules: shelfModules });
