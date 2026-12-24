import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { P, match } from 'ts-pattern';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { isOutOfReach } from './is-out-of-reach.ts';
import { PageLink } from './page-link.tsx';
import type { ShownBackups } from './types.ts';

// When storage last took a backup. Nothing in an app without backups.
export function BackupLine(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'backups.read', {}));

  if (read.isPending || isOutOfReach(read.error)) {
    return null;
  }

  return (
    <section aria-label="Last backup">
      <h2 className={pageStyles.subheading}>Last backup</h2>
      <p>
        {read.isError
          ? `The backups did not load. ${describeCallError(read.error)}`
          : renderLastBackup(read.data)}
      </p>
      <PageLink to="/backups">See the backups</PageLink>
    </section>
  );
}

function renderLastBackup(backups: ShownBackups): ReactNode {
  return match(backups)
    .with({ state: 'off' }, () => 'Off: this nixie keeps no backups.')
    .with(
      { waitsForResume: true },
      () => 'Nothing is backed up until you resume nixie after the restore.',
    )
    .with(
      { lastReceivedAtMs: null, restoredCopyTakenAtMs: null },
      () => 'Storage has received no backup yet.',
    )
    .with({ lastReceivedAtMs: null, restoredCopyTakenAtMs: P.number }, (on) => (
      <>
        Storage has received no backup since nixie was restored. nixie was restored from a backup
        taken on <ShownTime atMs={on.restoredCopyTakenAtMs} />.
      </>
    ))
    .with({ lastReceivedAtMs: P.number }, (on) => (
      <>
        Last good backup: <ShownTime atMs={on.lastReceivedAtMs} />
      </>
    ))
    .exhaustive();
}
