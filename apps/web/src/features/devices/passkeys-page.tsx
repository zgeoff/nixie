import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { AutoLock } from './auto-lock.tsx';
import { PasskeyList } from './passkey-list.tsx';

// Your passkeys, and what they open: a browser that locks by itself.
export function PasskeysPage(): ReactNode {
  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Passkeys</h1>
      <PasskeyList />
      <AutoLock />
    </main>
  );
}
