import type { ContractInputs } from '@heynixie/contract';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ignoreRejection } from '@zgeoff/std';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';

const control = css({ color: 'textMuted', fontSize: 'sm' });

export function CompanySwitch(): ReactNode {
  const nixie = useNixieClient();
  const [unconfirmed, setUnconfirmed] = useState(readPendingVersion);

  const choice = useQuery({
    ...nixie.queryUtils.surroundings.read.queryOptions(),
    gcTime: 0,
  });

  const change = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (input: ContractInputs['surroundings']['set']) => {
      setUnconfirmed(null);
      writePendingVersion(input.version);

      const confirmed = await nixie.client.surroundings.set(input);

      if (readPendingVersion() === input.version) {
        writePendingVersion(null);
      }

      return confirmed;
    },
    onSettled: async () => {
      await choice.refetch();
    },
  });

  if (choice.isError) {
    return (
      <button
        type="button"
        className={control}
        onClick={() => {
          ignoreRejection(choice.refetch(), 'the query keeps its own error');
        }}
      >
        Reload “I have company”
      </button>
    );
  }

  if (choice.data === undefined) {
    return null;
  }

  const current = choice.data;
  const hint = `Let ${current.agentName} know when other people are around.`;

  return (
    <div className={control}>
      <label title={hint}>
        <input
          role="switch"
          type="checkbox"
          aria-description={hint}
          checked={current.hasCompany}
          disabled={change.isPending}
          onChange={(event) => {
            change.mutate({ hasCompany: event.target.checked, version: current.version });
          }}
        />{' '}
        I have company
      </label>
      {(change.isError || (change.isIdle && unconfirmed === current.version)) && (
        <p role="alert">
          Couldn’t confirm the change. Check the switch and tap again if needed.{' '}
          <button
            type="button"
            onClick={() => {
              writePendingVersion(null);
              setUnconfirmed(null);

              change.reset();
            }}
          >
            Dismiss
          </button>
        </p>
      )}
      {change.isSuccess && change.data.hasCompany !== change.variables.hasCompany && (
        <p role="alert">Another client changed this setting. Tap again to change it.</p>
      )}
    </div>
  );
}

const pendingKey = 'nixie.companyChange';

function readPendingVersion(): number | null {
  try {
    const saved = globalThis.sessionStorage.getItem(pendingKey);

    return saved === null ? null : Number(saved);
  } catch {
    return null;
  }
}

// A tab that reloads during a write remembers only which version it was looking at. It cannot
// repeat an edit or guess which choice the user made.
function writePendingVersion(version: number | null): void {
  try {
    if (version === null) {
      globalThis.sessionStorage.removeItem(pendingKey);
    } else {
      globalThis.sessionStorage.setItem(pendingKey, String(version));
    }
  } catch {
    // A browser can refuse storage. The active page still reports an unconfirmed edit.
  }
}
