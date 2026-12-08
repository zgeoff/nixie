import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';

const label = css({ alignItems: 'center', display: 'flex', gap: '2', marginTop: '4' });
const hint = css({ color: 'textMuted', fontSize: 'sm' });

// The switch that keeps nixie from calling the user. It shows the setting the server holds, so it
// reads the same on every device.
export function DoNotDisturbToggle(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const isHydrated = useIsHydrated();
  const setting = useQuery(nixie.queryUtils.calls.getDoNotDisturb.queryOptions());

  const change = useMutation({
    mutationFn: (on: boolean) =>
      nixie.client.calls.setDoNotDisturb({ on, clientActionID: crypto.randomUUID() }),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: nixie.queryUtils.calls.getDoNotDisturb.key() }),
  });

  if (setting.data === undefined) {
    return null;
  }

  return (
    <>
      <label className={label}>
        <input
          checked={change.isPending ? change.variables : setting.data.on}
          disabled={!isHydrated || change.isPending}
          name="do-not-disturb"
          onChange={(event) => {
            change.mutate(event.currentTarget.checked);
          }}
          type="checkbox"
        />
        Do not disturb
      </label>
      <p className={hint}>While this is on, nixie does not call you.</p>
      {change.error === null ? null : <p role="alert">The setting did not change. Try again.</p>}
    </>
  );
}
