import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { P, match } from 'ts-pattern';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { pickField } from '../utils/pick-field.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { useNixieZone } from '../utils/use-nixie-zone.ts';
import type { SchemaDraft } from './collect-edits.ts';
import { formatLocalTime } from './format-local-time.ts';
import { parseLocalTime } from './parse-local-time.ts';

export interface TimeFieldEditorProps {
  readonly actionID: string;
  readonly label: string;

  // where the time stands in the action's input
  readonly path: readonly (string | number)[];
  readonly isReadOnly: boolean;

  // what the form said before the card folded, or null while it says the action's own time
  readonly draft: SchemaDraft | null;

  // told null while the form says the time that the action already holds
  readonly onDraft: (draft: SchemaDraft | null) => void;
}

// Edits one time of an action, on the clock of the zone nixie is set to. It starts from the action's
// own input, because the card shows the time only in words.
export function TimeFieldEditor(props: TimeFieldEditorProps): ReactNode {
  const nixie = useNixieClient();
  const zone = useNixieZone();

  const read = useQuery({
    ...buildOperationQuery(nixie, 'kernel.result', { actionID: props.actionID }),
    gcTime: 0,
  });

  const failure = read.isError ? (
    <p role="alert">The time did not load. {describeRequestError(read.error)}</p>
  ) : null;

  if (read.data === undefined || zone === null) {
    return failure ?? <p>Loading…</p>;
  }

  const input = read.data.input;

  const value =
    input.kind === 'present'
      ? props.path.reduce<unknown>((found, step) => pickField(found, String(step)), input.value)
      : undefined;

  return (
    <>
      {failure}
      {typeof value === 'number' ? (
        <TimeForm {...props} atMs={value} zone={zone} />
      ) : (
        <p role="alert">nixie no longer holds this time, so it can't be changed.</p>
      )}
    </>
  );
}

interface TimeFormProps extends TimeFieldEditorProps {
  readonly atMs: number;
  readonly zone: string;
}

const form = css({ display: 'flex', flexDirection: 'column', gap: '1', marginTop: '2' });

const picker = css({
  backgroundColor: 'canvas',
  borderColor: 'borderStrong',
  borderRadius: 'md',
  borderWidth: '1px',
  maxWidth: 'full',
  padding: '2',
});

function TimeForm(props: TimeFormProps): ReactNode {
  const own = formatLocalTime(props.atMs, props.zone);
  const [text, setText] = useState(() => pickStartText(props.draft, own, props.zone));
  const draft = buildDraft(text, own, props.zone);

  return (
    <>
      <label className={form}>
        New time ({props.zone})
        <input
          aria-label={`${props.label}, on the clock of ${props.zone}`}
          className={picker}
          onChange={(event) => {
            const next = buildDraft(event.target.value, own, props.zone);

            setText(event.target.value);

            props.onDraft(next);
          }}
          readOnly={props.isReadOnly}
          type="datetime-local"
          value={text}
        />
      </label>
      {draft?.kind === 'invalid' ? <p role="alert">{draft.message}</p> : null}
    </>
  );
}

function pickStartText(draft: SchemaDraft | null, own: string, zone: string): string {
  return match(draft)
    .with(null, () => own)
    .with({ kind: 'built', value: P.number }, (built) => formatLocalTime(built.value, zone))
    .with({ kind: P.union('built', 'invalid') }, () => '')
    .exhaustive();
}

function buildDraft(text: string, own: string, zone: string): SchemaDraft | null {
  if (text === own) {
    return null;
  }

  const atMs = parseLocalTime(text, zone);

  if (atMs === null) {
    return { kind: 'invalid', message: 'Pick a date and a time.' };
  }

  // A time in the hour the clocks jump over reads back as another one.
  if (formatLocalTime(atMs, zone) !== text) {
    return { kind: 'invalid', message: `The clocks in ${zone} skip that time. Pick another.` };
  }

  const words = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: zone,
  }).format(new Date(atMs));

  return { kind: 'built', value: atMs, words: `${words} (${zone})` };
}
