import {
  Inline,
  Loading,
  Note,
  Notice,
  Pressable,
  Section,
  Stack,
  TextField,
} from '@heynixie/design-system';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { PressLink } from '../../system/links/press-link.ts';
import { useBrowserLock } from '../../system/lock/use-browser-lock.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

interface AutoLockProps {
  readonly isOnPasskeysPage?: boolean;
}

// Keep the control available after the last passkey goes, so a delay can still be cleared.
export function AutoLock(props: AutoLockProps): ReactNode {
  const nixie = useNixieClient();
  const lock = useQuery(buildOperationQuery(nixie, 'devices.read-lock', {}));
  const passkeys = useQuery(buildOperationQuery(nixie, 'devices.list-passkeys', {}));
  const hasPasskey = passkeys.data?.some((passkey) => passkey.endedAtMs === null) === true;
  const isSet = lock.data !== undefined && lock.data.afterMinutes !== null;
  const isStranding = isSet && passkeys.data !== undefined && !hasPasskey;

  if (!hasPasskey && !isSet && !lock.isError) {
    if (passkeys.isPending || lock.isPending) {
      return <Loading>Checking auto-lock…</Loading>;
    }

    if (passkeys.data === undefined) {
      return <ReadProblem read={passkeys}>Couldn’t check passkeys.</ReadProblem>;
    }

    return (
      <Section
        actions={
          props.isOnPasskeysPage === true ? null : (
            <PressLink kind="plain" label="Passkeys" size="small" to="/passkeys" />
          )
        }
        title="Auto-lock"
      >
        <ReadProblem read={passkeys}>Couldn’t check passkeys.</ReadProblem>
        <p>Add a passkey to turn on auto-lock.</p>
      </Section>
    );
  }

  return (
    <Section title="Auto-lock this browser">
      {lock.isPending ? <Loading>Loading the setting…</Loading> : null}
      <ReadProblem read={lock}>The setting did not load.</ReadProblem>
      <ReadProblem read={passkeys}>Couldn’t check passkeys.</ReadProblem>
      {lock.isSuccess ? (
        <p role="status">
          {lock.data.afterMinutes === null
            ? 'It never locks by itself.'
            : `It locks once nobody has touched it for ${formatMinutes(lock.data.afterMinutes)}.`}
        </p>
      ) : null}
      {isStranding ? (
        <div role="alert">
          <Notice tone="pink">
            Add a passkey before this browser locks. Otherwise you’ll need to sign out and enrol it
            again.
          </Notice>
        </div>
      ) : null}
      {lock.data === undefined ? null : (
        <AutoLockForm afterMinutes={lock.data.afterMinutes} key={lock.data.lockNumber} />
      )}
      <Note>Auto-lock covers all nixie tabs in this browser. Calls keep playing.</Note>
    </Section>
  );
}

function formatMinutes(minutes: number): string {
  return minutes === 1 ? '1 minute' : `${String(minutes)} minutes`;
}

interface AutoLockFormProps {
  readonly afterMinutes: number | null;
}

function AutoLockForm(props: AutoLockFormProps): ReactNode {
  const lock = useBrowserLock();
  const queryClient = useQueryClient();
  const press = usePress('devices.set-auto-lock', props.afterMinutes);
  const [minutes, setMinutes] = useState(String(props.afterMinutes ?? 5));
  const duration = Number(minutes);

  const canSave =
    Number.isInteger(duration) &&
    duration >= 1 &&
    duration <= 1440 &&
    duration !== props.afterMinutes;

  const save = useMutation({
    mutationFn: (afterMinutes: number | null) => runOperation(press, { afterMinutes }),
    onSuccess: async () => {
      lock.check();

      await queryClient.invalidateQueries({ queryKey: buildOperationKey('devices.read-lock') });
    },
  });

  return (
    <form
      aria-label="Auto-lock this browser"
      onSubmit={(event) => {
        event.preventDefault();

        if (canSave && !save.isPending) {
          save.mutate(duration);
        }
      }}
    >
      <Stack>
        <TextField
          disabled={save.isPending}
          hint="Choose a whole number from 1 to 1,440."
          label="Minutes of inactivity"
          max={1440}
          min={1}
          onChange={(event) => {
            setMinutes(event.target.value);
          }}
          required
          step={1}
          type="number"
          value={minutes}
        />
        <Inline>
          <Pressable
            disabled={!canSave || save.isPending}
            kind="sky"
            label="Save"
            size="medium"
            type="submit"
          />
          {props.afterMinutes === null ? null : (
            <Pressable
              disabled={save.isPending}
              kind="plain"
              label="Never lock by itself"
              onClick={() => {
                save.mutate(null);
              }}
              size="medium"
            />
          )}
        </Inline>
        <PressWait press={press} />
        <PressError error={save.error}>Saving did not finish.</PressError>
      </Stack>
    </form>
  );
}
