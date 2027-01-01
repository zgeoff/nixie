import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { CallsRead } from './types.ts';
import { useCallsChange } from './use-calls-change.ts';

export interface KeySectionProps {
  readonly read: CallsRead;
}

// The key of the speech service: the field for one, and the way to erase it.
export function KeySection(props: KeySectionProps): ReactNode {
  const read = props.read;
  const queryClient = useQueryClient();
  const [isAsking, setAsking] = useState(false);

  const connect = useSecretSave('calls.connect', read, {
    refresh: () => queryClient.invalidateQueries({ queryKey: buildOperationKey('calls.read') }),
  });

  const disconnect = useCallsChange('calls.disconnect', read);

  return (
    <section aria-label="Speech service" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading}>{read.service}</h2>
      <p className={pageStyles.muted}>
        During a call, we send your voice, the agent’s persona and instructions, and tool results to{' '}
        {read.service}, from {read.company}, at {read.origin}. Each time the call connects or
        reconnects, we send recent chat. For an agent with memory, we also send {read.company} the
        memory index: a short line for each of that agent’s memories and each system one (or the
        start of its text, if it has none), grouped by topic, with some left out when a topic is
        long or space runs short. For a short memory, that can be its whole text. When the assistant
        looks up a memory on the call, we send what it finds too.
      </p>
      <form
        aria-label={`Connect ${read.service}`}
        className={pageStyles.form}
        onSubmit={(event) => {
          event.preventDefault();
          connect.mutate({ key: connect.secret });
        }}
      >
        <TextField
          label="Key"
          placeholder="Paste the API key"
          autoComplete="off"
          onChange={(event) => {
            connect.setSecret(event.target.value);
          }}
          type="password"
          value={connect.secret}
        />
        <Pressable
          kind="sky"
          size="medium"
          label={read.isConnected ? 'Replace the key' : 'Save the key'}
          disabled={connect.isPending || connect.secret.trim() === ''}
          type="submit"
        />
      </form>
      <PressWait press={connect.press} />
      {connect.error === null ? null : (
        <p role="alert">{describePressError('The key was not saved.', connect.error)}</p>
      )}
      {read.isConnected && !isAsking ? (
        <button
          className={pageStyles.button}
          onClick={() => {
            setAsking(true);
          }}
          type="button"
        >
          Disconnect
        </button>
      ) : null}
      {read.isConnected && isAsking ? (
        <div
          aria-label={`Disconnect ${read.service}`}
          className={pageStyles.confirmation}
          role="group"
        >
          <span>
            Disconnect {read.service}? This ends a call that is going on. The key still works at{' '}
            {read.service}, so end it there too.
          </span>
          <button
            disabled={disconnect.change.isPending}
            onClick={() => {
              disconnect.change.mutate(
                {},
                {
                  onSuccess: () => {
                    setAsking(false);
                  },
                },
              );
            }}
            type="button"
          >
            Disconnect it
          </button>
          <button
            disabled={disconnect.change.isPending}
            onClick={() => {
              setAsking(false);
            }}
            type="button"
          >
            Keep
          </button>
        </div>
      ) : null}
      <PressWait press={disconnect.press} />
      {disconnect.change.isError ? (
        <p role="alert">{describePressError('It did not disconnect.', disconnect.change.error)}</p>
      ) : null}
    </section>
  );
}
