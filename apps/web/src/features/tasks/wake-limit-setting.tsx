import type { OutputOf } from '@heynixie/contract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import invariant from 'tiny-invariant';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { parseWakeLimit } from './parse-wake-limit.ts';

// How many times in a row the conversation and tasks may wake each other with nothing from you.
export function WakeLimitSetting(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'tasks.read-wake-limit', {}));

  return (
    <section aria-labelledby="task-wakes" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading} id="task-wakes">
        Messages between tasks
      </h2>
      <p className={pageStyles.muted}>
        Tasks and the conversation wake each other with messages. After this many in a row without
        you, the next message waits and wakes nobody.
      </p>
      {read.isError ? (
        <p role="alert">The setting did not load. {describeRequestError(read.error)}</p>
      ) : null}
      {read.data === undefined ? null : <WakeLimitForm read={read.data} />}
    </section>
  );
}

interface WakeLimitFormProps {
  readonly read: OutputOf<'tasks.read-wake-limit'>;
}

function WakeLimitForm(props: WakeLimitFormProps): ReactNode {
  const read = props.read;
  const press = usePress('tasks.set-wake-limit', read);
  const isCatchingUp = useCatchingUp('tasks.read-wake-limit');
  const queryClient = useQueryClient();

  // null until you edit the field, so it shows what nixie holds, also after a change elsewhere
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? String(read.times);
  const times = parseWakeLimit(text);

  const save = useMutation({
    mutationFn: () => {
      invariant(times !== null, 'the button is off without a number nixie takes');

      return runOperation(press, { times });
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('tasks.read-wake-limit') }),
  });

  return (
    <form
      aria-label="Messages between tasks"
      className={pageStyles.form}
      onSubmit={(event) => {
        event.preventDefault();

        save.mutate(undefined, {
          onSuccess: () => {
            setDraft(null);
          },
        });
      }}
    >
      {read.isDamaged ? (
        <p role="alert">
          nixie can't read the number you set, so it uses {read.times} until you set it again.
        </p>
      ) : null}
      <label>
        Times in a row they may wake each other{' '}
        <input
          disabled={save.isPending}
          inputMode="numeric"
          onChange={(event) => {
            setDraft(event.target.value);

            save.reset();
          }}
          value={text}
        />
      </label>
      <button
        className={pageStyles.button}
        disabled={times === null || isCatchingUp || save.isPending}
        type="submit"
      >
        Save
      </button>
      {times === null ? <p role="status">Write a whole number from 1 to 1000.</p> : null}
      <PressWait press={press} />
      {save.isSuccess ? <p role="status">Saved.</p> : null}
      {save.isError ? (
        <p role="alert">{describePressError('The setting did not change.', save.error)}</p>
      ) : null}
    </form>
  );
}
