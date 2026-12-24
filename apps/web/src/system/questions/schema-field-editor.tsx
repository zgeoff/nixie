import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { describeCallError } from '../errors/describe-call-error.ts';
import { buildRuleBody } from '../rule-form/build-rule-body.ts';
import { buildRuleDraft } from '../rule-form/build-rule-draft.ts';
import { isSameValue } from '../rule-form/is-same-value.ts';
import { RuleForm } from '../rule-form/rule-form.tsx';
import type { RuleBody } from '../rule-form/types.ts';
import { pickField } from '../utils/pick-field.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { useNixieZone } from '../utils/use-nixie-zone.ts';
import type { SchemaDraft } from './collect-edits.ts';

export interface SchemaFieldEditorProps {
  readonly actionID: string;
  readonly label: string;

  // where the value stands in the action's input
  readonly path: readonly (string | number)[];

  // whether the value is a rule, which has a form of its own
  readonly isRule: boolean;
  readonly isReadOnly: boolean;

  // told null while the form says what the action already holds
  readonly onDraft: (draft: SchemaDraft | null) => void;
}

// Edits one structured value of an action, from the action's own input, because the card shows it only
// in words.
export function SchemaFieldEditor(props: SchemaFieldEditorProps): ReactNode {
  const nixie = useNixieClient();
  const zone = useNixieZone();

  const read = useQuery({
    ...buildOperationQuery(nixie, 'kernel.result', { actionID: props.actionID }),
    gcTime: 0,
  });

  if (read.isError) {
    return <p role="alert">This did not load. {describeCallError(read.error)}</p>;
  }

  if (read.data === undefined || zone === null) {
    return <p>Loading…</p>;
  }

  const input = read.data.input;
  const value = input.kind === 'present' ? pickPath(input.value, props.path) : undefined;

  if (value === undefined) {
    return <p role="alert">nixie no longer holds this, so it can't be changed.</p>;
  }

  return props.isRule && isRuleBody(value) ? (
    <RuleValueForm body={value} zone={zone} {...props} />
  ) : (
    <JSONValueForm value={value} {...props} />
  );
}

function pickPath(value: unknown, path: readonly (string | number)[]): unknown {
  let found = value;

  for (const step of path) {
    found = pickField(found, String(step));
  }

  return found;
}

const RULINGS: ReadonlySet<unknown> = new Set(['allow', 'ask', 'deny']);

function isRuleBody(value: unknown): value is RuleBody {
  return typeof pickField(value, 'name') === 'string' && RULINGS.has(pickField(value, 'ruling'));
}

interface RuleValueFormProps extends SchemaFieldEditorProps {
  readonly body: RuleBody;
  readonly zone: string;
}

function RuleValueForm(props: RuleValueFormProps): ReactNode {
  // the zone that the form opened in, because the end is written on its clock
  const [zone] = useState(props.zone);
  const [draft, setDraft] = useState(() => buildRuleDraft(props.body, zone));
  const built = buildRuleBody(draft, zone);

  return (
    <>
      <RuleForm
        draft={draft}
        isDisabled={props.isReadOnly}
        label={props.label}
        onDraft={(next) => {
          const changed = buildRuleBody(next, zone);

          setDraft(next);

          if (changed.kind === 'invalid') {
            props.onDraft(changed);
          } else {
            const isSame = isSameValue(changed.body, props.body);
            const draftNow = isSame ? null : { kind: 'built' as const, value: changed.body };

            props.onDraft(draftNow);
          }
        }}
        zone={zone}
      />
      {built.kind === 'invalid' ? <p role="alert">{built.message}</p> : null}
    </>
  );
}

interface JSONValueFormProps extends SchemaFieldEditorProps {
  readonly value: unknown;
}

const box = css({
  backgroundColor: 'canvas',
  borderColor: 'borderStrong',
  borderRadius: 'md',
  borderWidth: '1px',
  fontFamily: 'mono',
  fontSize: 'xs',
  padding: '2',
  width: 'full',
});

function JSONValueForm(props: JSONValueFormProps): ReactNode {
  const [text, setText] = useState(() => JSON.stringify(props.value, null, 2));
  const draft = parseJSON(text);

  return (
    <>
      <textarea
        aria-label={`${props.label}, as JSON`}
        className={box}
        onChange={(event) => {
          const next = parseJSON(event.target.value);
          const isSame = next.kind === 'built' && isSameValue(next.value, props.value);
          const draftNow = isSame ? null : next;

          setText(event.target.value);

          props.onDraft(draftNow);
        }}
        readOnly={props.isReadOnly}
        rows={8}
        spellCheck={false}
        value={text}
      />
      {draft.kind === 'invalid' ? <p role="alert">{draft.message}</p> : null}
    </>
  );
}

function parseJSON(text: string): SchemaDraft {
  try {
    const value: unknown = JSON.parse(text);

    return { kind: 'built', value };
  } catch {
    return { kind: 'invalid', message: 'This is not valid JSON.' };
  }
}
