import { css } from '@heynixie/design-system/css';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { buildPermission } from './build-permission.ts';
import { namePurpose } from './name-purpose.ts';
import type { ShownConnection, ShownPurpose } from './types.ts';
import { useAccountRefresh } from './use-account-refresh.ts';

interface PermissionControlProps {
  readonly use: ShownPurpose;
  readonly account: ShownConnection;
}

export function PermissionControl(props: PermissionControlProps): ReactNode {
  const use = props.use;
  const account = props.account;
  const modules = useWebModules();
  const enabled = account.permissions.includes(use.id);

  const action = enabled
    ? {
        operation: 'models.revoke' as const,
        input: { connectionID: account.connectionID, purpose: use.id },
      }
    : buildPermission(modules, use, account.connectionID);

  const refresh = useAccountRefresh();
  const press = usePress(action?.operation ?? 'models.allow', account);

  const change = useMutation({
    mutationFn: async () => {
      if (action !== null) {
        await runOperation(press, action.input);
      }
    },
    onSettled: refresh,
  });

  const label = namePurpose(use.id);

  return (
    <div
      className={css({
        borderTopWidth: '1px',
        borderColor: 'border.hairline',
        paddingBlock: '3',
        display: 'grid',
        gap: '1',
      })}
    >
      <div className={pageStyles.rowHeader}>
        <strong>
          {label} · {enabled ? 'Allowed' : 'Off'}
        </strong>
        <button
          className={pageStyles.button}
          type="button"
          disabled={
            change.isPending || action === null || (!enabled && account.state !== 'connected')
          }
          onClick={() => {
            change.mutate();
          }}
        >
          {enabled ? 'Stop' : 'Allow'} {label.toLowerCase()}
        </button>
      </div>
      <p className={pageStyles.muted}>
        {use.disclosure} {use.origin}
      </p>
      <PressWait press={press} />
      {change.isError ? (
        <p role="alert">{describePressError('Permission did not change.', change.error)}</p>
      ) : null}
    </div>
  );
}
