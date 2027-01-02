import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { KeyForm } from './key-form.tsx';
import { namePurpose } from './name-purpose.ts';
import { OfferedModels } from './offered-models.tsx';
import type { ShownConnection, ShownProvider } from './types.ts';

interface ProviderRowProps {
  readonly provider: ShownProvider;
  readonly accounts: readonly ShownConnection[];
}

export function ProviderRow(props: ProviderRowProps): ReactNode {
  const provider = props.provider;
  const accounts = props.accounts;
  const own = accounts.filter((account) => account.provider === provider.id);

  const isBroken = own.some(
    (account) =>
      account.state === 'ended' ||
      account.state === 'key-refused' ||
      account.signIn?.state === 'failed',
  );

  const isConnected =
    provider.connect === 'none' || own.some((account) => account.state === 'connected');

  const setup = {
    none: 'Set up in this nixie',
    paste: 'Connect with a key or token',
    code: 'Sign in with a code',
  }[provider.connect];

  return (
    <li
      aria-label={provider.name}
      className={css({
        listStyleType: 'none',
        minWidth: '0',
        borderBottomWidth: '1px',
        borderColor: 'border.hairline',
        paddingBottom: '3',
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gap: '2',
      })}
    >
      <div className={pageStyles.rowHeader}>
        <div
          className={css({
            display: 'flex',
            alignItems: 'center',
            gap: '3',
            flex: '1 1 15rem',
            _phone: { gap: '2', flexBasis: '11rem' },
          })}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 56 44"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            className={css({
              width: '56px',
              flexShrink: 0,
              _phone: { width: '42px' },
              '& [data-plug]': { fill: 'bg.raised' },
              '&[data-connected=true] [data-plug]': { fill: 'bright.sky', stroke: 'border.block' },
              '&[data-broken=true] [data-plug]': { fill: 'bright.pink', stroke: 'border.block' },
            })}
            data-connected={isConnected}
            data-broken={isBroken}
          >
            <path
              d={
                isConnected
                  ? 'M2 30Q8 30 14 24M42 24Q48 30 54 30'
                  : 'M2 30Q5 30 9 26M47 26Q51 30 54 30'
              }
            />
            <path
              transform={isConnected ? 'translate(6 0)' : undefined}
              data-plug=""
              d="M19 13H20V35H19A11 11 0 0 1 19 13Z"
            />
            <g transform={isConnected ? 'translate(-6 0)' : undefined}>
              {isConnected ? null : <path d="M26 20H34M26 28H34" />}
              <path data-plug="" d="M34 13H37A11 11 0 0 1 37 35H34Z" />
            </g>
            {isBroken ? <path d="M27 2V7M16 5L19 9M38 5L35 9" /> : null}
          </svg>
          <div className={css({ minWidth: '0' })}>
            <h2 className={css({ textStyle: 'panelTitle' })}>{provider.name}</h2>
            <p className={pageStyles.muted}>{setup}</p>
            <p>{provider.purposes.map((use) => namePurpose(use.id)).join(' · ')}</p>
          </div>
        </div>
        <div
          className={css({
            display: 'flex',
            alignItems: 'center',
            gap: '3',
            flexWrap: 'wrap',
            '&:empty': { display: 'none' },
            '&:has(> form, > [role])': { flexBasis: '100%' },
            '& > form, & > [role=group]': {
              width: 'full',
              padding: '4',
              borderRadius: 'panel',
              backgroundColor: 'bg.card',
              boxShadow: '4px 5px 0 {colors.bg.slip}',
              borderColor: 'border.hairline',
              borderWidth: '1px',
            },
            '& > [role=alert]': { flexBasis: '100%' },
          })}
        >
          {provider.connect === 'none' ? null : <KeyForm provider={provider} accounts={accounts} />}
        </div>
      </div>
      {provider.models.length === 0 ? null : <OfferedModels provider={provider} />}
    </li>
  );
}
