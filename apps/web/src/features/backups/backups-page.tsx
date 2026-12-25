import { useMutation, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { readRefusalCode } from '../../system/act/read-refusal-code.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatForgetLeft } from './format-forget-left.ts';
import type { BackupsOn } from './types.ts';

// How the backups stand, as nixie last saw them.
export function BackupsPage(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'backups.read', {}));

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Backups</h1>
      {read.isPending ? <p className={pageStyles.muted}>Loading your backups…</p> : null}
      {read.isError ? (
        <p role="alert">
          Your backups did not load. {describeCallError(read.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void read.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {read.data?.state === 'off' ? (
        <>
          <p>Backups are off, so nixie makes no copy of what it holds.</p>
          <p>Copies you made by hand may still hold what you forgot.</p>
        </>
      ) : null}
      {read.data?.state === 'on' ? <BackupsState backups={read.data} /> : null}
    </main>
  );
}

interface BackupsStateProps {
  readonly backups: BackupsOn;
}

function BackupsState(props: BackupsStateProps): ReactNode {
  const backups = props.backups;

  return (
    <>
      <section aria-label="Last backup" className={pageStyles.stack}>
        {backups.waitsForResume ? (
          <p>Nothing is backed up until you resume nixie after the restore.</p>
        ) : (
          <p>
            <ReceivedSentence backups={backups} />
          </p>
        )}
        {backups.waiting === null ? null : (
          <p>
            Copy {backups.waiting.set} has waited for the backup job since{' '}
            <ShownTime atMs={backups.waiting.stagedAtMs} />.
          </p>
        )}
        {backups.failure === null ? null : <p>The newest backup failed: {backups.failure}</p>}
        <BackUpNow backups={backups} />
      </section>
      <section aria-label="Last check" className={pageStyles.stack}>
        <h2 className={pageStyles.subheading}>Last check</h2>
        <p>
          <CheckSentence backups={backups} />
        </p>
      </section>
      <section aria-label="What you forgot" className={pageStyles.stack}>
        <h2 className={pageStyles.subheading}>What you forgot</h2>
        <p>{formatForgetLeft(backups)}</p>
      </section>
      <section aria-label="The root key" className={pageStyles.stack}>
        <h2 className={pageStyles.subheading}>The root key</h2>
        <p>
          No backup holds nixie's root key, and you can't restore one without it. Keep a copy of the
          key somewhere safe, apart from your backups.
        </p>
      </section>
    </>
  );
}

function ReceivedSentence(props: BackupsStateProps): ReactNode {
  const backups = props.backups;

  if (backups.lastReceivedAtMs !== null) {
    return (
      <>
        Storage last received a backup on <ShownTime atMs={backups.lastReceivedAtMs} />.
      </>
    );
  }

  return backups.restoredCopyTakenAtMs === null ? (
    'Storage has received no backup yet.'
  ) : (
    <>
      Storage has received no backup since nixie was restored. nixie was restored from a backup
      taken on <ShownTime atMs={backups.restoredCopyTakenAtMs} />.
    </>
  );
}

function BackUpNow(props: BackupsStateProps): ReactNode {
  const press = usePress('backups.stage', props.backups);
  const stage = useMutation({ mutationFn: () => runOperation(press, {}) });

  // What the page showed at the press. The answer is old once the page shows something newer, such as
  // the copy.
  const [pressedOn, setPressedOn] = useState<BackupsOn | null>(null);
  const isCurrent = pressedOn === props.backups;

  return (
    <>
      <button
        className={pageStyles.button}
        disabled={stage.isPending}
        onClick={() => {
          setPressedOn(props.backups);

          stage.mutate();
        }}
        type="button"
      >
        Back up now
      </button>
      <PressWait press={press} />
      {stage.isSuccess && isCurrent ? (
        <p role="status">nixie makes a copy now, and the backup job sends it to storage.</p>
      ) : null}
      {stage.isError && isCurrent ? <p role="alert">{describeRefusal(stage.error)}</p> : null}
    </>
  );
}

const refusals: Readonly<Record<string, string>> = {
  off: 'Nothing changed: backups are off.',
  'restore-waits':
    'Nothing changed: resume nixie first, because it waits for you after the restore.',
  'set-waits': 'Nothing changed: a copy already waits for the backup job.',
};

function describeRefusal(error: unknown): string {
  const code = readRefusalCode(error);
  const refusal = code === null ? undefined : refusals[code];

  return refusal ?? describePressError('nixie was not asked for a backup.', error);
}

function CheckSentence(props: BackupsStateProps): ReactNode {
  const check = props.backups.lastCheck;

  if (check === null) {
    return props.backups.restoredCopyTakenAtMs === null
      ? 'nixie has checked no stored backup yet. It checks the newest one every 30 days.'
      : 'nixie has checked no stored backup since it was restored. It checks the newest one every 30 days.';
  }

  const at = <ShownTime atMs={check.atMs} />;

  return match(check.outcome)
    .with('opens', () => <>nixie checked your newest backup on {at}, and it opened.</>)
    .with('broken', () => (
      <>
        nixie checked your newest backup on {at}, and it didn't open. It checks again after a day.
      </>
    ))
    .with('no-answer', () => (
      <>
        nixie couldn't check your newest backup on {at}, because the backup job didn't fetch it. It
        tries again after a day.
      </>
    ))
    .exhaustive();
}
