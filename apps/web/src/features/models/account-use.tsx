import { SettingRow, Stack, Switch } from '@heynixie/design-system';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { AccountLink } from './account-link.tsx';
import { buildPermission } from './build-permission.ts';
import { PressFeedback } from './press-feedback.tsx';
import type { ShownConnection, ShownPurpose } from './types.ts';
import { useAccountRefresh } from './use-account-refresh.ts';
import { useStopEnds } from './use-stop-ends.ts';

interface AccountUseProps {
  readonly account: ShownConnection;
  readonly use: ShownPurpose;
  readonly label: string;

  // on a page other than the account's own, which then needs a link to it
  readonly isElsewhere?: boolean;
}

// Lets an account do one thing, or stops it. What the use sends is the switch's description, so
// nobody turns it on without it. The switch moves once nixie answers.
export function AccountUse(props: AccountUseProps): ReactNode {
  const account = props.account;
  const use = props.use;
  const modules = useWebModules();
  const isOn = account.permissions.includes(use.id);

  const action = isOn
    ? {
        operation: 'models.revoke' as const,
        input: { connectionID: account.connectionID, purpose: use.id },
      }
    : buildPermission(modules, use, account.connectionID);

  const allowed = isOn ? [use.id] : [];
  const ends = useStopEnds(account.connectionID, allowed);
  const refresh = useAccountRefresh();
  const press = usePress(action?.operation ?? 'models.allow', account);

  const change = useMutation({
    mutationFn: async (turnsOn: boolean) => {
      if (action !== null && turnsOn !== isOn) {
        await runOperation(press, action.input);
      }
    },
    onSettled: refresh,
  });

  // An answer given on another page can move the switch after this press ended.
  const isOpen = change.isError && change.variables !== isOn;
  const canTurnOn = action !== null && account.state === 'connected';
  const isOut = account.state !== 'connected' && !isOn;

  return (
    <SettingRow
      control={(ids) => (
        <Switch
          aria-describedby={ids.describedBy}
          aria-labelledby={ids.labelledBy}
          disabled={change.isPending || !(isOn || canTurnOn)}
          isOn={isOn}
          onChange={(turnsOn) => {
            change.mutate(turnsOn);
          }}
        />
      )}
      hint={`${use.disclosure} ${use.origin}`}
      label={props.label}
      status={ends === null ? null : `Turning it off ends ${ends}.`}
    >
      {change.isPending || isOpen || (isOut && props.isElsewhere === true) ? (
        <Stack gap="tight">
          <PressFeedback
            error={isOpen ? change.error : null}
            press={press}
            waiting={change.variables === true ? 'Turning it on' : 'Turning it off'}
          >
            The switch did not move.
          </PressFeedback>
          {isOut && props.isElsewhere === true ? (
            <p>
              <AccountLink account={account} /> is not connected.
            </p>
          ) : null}
        </Stack>
      ) : null}
    </SettingRow>
  );
}
