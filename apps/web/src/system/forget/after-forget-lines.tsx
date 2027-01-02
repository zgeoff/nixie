import { Note } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { BACKUPS_KEEP_FORGOTTEN_TEXT } from './constants.ts';

// The warning that a page shows once a forget is done.
export function AfterForgetLines(): ReactNode {
  return <Note>{BACKUPS_KEEP_FORGOTTEN_TEXT}</Note>;
}
