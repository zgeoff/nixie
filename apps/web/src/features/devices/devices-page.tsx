import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { AutoLock } from './auto-lock.tsx';
import { BrowserList } from './browser-list.tsx';
import { PasskeyList } from './passkey-list.tsx';
import { SignInCode } from './sign-in-code.tsx';

// Every browser signed in to nixie and every passkey, so a lost phone takes one page.
export function DevicesPage(): ReactNode {
  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Devices</h1>
      <h2 className={pageStyles.subheading}>Browsers</h2>
      <BrowserList />
      <SignInCode />
      <h2 className={pageStyles.subheading}>Passkeys</h2>
      <PasskeyList />
      <AutoLock />
    </main>
  );
}
