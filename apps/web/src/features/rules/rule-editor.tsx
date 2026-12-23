import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { parseRuleDraft } from './parse-rule-draft.ts';
import type { SaveOutcome } from './pick-save-outcome.ts';
import { pickSaveOutcome } from './pick-save-outcome.ts';
import { RuleTester } from './rule-tester.tsx';
import type { ListedRule, RuleBody } from './types.ts';

interface RuleChange {
  readonly body: RuleBody;
  readonly base: number;
}

export interface RuleEditorProps {
  readonly rule: ListedRule;
  readonly body: RuleBody;
  readonly names: ReadonlyMap<string, string>;
}

const draftBox = css({
  borderColor: 'borderStrong',
  borderWidth: '1px',
  fontFamily: 'mono',
  fontSize: 'xs',
  padding: '2',
  width: 'full',
});

// Edits a rule as JSON against the version the owner opened. A save after someone else changed
// the rule comes back stale: the draft stays, and the owner saves again from the newer version.
export function RuleEditor(props: RuleEditorProps): ReactNode {
  const queryClient = useQueryClient();
  const [text, setText] = useState(() => JSON.stringify(props.body, null, 2));
  const [base, setBase] = useState(props.rule.version);
  const press = usePress('rules.change', base);
  const [saved, setSaved] = useState<number | null>(null);
  const draft = parseRuleDraft(text);

  const save = useMutation({
    mutationFn: (change: RuleChange) =>
      runForValue(press, {
        kind: 'edit',
        rule: props.rule.rule,
        base: change.base,
        body: change.body,
      }),
    onSuccess: (result) => {
      setBase(result.version);
      setSaved(result.version);
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: buildOperationKey('rules.list') }),
        queryClient.invalidateQueries({ queryKey: buildOperationKey('rules.history') }),
      ]),
  });

  const outcome = save.isError ? pickSaveOutcome(save.error) : null;

  return (
    <section aria-label="Edit the rule" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading}>Edit</h2>
      <p className={pageStyles.muted}>
        Your draft changes version {base}. Test it before you save. A saved change can't be undone;
        change the rule again instead.
      </p>
      <textarea
        aria-label="Draft"
        className={draftBox}
        onChange={(event) => {
          setText(event.target.value);
          setSaved(null);
        }}
        rows={16}
        value={text}
      />
      {draft.kind === 'invalid' ? <p role="alert">{draft.message}</p> : null}
      <RuleTester draft={draft} names={props.names} rule={props.rule.rule} />
      <button
        className={pageStyles.button}
        disabled={save.isPending || draft.kind === 'invalid'}
        onClick={() => {
          if (draft.kind === 'parsed') {
            save.mutate({ body: draft.body, base });
          }
        }}
        type="button"
      >
        {save.isPending ? 'Saving…' : 'Save'}
      </button>
      <PressWait state={press.state} />
      {saved === null ? null : <p role="status">Saved as version {saved}.</p>}
      {outcome === null ? null : (
        <SaveProblem
          error={save.error}
          onSaveOver={(current) => {
            setBase(current);

            if (draft.kind === 'parsed') {
              save.mutate({ body: draft.body, base: current });
            }
          }}
          outcome={outcome}
        />
      )}
    </section>
  );
}

interface SaveProblemProps {
  readonly outcome: SaveOutcome;
  readonly error: unknown;
  readonly onSaveOver: (current: number) => void;
}

function SaveProblem(props: SaveProblemProps): ReactNode {
  return match(props.outcome)
    .with({ kind: 'stale' }, (stale) => (
      <div className={pageStyles.confirmation} role="alert">
        <span>
          The rule changed to version {stale.current} while you edited, so nothing was saved. Your
          draft is kept. Check the newer version in History, then save your draft over it.
        </span>
        <button
          onClick={() => {
            props.onSaveOver(stale.current);
          }}
          type="button"
        >
          Save over version {stale.current}
        </button>
      </div>
    ))
    .with({ kind: 'unchanged' }, () => (
      <p role="alert">Nothing was saved: the draft matches the rule.</p>
    ))
    .with({ kind: 'missing' }, () => (
      <p role="alert">This rule is no longer in force, so nothing was saved.</p>
    ))
    .with({ kind: 'damaged' }, (damaged) => (
      <p role="alert">The stored rule would not open ({damaged.detail}), so nothing was saved.</p>
    ))
    .with({ kind: 'failed' }, () => (
      <p role="alert">{describePressError('The rule did not save.', props.error)}</p>
    ))
    .exhaustive();
}
