import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';

const row = css({
  borderBottomWidth: '1px',
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '3',
  paddingBlock: '3',
});

const details = css({ flex: '1', minWidth: '0', overflowWrap: 'anywhere' });
const meta = css({ fontSize: 'sm', color: 'textMuted' });
const confirmation = css({ display: 'flex', flexWrap: 'wrap', gap: '2', width: 'full' });

export function DeviceList(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState<string | null>(null);
  const list = useQuery(nixie.queryUtils.devices.list.queryOptions());

  const remove = useMutation(
    nixie.queryUtils.sessions.revoke.mutationOptions({
      onSuccess: async () => {
        setConfirming(null);

        await queryClient.invalidateQueries({ queryKey: nixie.queryUtils.devices.list.key() });
      },
    }),
  );

  if (list.isError) {
    return <p role="alert">The devices did not load. Reload to try again.</p>;
  }

  if (list.isPending) {
    return <p>Loading devices…</p>;
  }

  const devices = list.data.devices.map((device) => ({
    device,
    name: device.name.trim().replaceAll(/\s+/gu, ' ') || device.deviceID,
  }));

  if (devices.length === 0) {
    return <p>No devices yet.</p>;
  }

  return (
    <ul aria-label="Devices">
      {devices.map((entry) => {
        const device = entry.device;
        const duplicate = devices.some((other) => other !== entry && other.name === entry.name);
        const label = duplicate ? `${entry.name} (${device.deviceID})` : entry.name;
        const kind = device.deviceKind === 'screen' ? 'Screen' : 'Browser';
        const isConfirming = confirming === device.deviceID;

        return (
          <li key={device.deviceID} className={row}>
            <div className={details}>
              <p className={css({ fontWeight: 'semibold' })}>{label}</p>
              <p className={meta}>{device.current ? 'This browser' : kind}</p>
            </div>
            {!device.current && isConfirming ? (
              <div className={confirmation} role="group" aria-label={`Remove ${label}`}>
                <p>Removing {label} signs it out and deletes its saved layouts.</p>
                <button
                  type="button"
                  disabled={remove.isPending}
                  onClick={() => {
                    setConfirming(null);
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={remove.isPending}
                  onClick={() => {
                    remove.mutate({
                      clientActionID: crypto.randomUUID(),
                      sessionID: device.sessionID,
                    });
                  }}
                >
                  Confirm removal
                </button>
                {remove.isError ? <p role="alert">Could not remove {label}. Try again.</p> : null}
              </div>
            ) : null}
            {device.current || isConfirming ? null : (
              <button
                type="button"
                aria-label={`Remove ${label}`}
                disabled={remove.isPending}
                onClick={() => {
                  remove.reset();

                  setConfirming(device.deviceID);
                }}
              >
                Remove
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
