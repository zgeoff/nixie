import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { BACKUPS_KEEP_FORGOTTEN_TEXT } from '../../system/forget/constants.ts';

const line = css({ color: 'textMuted', fontSize: 'sm', marginTop: '1' });

export function ForgetBackupLine(): ReactNode {
  return <p className={line}>{BACKUPS_KEEP_FORGOTTEN_TEXT}</p>;
}
