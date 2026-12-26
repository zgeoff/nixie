import { useQuery } from '@tanstack/react-query';
import { use } from 'react';
import invariant from 'tiny-invariant';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { hasFirstTryEnded } from '../act/has-first-try-ended.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { YouContext } from './you-context.ts';

export interface Actors {
  readonly youID: string;
  readonly labels: ReadonlyMap<string, string>;
}

export interface ReadActors extends Actors {
  // whether the labels are here, so an actor with none is truly unknown
  readonly isLoaded: boolean;

  // whether the labels have loaded or failed
  readonly isSettled: boolean;
}

// You, from the session, and every actor's label, which nixie keeps with its installation.
export function useActors(): ReadActors {
  const you = use(YouContext);
  const nixie = useNixieClient();

  invariant(you, 'render inside the signed-in app, which knows who you are');

  const actors = useQuery({
    ...buildOperationQuery(nixie, 'kernel.actors', {}),
    staleTime: Number.POSITIVE_INFINITY,
  });

  return {
    youID: you.id,
    labels: new Map((actors.data ?? []).map((actor) => [actor.id, actor.label])),
    isLoaded: actors.data !== undefined,
    isSettled: hasFirstTryEnded(actors),
  };
}
