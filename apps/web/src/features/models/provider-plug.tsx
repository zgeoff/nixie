import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import type { ShownConnection, ShownProvider } from './types.ts';

interface ProviderPlugProps {
  readonly provider: Pick<ShownProvider, 'connect' | 'id'>;
  readonly accounts: readonly ShownConnection[];
}

const plug = css({
  width: '56px',
  _phone: { width: '42px' },
  '& [data-plug]': { fill: 'bg.raised' },
  '&[data-connected=true] [data-plug]': { fill: 'bright.sky', stroke: 'border.block' },
  '&[data-broken=true] [data-plug]': { fill: 'bright.pink', stroke: 'border.block' },
});

// Two halves of a plug, joined while an account at the provider works.
export function ProviderPlug(props: ProviderPlugProps): ReactNode {
  const provider = props.provider;
  const own = props.accounts.filter((account) => account.provider === provider.id);

  const isBroken = own.some(
    (account) =>
      account.state === 'ended' ||
      account.state === 'key-refused' ||
      account.signIn?.state === 'failed',
  );

  const isConnected =
    provider.connect === 'none' || own.some((account) => account.state === 'connected');

  return (
    <svg
      aria-hidden="true"
      className={plug}
      data-broken={isBroken}
      data-connected={isConnected}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeWidth="2.5"
      viewBox="0 0 56 44"
    >
      <path
        d={isConnected ? 'M2 30Q8 30 14 24M42 24Q48 30 54 30' : 'M2 30Q5 30 9 26M47 26Q51 30 54 30'}
      />
      <path
        d="M19 13H20V35H19A11 11 0 0 1 19 13Z"
        data-plug=""
        transform={isConnected ? 'translate(6 0)' : undefined}
      />
      <g transform={isConnected ? 'translate(-6 0)' : undefined}>
        {isConnected ? null : <path d="M26 20H34M26 28H34" />}
        <path d="M34 13H37A11 11 0 0 1 37 35H34Z" data-plug="" />
      </g>
      {isBroken ? <path d="M27 2V7M16 5L19 9M38 5L35 9" /> : null}
    </svg>
  );
}
