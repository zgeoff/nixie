import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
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
  const isChanging = connect.isPending || disconnect.change.isPending;
  const canSave = !isChanging && connect.secret.trim() !== '';

  const key = (
    <div className={pageStyles.stack}>
      <div className={css({ display: 'grid', gap: '2', maxWidth: '70ch', textStyle: 'reason' })}>
        <p>
          During a call, we send your voice, the agent’s persona and instructions, and tool results
          to {read.service}, from {read.company}, at {read.origin}.
        </p>
        <p>
          Each time the call connects or reconnects, we send recent chat. If the agent uses memory,
          we also send {read.company} the memory index.
        </p>
        <p>
          We group memories by topic and send a short line for each of the agent’s memories and each
          system memory. If a memory has no short line, we send the start of its text. For a short
          memory, that can be the whole text. We leave some lines out when a topic is long or space
          runs short. When the assistant looks up a memory on the call, we send what it finds too.
        </p>
      </div>
      <form
        aria-label={`Connect ${read.service}`}
        className={css({
          display: 'flex',
          alignItems: 'flex-end',
          flexWrap: 'wrap',
          gap: '3',
          '& > [data-field]': { flex: '1 1 15rem' },
        })}
        onSubmit={(event) => {
          event.preventDefault();

          if (canSave) {
            setAsking(false);

            connect.mutate({ key: connect.secret });
          }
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
          disabled={!canSave}
          type="submit"
        />
      </form>
    </div>
  );

  return (
    <section
      aria-label="Speech service"
      className={css({
        display: 'flex',
        flexDirection: 'column',
        gap: '3',
        minWidth: '0',
        '&[data-connected=true]': {
          borderTopWidth: '1px',
          borderColor: 'border.hairline',
          paddingTop: '4',
        },
      })}
      data-connected={read.isConnected}
    >
      <div className={pageStyles.actions}>
        <h2 className={pageStyles.subheading}>{read.service}</h2>
        {read.isConnected ? <span className={pageStyles.muted}>Connected</span> : null}
      </div>
      <PressWait press={disconnect.press} />
      {disconnect.change.isError ? (
        <p role="alert">{describePressError('It did not disconnect.', disconnect.change.error)}</p>
      ) : null}
      {read.isConnected ? (
        <Disclosure
          label="Key and privacy"
          onToggle={(event) => {
            if (!event.currentTarget.open) {
              setAsking(false);
            }
          }}
        >
          <div className={pageStyles.stack}>
            {key}
            <div className={pageStyles.actions}>
              {isAsking ? (
                <div
                  aria-label={`Disconnect ${read.service}`}
                  role="group"
                  className={pageStyles.stack}
                >
                  <p>
                    Disconnect {read.service}? This ends any call in progress. The key still works
                    at {read.service}, so revoke it there too.
                  </p>
                  <ConfirmButtons
                    confirmLabel="Disconnect it"
                    cancelLabel="Keep"
                    disabled={isChanging}
                    pending={disconnect.change.isPending}
                    onCancel={() => {
                      setAsking(false);
                    }}
                    onConfirm={() => {
                      disconnect.change.mutate(
                        {},
                        {
                          onSuccess: () => {
                            setAsking(false);
                          },
                        },
                      );
                    }}
                  />
                </div>
              ) : (
                <Pressable
                  kind="plain"
                  size="small"
                  label="Disconnect"
                  disabled={isChanging}
                  onClick={() => {
                    setAsking(true);
                  }}
                />
              )}
            </div>
          </div>
        </Disclosure>
      ) : (
        <>
          <p className={css({ textStyle: 'lead' })}>Save your API key to make and receive calls.</p>
          {key}
        </>
      )}
      <PressWait press={connect.press} />
      {connect.error === null ? null : (
        <p role="alert">{describePressError('The key was not saved.', connect.error)}</p>
      )}
    </section>
  );
}
