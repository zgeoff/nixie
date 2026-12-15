import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { useNixieClient } from '../utils/use-nixie-client';
import { ClientLockContext } from './client-lock-context';
import { createClientLock } from './create-client-lock';

interface ClientLockProviderProps {
  readonly children: ReactNode;
}

export function ClientLockProvider(props: ClientLockProviderProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const router = useRouter();

  const [lock] = useState(() =>
    createClientLock({
      clock: nixie.clock,
      sessions: nixie.client.sessions,
      onCover: () => {
        document.title = 'nixie';

        queryClient.clear();
      },
      onReopen: async () => {
        queryClient.clear();

        await router.invalidate();
      },
    }),
  );

  useEffect(lock.start, [lock]);

  const view = useSyncExternalStore(lock.subscribe, lock.getSnapshot, lock.getSnapshot);

  return (
    <ClientLockContext
      value={{
        ...view,
        isCovered: lock.isCovered,
        lock: lock.lock,
        signOut: lock.signOut,
        confirm: lock.confirm,
        check: lock.check,
      }}
    >
      {props.children}
    </ClientLockContext>
  );
}
