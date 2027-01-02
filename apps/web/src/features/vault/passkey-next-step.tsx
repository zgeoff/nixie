import { Loading } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { readPasskeyNote } from './read-passkey-note.tsx';

interface PasskeyNextStepProps {
  readonly onDone: () => void;
}

// What to do with a passkey that Vault added. It is done at once when the passkey opens your locks.
export function PasskeyNextStep(props: PasskeyNextStepProps): ReactNode {
  const nixie = useNixieClient();
  const onDone = props.onDone;

  // read again for each passkey, because an older answer leaves it out
  const step = useQuery({
    queryKey: ['vault.passkey-next-step'],
    queryFn: () => readPasskeyNote(nixie),
    gcTime: 0,
  });

  const isDone = step.data === null;

  useEffect(() => {
    if (isDone) {
      onDone();
    }
  }, [isDone, onDone]);

  return (
    <>
      {step.isPending ? <Loading>Checking your locks…</Loading> : null}
      <ReadProblem read={step}>Your locks did not load.</ReadProblem>
      {step.data}
    </>
  );
}
