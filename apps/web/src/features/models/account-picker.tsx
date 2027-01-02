import { Loading, Select } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { P, match } from 'ts-pattern';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import type { AccountPickerProps } from '../../system/modules/types.ts';
import { namePurpose } from './name-purpose.ts';
import { useAccountReads } from './use-account-reads.ts';

// Picks an account for a use. It turns nothing on, so it says when the use is off for the account.
export function AccountPicker(props: AccountPickerProps): ReactNode {
  const read = useAccountReads();
  const models = read.data;
  const problem = <ReadProblem read={read}>The accounts did not load.</ReadProblem>;

  if (models === undefined) {
    return read.isError ? problem : <Loading>Loading the accounts…</Loading>;
  }

  const offered = models.providers.filter(
    (provider) =>
      (props.provider === undefined || props.provider === provider.id) &&
      provider.purposes.some((use) => use.id === props.purpose),
  );

  const accounts = models.connections.filter((account) =>
    offered.some((provider) => provider.id === account.provider),
  );

  if (offered.length === 1 && offered[0]?.connect === 'none') {
    return null;
  }

  const current = accounts.find((account) => account.connectionID === props.connectionID);
  const isMissing = props.connectionID !== null && current === undefined;
  const purpose = namePurpose(props.purpose);
  const isOff = current !== undefined && !current.permissions.includes(props.purpose);

  const hint = match({ isMissing, state: current?.state, isOff })
    .with({ isMissing: true }, () => null)
    .with({ state: undefined }, () => 'Nothing runs until you choose one.')
    .with({ state: P.not('connected') }, () => `${current?.label ?? 'It'} is not connected.`)
    .with({ isOff: true }, () => `${purpose} is off for ${current?.label ?? 'it'}.`)
    .otherwise(() => null);

  return (
    <>
      {problem}
      <Select
        disabled={props.isDisabled}
        error={isMissing ? 'This account was disconnected. Choose another.' : undefined}
        hint={hint}
        label="Account"
        missingOption={
          isMissing ? { label: 'Disconnected account', value: props.connectionID ?? '' } : undefined
        }
        onChange={(event) => {
          const chosen = accounts.find((account) => account.connectionID === event.target.value);
          const provider = offered.find((offer) => offer.id === chosen?.provider);
          const use = provider?.purposes.find((option) => option.id === props.purpose);

          const suggested =
            current?.provider === chosen?.provider ? null : (use?.models[0] ?? null);

          props.onPick(chosen?.connectionID ?? null, chosen?.provider ?? null, suggested);
        }}
        value={props.connectionID ?? ''}
      >
        <option disabled={props.purpose === 'live-speech'} value="">
          Choose an account
        </option>
        {accounts.map((account) => (
          <option key={account.connectionID} value={account.connectionID}>
            {account.label} · {offered.find((product) => product.id === account.provider)?.name}
          </option>
        ))}
      </Select>
    </>
  );
}
