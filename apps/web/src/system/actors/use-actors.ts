import { useQuery } from '@tanstack/react-query';
import { use } from 'react';
import invariant from 'tiny-invariant';
import { buildActQuery } from '../act/build-act-query.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { YouContext } from './you-context.ts';

export interface Actors {
  readonly youID: string;
  readonly labels: ReadonlyMap<string, string>;
}

// You, from the session, and every actor's label, which nixie keeps with its installation.
export function useActors(): Actors {
  const you = use(YouContext);
  const nixie = useNixieClient();

  invariant(you, 'render inside the signed-in app, which knows who you are');

  const actors = useQuery({
    ...buildActQuery(nixie, 'kernel.actors', {}),
    staleTime: Number.POSITIVE_INFINITY,
  });

  return {
    youID: you.id,
    labels: new Map((actors.data ?? []).map((actor) => [actor.id, actor.label])),
  };
}
