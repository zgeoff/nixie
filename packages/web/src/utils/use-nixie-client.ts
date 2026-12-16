import { use } from 'react';
import invariant from 'tiny-invariant';
import type { NixieClient } from '../types.ts';
import { NixieClientContext } from './nixie-client-context.ts';

export function useNixieClient(): NixieClient {
  const nixie = use(NixieClientContext);

  invariant(nixie, 'render inside the signed-in app, which provides the nixie client');

  return nixie;
}
