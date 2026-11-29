import type { ReactNode } from 'react';
import { css } from '../styled-system/css';
import { PlaceList } from './place-list';

export interface PlacePageProps {
  readonly navigation?: ReactNode;
}

const layout = css({
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '4',
  paddingInline: '4',
});

const header = css({ alignItems: 'baseline', display: 'flex', justifyContent: 'space-between' });

export function PlacePage(props: PlacePageProps): ReactNode {
  return (
    <main className={layout}>
      <header className={header}>
        <h1 className={css({ fontSize: 'xl', fontWeight: 'bold' })}>Places</h1>
        {props.navigation}
      </header>
      <p>
        The websites, addresses, mail domains and numbers nixie deals with, each at one level. A
        raise to Act, an unblock and a key that covers subdomains ask for your passkey.
      </p>
      <PlaceList />
    </main>
  );
}
