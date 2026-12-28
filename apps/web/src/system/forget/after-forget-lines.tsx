import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { BACKUPS_KEEP_FORGOTTEN_TEXT } from './constants.ts';

const line = css({ color: 'textMuted', fontSize: 'sm', marginTop: '1' });

// What every page says under a forget that is done.
export function AfterForgetLines(): ReactNode {
  return <p className={line}>{BACKUPS_KEEP_FORGOTTEN_TEXT}</p>;
}
