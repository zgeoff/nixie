import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { isSameValue } from '../utils/is-same-value.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { useNixieZone } from '../utils/use-nixie-zone.ts';
import type { SchemaDraft } from './collect-edits.ts';
import { isOfferedRule } from './is-offered-rule.ts';
import { pickPath } from './pick-path.ts';
import { useRuleCardParts } from './use-rule-card-parts.ts';

export interface SchemaFieldEditorProps {
  readonly actionID: string;
  readonly label: string;

  // where the value stands in the action's input
  readonly path: readonly (string | number)[];

  // whether the value is a rule, which has a form of its own
  readonly isRule: boolean;
  readonly isReadOnly: boolean;

  // what the form said before the card folded, or null while it says what the action already holds
  readonly draft: SchemaDraft | null;

  // told null while the form says what the action already holds
  readonly onDraft: (draft: SchemaDraft | null) => void;
}

// Edits one structured value of an action, from the action's own input, because the card shows it only
// in words.
export function SchemaFieldEditor(props: SchemaFieldEditorProps): ReactNode {
  const nixie = useNixieClient();
  const zone = useNixieZone();
  const parts = useRuleCardParts();

  const read = useQuery({
    ...buildOperationQuery(nixie, 'kernel.result', { actionID: props.actionID }),
    gcTime: 0,
  });

  const failure = read.isError ? (
    <p role="alert">This did not load. {describeRequestError(read.error)}</p>
  ) : null;

  if (read.data === undefined || zone === null) {
    return failure ?? <p>Loading…</p>;
  }

  const input = read.data.input;
  const value = input.kind === 'present' ? pickPath(input.value, props.path) : undefined;

  if (value === undefined) {
    return <p role="alert">nixie no longer holds this, so it can't be changed.</p>;
  }

  return (
    <>
      {failure}
      {parts !== null && props.isRule && isOfferedRule(value) ? (
        <parts.RuleEditor
          draft={props.draft}
          isReadOnly={props.isReadOnly}
          label={props.label}
          onDraft={props.onDraft}
          rule={value}
          zone={zone}
        />
      ) : (
        <JSONValueForm value={value} {...props} />
      )}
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
  const [text, setText] = useState(() => pickStartText(props.draft, props.value));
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

function pickStartText(draft: SchemaDraft | null, own: unknown): string {
  if (draft?.kind === 'invalid' && typeof draft.form === 'string') {
    return draft.form;
  }

  const value = draft?.kind === 'built' ? draft.value : own;

  return JSON.stringify(value, null, 2);
}

function parseJSON(text: string): SchemaDraft {
  try {
    const value: unknown = JSON.parse(text);

    return { kind: 'built', value };
  } catch {
    return { kind: 'invalid', message: 'This is not valid JSON.', form: text };
  }
}
