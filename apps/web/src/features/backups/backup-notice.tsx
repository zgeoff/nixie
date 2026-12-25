import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useEachMinute } from '../../system/utils/use-each-minute.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

const line = css({
  color: 'textMuted',
  fontSize: 'sm',
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '2',
  paddingInline: '4',
  width: 'full',
});

// Says on every page that a backup failed or is late, until storage receives one.
export function BackupNotice(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'backups.read', {}));

  // A backup turns late with no event.
  useEachMinute(() => {
    if (globalThis.document.visibilityState === 'visible') {
      void read.refetch();
    }
  });

  const notice = read.data?.state === 'on' ? read.data.notice : null;

  if (notice === null) {
    return null;
  }

  const time = <ShownTime atMs={notice.sinceMs} />;

  return (
    <p className={line} role="alert">
      {match(notice.cause)
        .with('failed', () => (
          <>
            nixie found a failed backup at {time}. nixie keeps its data, and the next backup tries
            again within the backup interval.
          </>
        ))
        .with('late', () => (
          <>
            nixie found at {time} that a backup had not uploaded within the backup interval. Check
            that the backup job runs.
          </>
        ))
        .exhaustive()}
    </p>
  );
}
