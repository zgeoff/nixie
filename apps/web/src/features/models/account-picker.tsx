import type { ReactNode } from 'react';
import type { AccountPickerProps } from '../../system/modules/types.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { namePurpose } from './name-purpose.ts';
import { useAccountReads } from './use-account-reads.ts';

export function AccountPicker(props: AccountPickerProps): ReactNode {
  const read = useAccountReads();
  const models = read.data;

  const offered =
    models?.providers.filter(
      (provider) =>
        (props.provider === undefined || props.provider === provider.id) &&
        provider.purposes.some((use) => use.id === props.purpose),
    ) ?? [];

  const fixed = offered.length === 1 && offered[0]?.connect === 'none';

  const accounts =
    models?.connections.filter((account) =>
      offered.some((provider) => provider.id === account.provider),
    ) ?? [];

  if (fixed) {
    return null;
  }

  const current = accounts.find((account) => account.connectionID === props.connectionID);
  const missing = models !== undefined && props.connectionID !== null && current === undefined;
  const purpose = namePurpose(props.purpose).toLowerCase();

  return (
    <>
      <label className={pageStyles.field}>
        Account
        <select
          className={pageStyles.select}
          value={props.connectionID ?? ''}
          onChange={(event) => {
            const chosen = accounts.find((account) => account.connectionID === event.target.value);
            const provider = offered.find((offer) => offer.id === chosen?.provider);
            const use = provider?.purposes.find((option) => option.id === props.purpose);

            const suggested =
              current?.provider === chosen?.provider ? null : (use?.models[0] ?? null);

            props.onPick(chosen?.connectionID ?? null, chosen?.provider ?? null, suggested);
          }}
        >
          <option value="" disabled={props.purpose === 'live-speech'}>
            Choose an account
          </option>
          {missing ? (
            <option disabled value={props.connectionID ?? ''}>
              Disconnected account
            </option>
          ) : null}
          {accounts.map((account) => {
            const provider = offered.find((product) => product.id === account.provider);

            const permission = account.permissions.includes(props.purpose)
              ? ''
              : ' · Permission off';

            const state = account.state === 'connected' ? permission : ' · Not connected';

            return (
              <option key={account.connectionID} value={account.connectionID}>
                {account.label} · {provider?.name}
                {state}
              </option>
            );
          })}
        </select>
      </label>
      {missing ? (
        <p role="alert">Choose another account for {purpose}. The previous one is unavailable.</p>
      ) : null}
      {current?.state === 'connected' && !current.permissions.includes(props.purpose) ? (
        <p className={pageStyles.muted}>
          Allow {purpose} for {current.label} in Accounts before using this choice.
        </p>
      ) : null}
      {current !== undefined && current.state !== 'connected' ? (
        <p className={pageStyles.muted}>
          Reconnect {current.label} before using it for {purpose}.
        </p>
      ) : null}
    </>
  );
}
