import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatForgetBackup } from './format-forget-backup.ts';

const line = css({ color: 'textMuted', fontSize: 'sm', marginTop: '1' });

// Says how the backup of a forget stands, from its first read after the forget on. An answer from
// before the forget could call it complete.
export function ForgetBackupLine(): ReactNode {
  const nixie = useNixieClient();

  const read = useQuery({
    ...buildOperationQuery(nixie, 'backups.read', {}),
    refetchOnMount: 'always',
  });

  if (!read.isFetchedAfterMount) {
    return null;
  }

  // A failed read keeps the answer of an earlier one.
  const backups = read.isError ? null : (read.data ?? null);

  return <p className={line}>{formatForgetBackup(backups)}</p>;
}
