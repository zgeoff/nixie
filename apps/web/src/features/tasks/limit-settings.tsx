import type { OutputOf } from '@heynixie/contract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { parseMeterText } from './parse-meter-text.ts';

// The limits each run gets by itself, and the most that any task may be given.
export function LimitSettings(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'tasks.limits', {}));

  return (
    <section aria-labelledby="task-limits" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading} id="task-limits">
        Limits for every task
      </h2>
      <p className={pageStyles.muted}>
        A run that reaches its limit pauses until you raise it. An empty field is no limit.
      </p>
      {read.isError ? (
        <p role="alert">The limits did not load. {describeRequestError(read.error)}</p>
      ) : null}
      {read.data === undefined ? null : (
        <LimitForm
          key={`${String(read.data.version)}/${String(read.data.isDamaged)}`}
          read={read.data}
        />
      )}
    </section>
  );
}

type Limits = OutputOf<'tasks.limits'>;

interface LimitFormProps {
  readonly read: Limits;
}

const FIELDS = [
  { name: 'defaultTurns', group: 'default', meter: 'turns', label: 'Turns for each run' },
  { name: 'defaultDollars', group: 'default', meter: 'dollars', label: 'Dollars for each run' },
  { name: 'maxTurns', group: 'max', meter: 'turns', label: 'The most turns a task may have' },
  { name: 'maxDollars', group: 'max', meter: 'dollars', label: 'The most dollars a task may have' },
] as const;

type FieldName = (typeof FIELDS)[number]['name'];

function LimitForm(props: LimitFormProps): ReactNode {
  const read = props.read;
  const press = usePress('tasks.set-limits', read);
  const isCatchingUp = useCatchingUp('tasks.limits');
  const queryClient = useQueryClient();

  const [texts, setTexts] = useState<Readonly<Record<FieldName, string>>>({
    defaultTurns: toText(read.limits.default.turns),
    defaultDollars: toText(read.limits.default.dollars),
    maxTurns: toText(read.limits.max.turns),
    maxDollars: toText(read.limits.max.dollars),
  });

  const wrong = FIELDS.filter(
    (field) => parseMeterText(field.meter, texts[field.name]) === 'wrong',
  );

  const save = useMutation({
    mutationFn: () =>
      runOperation(press, {
        default: {
          turns: toLimit('turns', texts.defaultTurns),
          dollars: toLimit('dollars', texts.defaultDollars),
        },
        max: {
          turns: toLimit('turns', texts.maxTurns),
          dollars: toLimit('dollars', texts.maxDollars),
        },
        ...(read.isDamaged ? {} : { base: read.version }),
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: buildOperationKey('tasks.limits') }),
  });

  return (
    <form
      aria-label="Limits for every task"
      className={pageStyles.form}
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      {read.isDamaged ? (
        <p role="alert">nixie can't read the limits you set, so no task starts. Set them again.</p>
      ) : null}
      {FIELDS.map((field) => (
        <label key={field.name}>
          {field.label}{' '}
          <input
            inputMode={field.meter === 'turns' ? 'numeric' : 'decimal'}
            onChange={(event) => {
              setTexts({ ...texts, [field.name]: event.target.value });
            }}
            value={texts[field.name]}
          />
        </label>
      ))}
      <button
        className={pageStyles.button}
        disabled={wrong.length > 0 || isCatchingUp || save.isPending}
        type="submit"
      >
        Save the limits
      </button>
      {wrong.length === 0 ? null : (
        <p role="status">Write a number above 0, or nothing. Turns have no decimals.</p>
      )}
      <PressWait press={press} />
      {save.isSuccess ? <p role="status">Saved.</p> : null}
      {save.isError ? (
        <p role="alert">{describePressError('The limits did not change.', save.error)}</p>
      ) : null}
    </form>
  );
}

function toText(limit: number | null): string {
  return limit === null ? '' : String(limit);
}

function toLimit(meter: 'turns' | 'dollars', text: string): number | null {
  const value = parseMeterText(meter, text);

  return typeof value === 'number' ? value : null;
}
