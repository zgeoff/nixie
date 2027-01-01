import type { InputOf } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatPrice } from './format-price.ts';
import { parsePrice } from './parse-price.ts';
import type { RecordingsRead } from './types.ts';

export interface ListenerFormProps {
  readonly recordings: RecordingsRead;
}

// The model that listens, and the prices that the cost of each question comes from.
export function ListenerForm(props: ListenerFormProps): ReactNode {
  const recordings = props.recordings;
  const press = usePress('recordings.change', recordings);
  const queryClient = useQueryClient();
  const nixie = useNixieClient();

  const [draft, setDraft] = useState<{
    model?: string;
    dollarsPerSecond?: string;
    dollarsPerQuestion?: string;
  }>({});

  const model = draft.model ?? recordings.model;
  const second = draft.dollarsPerSecond ?? formatPrice(recordings.dollarsPerSecond);
  const question = draft.dollarsPerQuestion ?? formatPrice(recordings.dollarsPerQuestion);
  const dollarsPerSecond = parsePrice(second);
  const dollarsPerQuestion = parsePrice(question);

  const changes =
    dollarsPerSecond === null || dollarsPerQuestion === null
      ? null
      : {
          ...(model.trim() === recordings.model ? {} : { model: model.trim() }),
          ...(dollarsPerSecond === recordings.dollarsPerSecond ? {} : { dollarsPerSecond }),
          ...(dollarsPerQuestion === recordings.dollarsPerQuestion ? {} : { dollarsPerQuestion }),
        };

  const [isRefused, setRefused] = useState(false);

  const change = useMutation({
    mutationFn: (input: InputOf<'recordings.change'>) => runOperation(press, input),
    onSuccess: (_, saved) => {
      queryClient.setQueryData(
        buildOperationQuery(nixie, 'recordings.read', {}).queryKey,
        (current) => (current === undefined ? undefined : { ...current, ...saved }),
      );
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('recordings.read') }),
  });

  const edit = (field: keyof typeof draft, value: string, normalize = false): void => {
    const saved = recordings[field];
    const baseline = typeof saved === 'string' ? saved : formatPrice(saved);
    const submitted = change.isPending && change.variables[field] !== undefined;
    const equivalent = field === 'model' ? value.trim() === saved : parsePrice(value) === saved;

    setDraft((previous) => {
      const next = { ...previous };

      if (!submitted && (value === baseline || (normalize && equivalent))) {
        delete next[field];
      } else {
        next[field] = value;
      }

      return next;
    });
  };

  const hasChanges = changes === null || Object.keys(changes).length > 0;
  const canSave = !change.isPending && model.trim() !== '' && hasChanges;

  return (
    <form
      aria-label="Model and prices"
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();

        if (!canSave) {
          return;
        }

        if (changes === null) {
          setRefused(true);

          return;
        }

        change.mutate(changes, {
          onSuccess: () => {
            setDraft((current) => {
              const next = { ...current };

              for (const field of ['model', 'dollarsPerSecond', 'dollarsPerQuestion'] as const) {
                if (next[field] === draft[field]) {
                  delete next[field];
                }
              }

              return next;
            });
          },
        });
      }}
    >
      <div
        className={css({
          borderTopWidth: '1px',
          borderColor: 'border.hairline',
          paddingTop: '4',
          display: 'grid',
          gap: '2',
        })}
      >
        <h2 className={pageStyles.subheading}>Model and prices</h2>
        <p className={pageStyles.muted}>
          When you change the model, enter its prices. In Spending you’ll see the cost of each
          question plus the seconds of audio the assistant sends.
        </p>
      </div>
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,12rem),1fr))',
          gap: '4',
          alignItems: 'end',
        })}
      >
        <TextField
          label="Model"
          placeholder="Model ID"
          autoCapitalize="none"
          spellCheck={false}
          autoComplete="off"
          onBlur={(event) => {
            edit('model', event.target.value, true);
          }}
          onChange={(event) => {
            edit('model', event.target.value);
          }}
          value={model}
        />
        <TextField
          label="Dollars per second"
          aria-invalid={isRefused && dollarsPerSecond === null}
          aria-describedby={
            isRefused && dollarsPerSecond === null ? 'recording-price-error' : undefined
          }
          placeholder="0.009"
          autoComplete="off"
          inputMode="decimal"
          onBlur={(event) => {
            edit('dollarsPerSecond', event.target.value, true);
          }}
          onChange={(event) => {
            edit('dollarsPerSecond', event.target.value);
            setRefused(false);
          }}
          value={second}
        />
        <TextField
          label="Dollars per question"
          aria-invalid={isRefused && dollarsPerQuestion === null}
          aria-describedby={
            isRefused && dollarsPerQuestion === null ? 'recording-price-error' : undefined
          }
          placeholder="0.01"
          autoComplete="off"
          inputMode="decimal"
          onBlur={(event) => {
            edit('dollarsPerQuestion', event.target.value, true);
          }}
          onChange={(event) => {
            edit('dollarsPerQuestion', event.target.value);
            setRefused(false);
          }}
          value={question}
        />
      </div>
      <div className={pageStyles.actions}>
        <Pressable
          kind="sky"
          size="medium"
          type="submit"
          disabled={!canSave}
          label={change.isPending ? 'Saving…' : 'Save changes'}
        />
        {hasChanges ? (
          <Pressable
            kind="plain"
            size="medium"
            disabled={change.isPending}
            label="Cancel"
            onClick={() => {
              setDraft({});
              setRefused(false);

              change.reset();
            }}
          />
        ) : null}
        {change.isSuccess && !hasChanges ? <p role="status">Model and prices saved.</p> : null}
      </div>
      {isRefused ? (
        <p id="recording-price-error" role="alert">
          Write each price in dollars, above 0, such as 0.009.
        </p>
      ) : null}
      <PressWait press={press} />
      {change.isError ? (
        <p role="alert">{describePressError('Nothing was changed.', change.error)}</p>
      ) : null}
    </form>
  );
}
