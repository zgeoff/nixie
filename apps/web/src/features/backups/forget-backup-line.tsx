import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useId } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatForgetBackup } from './format-forget-backup.ts';

const line = css({ color: 'textMuted', fontSize: 'sm', marginTop: '1' });

// Says how the backup of a forget stands. An answer from before the forget could call it complete, so
// the line shares neither the answer nor the read under way of anything else on the page.
export function ForgetBackupLine(): ReactNode {
  const nixie = useNixieClient();
  const id = useId();

  const read = useQuery({
    queryKey: [...buildOperationKey('backups.read'), 'after-forget', id],
    queryFn: () => runRead(nixie, 'backups.read', {}),
    refetchOnMount: 'always',
  });

  if (!read.isFetchedAfterMount) {
    return null;
  }

  // A failed read keeps the answer of an earlier one.
  const backups = read.isError ? null : (read.data ?? null);

  return <p className={line}>{formatForgetBackup(backups)}</p>;
}
