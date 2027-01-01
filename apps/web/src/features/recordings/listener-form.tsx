import type { InputOf } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ListHeading } from '../../system/design/list-heading/list-heading.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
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
  const [model, setModel] = useState(recordings.model);
  const [second, setSecond] = useState(formatPrice(recordings.dollarsPerSecond));
  const [question, setQuestion] = useState(formatPrice(recordings.dollarsPerQuestion));
  const [isRefused, setRefused] = useState(false);

  const change = useMutation({
    mutationFn: (input: InputOf<'recordings.change'>) => runOperation(press, input),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('recordings.read') }),
  });

  return (
    <form
      aria-label="Model and prices"
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();

        const dollarsPerSecond = parsePrice(second);
        const dollarsPerQuestion = parsePrice(question);

        setRefused(dollarsPerSecond === null || dollarsPerQuestion === null);

        if (dollarsPerSecond !== null && dollarsPerQuestion !== null) {
          change.mutate({ model: model.trim(), dollarsPerSecond, dollarsPerQuestion });
        }
      }}
    >
      <ListHeading title="Model and prices" />
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,15rem),1fr))',
          gap: '4',
          alignItems: 'end',
        })}
      >
        <label className={pageStyles.field}>
          Model{' '}
          <input
            autoComplete="off"
            onChange={(event) => {
              setModel(event.target.value);
            }}
            value={model}
          />
        </label>
        <label className={pageStyles.field}>
          Dollars for a second of a recording{' '}
          <input
            autoComplete="off"
            inputMode="decimal"
            onChange={(event) => {
              setSecond(event.target.value);
              setRefused(false);
            }}
            value={second}
          />
        </label>
        <label className={pageStyles.field}>
          Dollars for a question{' '}
          <input
            autoComplete="off"
            inputMode="decimal"
            onChange={(event) => {
              setQuestion(event.target.value);
              setRefused(false);
            }}
            value={question}
          />
        </label>
      </div>
      <p className={pageStyles.muted}>
        nixie works out what each question costs from these prices, and the Spending page shows it.
        When you change the model, give the prices of that model.
      </p>
      <Pressable
        kind="sky"
        size="medium"
        type="submit"
        disabled={change.isPending || model.trim() === ''}
        label={change.isPending ? 'Saving…' : 'Save'}
      />
      {isRefused ? <p role="alert">Write each price in dollars, above 0, such as 0.009.</p> : null}
      <PressWait press={press} />
      {change.isError ? (
        <p role="alert">{describePressError('Nothing was changed.', change.error)}</p>
      ) : null}
    </form>
  );
}
