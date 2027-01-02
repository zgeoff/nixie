import { Page, PageHeader, Section, TextField } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressLink } from '../../system/links/press-link.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { WalletModuleOptions } from './types.ts';
import { WalletPurchases } from './wallet-purchases.tsx';
import { WalletSpending } from './wallet-spending.tsx';

// What nixie spent, where and why: a month's total for each card and each shop, then the purchases.
export function WalletPage(props: WalletModuleOptions): ReactNode {
  const nixie = useNixieClient();
  const [month, setMonth] = useState(() => new Date(nixie.now()).toISOString().slice(0, 7));

  return (
    <Page>
      <PageHeader
        actions={<PressLink kind="plain" label="Vault" size="medium" to={props.cardsPage} />}
        title="Wallet"
      />
      <Section
        actions={
          <TextField
            label="Month"
            labelPlacement="hidden"
            onChange={(event) => {
              if (/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(event.target.value)) {
                setMonth(event.target.value);
              }
            }}
            type="month"
            value={month}
          />
        }
        title="Monthly spending"
      >
        <WalletSpending month={month} />
      </Section>
      <Section detail="All months, newest first" title="Purchases">
        <WalletPurchases />
      </Section>
    </Page>
  );
}
