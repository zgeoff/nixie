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
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { AccountPicker } from '../../system/modules/account-picker.tsx';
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
  const [connectionID, setConnectionID] = useState(recordings.connectionID);
  const [provider, setProvider] = useState(recordings.provider);
  const [model, setModel] = useState(recordings.model);
  const [second, setSecond] = useState(formatPrice(recordings.dollarsPerSecond));
  const [question, setQuestion] = useState(formatPrice(recordings.dollarsPerQuestion));
  const [isRefused, setRefused] = useState(false);

  const resetPrices = () => {
    setSecond('');
    setQuestion('');
    setRefused(false);
  };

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

        const dollarsPerSecond = second.trim() === '' ? undefined : parsePrice(second);
        const dollarsPerQuestion = question.trim() === '' ? undefined : parsePrice(question);

        if (dollarsPerSecond === null || dollarsPerQuestion === null) {
          setRefused(true);

          return;
        }

        setRefused(false);

        change.mutate({
          ...(connectionID === recordings.connectionID ? {} : { connectionID }),
          model: model.trim(),
          dollarsPerSecond: dollarsPerSecond ?? null,
          dollarsPerQuestion: dollarsPerQuestion ?? null,
        });
      }}
    >
      <ListHeading title="Model and prices" />
      <AccountPicker
        purpose="recordings"
        connectionID={connectionID}
        onPick={(id, product, suggested) => {
          setConnectionID(id);

          if (product !== null) {
            setProvider(product);
          }

          if (product !== provider && suggested !== null) {
            setModel(suggested);
          }

          resetPrices();
        }}
      />
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,15rem),1fr))',
          gap: '4',
          alignItems: 'end',
        })}
      >
        <TextField
          label="Model"
          placeholder="Model ID"
          autoComplete="off"
          onChange={(event) => {
            setModel(event.target.value);
            resetPrices();
          }}
          value={model}
        />
        <TextField
          label="Dollars for a second of a recording"
          placeholder="0.009"
          autoComplete="off"
          inputMode="decimal"
          onChange={(event) => {
            setSecond(event.target.value);
            setRefused(false);
          }}
          value={second}
        />
        <TextField
          label="Dollars for a question"
          placeholder="0.01"
          autoComplete="off"
          inputMode="decimal"
          onChange={(event) => {
            setQuestion(event.target.value);
            setRefused(false);
          }}
          value={question}
        />
      </div>
      <p className={pageStyles.muted}>
        nixie works out what each question costs from these prices, and the Spending page shows it.
        Changing the model or account clears your prices. Leave a field blank to use the suggested
        price.
      </p>
      <Pressable
        kind="sky"
        size="medium"
        type="submit"
        disabled={change.isPending || model.trim() === ''}
        label={change.isPending ? 'Saving…' : 'Save'}
      />
      {isRefused ? <p role="alert">Enter a price in dollars, such as 0 or 0.009.</p> : null}
      <PressWait press={press} />
      {change.isError ? (
        <p role="alert">{describePressError('Nothing was changed.', change.error)}</p>
      ) : null}
    </form>
  );
}
