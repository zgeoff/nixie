import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { BACKUPS_KEEP_FORGOTTEN_TEXT } from './constants.ts';

const line = css({ color: 'textMuted', fontSize: 'sm', marginTop: '1' });

// The warning that a page shows once a forget is done.
export function AfterForgetLines(): ReactNode {
  return <p className={line}>{BACKUPS_KEEP_FORGOTTEN_TEXT}</p>;
}
