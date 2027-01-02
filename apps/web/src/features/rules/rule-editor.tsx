import type { InputOf } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { isSameValue } from '../../system/utils/is-same-value.ts';
import { formatRuling } from './format-ruling.ts';
import type { SaveOutcome } from './pick-save-outcome.ts';
import { pickSaveOutcome } from './pick-save-outcome.ts';
import { buildEmptyRuleDraft } from './rule-form/build-empty-rule-draft.ts';
import { buildRuleBody } from './rule-form/build-rule-body.ts';
import { buildRuleDraft } from './rule-form/build-rule-draft.ts';
import { parseLines } from './rule-form/parse-lines.ts';
import { RuleForm } from './rule-form/rule-form.tsx';
import type { RuleInput } from './rule-form/types.ts';
import { RuleTester } from './rule-tester.tsx';
import { useAgentChoices } from './use-agent-choices.ts';

interface RuleChange {
  readonly body: RuleInput;
  readonly base: number;
}

export interface OpenedRule {
  readonly rule: string;
  readonly version: number;
  readonly body: RuleInput;
}

export interface RuleEditorProps {
  // the rule as it was when you opened it, or null for a new one
  readonly opened: OpenedRule | null;

  // why the draft can't be saved now, such as a rule that was forgotten since
  readonly blockedBy: string | null;
  readonly names: ReadonlyMap<string, string>;

  // the zone that the end is read in, which must not change while the draft is open
  readonly zone: string;
  readonly onSaved?: (rule: string) => void;

  // told whether the draft holds a change that isn't saved, after each edit and each save
  readonly onUnsaved?: (isUnsaved: boolean) => void;
}

// Writes a rule, or edits one against the version you opened. A save after the rule changed comes back
// stale: the draft stays, and you save again over the newer version.
export function RuleEditor(props: RuleEditorProps): ReactNode {
  const opened = props.opened;
  const queryClient = useQueryClient();
  const choices = useAgentChoices();

  // An edit opens once the agents have loaded, so the draft ticks those that the rule names.
  const [draft, setDraft] = useState(() =>
    opened === null
      ? buildEmptyRuleDraft()
      : buildRuleDraft(opened.body, props.zone, choices.agents),
  );

  // the draft as you opened it or last saved it
  const [kept, setKept] = useState(draft);
  const [base, setBase] = useState(opened?.version ?? 0);
  const press = usePress('rules.change', base);
  const [saved, setSaved] = useState<number | null>(null);
  const built = buildRuleBody(draft, props.zone);

  const save = useMutation({
    mutationFn: (change: RuleChange) => runForValue(press, buildChangeInput(opened, change)),
    onSuccess: (result) => {
      setBase(result.version);
      setSaved(result.version);

      // the form takes no edit during a save, so this is the draft that went
      setKept(draft);
      props.onUnsaved?.(false);
      props.onSaved?.(result.rule);
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: buildOperationKey('rules.list') }),
        queryClient.invalidateQueries({ queryKey: buildOperationKey('rules.history') }),
      ]),
  });

  const outcome = save.isError ? pickSaveOutcome(save.error) : null;
  const effects = parseLines(draft.effects);

  return (
    <section
      aria-label={opened === null ? 'Write the rule' : 'Edit the rule'}
      className={pageStyles.stack}
    >
      {opened === null ? null : (
        <>
          <h2 className={pageStyles.subheading}>Edit</h2>
          <p className={pageStyles.muted}>
            Your draft changes version {base}. Test it before you save.
          </p>
        </>
      )}
      <RuleForm
        canBrowseActions
        agents={choices.agents}
        draft={draft}
        isDisabled={save.isPending}
        label="Draft"
        onDraft={(next) => {
          setDraft(next);
          setSaved(null);
          props.onUnsaved?.(!isSameValue(next, kept));
        }}
        zone={props.zone}
      />
      <RuleTester draft={built} names={props.names} rule={opened?.rule ?? null} />
      {built.kind === 'built' ? (
        <div
          className={css({
            display: 'grid',
            gap: '8px',
            gridTemplateColumns: 'minmax(0,1fr)',
            paddingBlock: '10px',
          })}
        >
          <h2 className={pageStyles.subheading}>{built.body.name}</h2>
          <p>
            <strong>{formatRuling(draft.ruling)}</strong> when the rule matches.
          </p>
          {effects.length > 0 ? (
            <p className={pageStyles.muted}>
              Actions include <code>{effects.join(', ')}</code>.
            </p>
          ) : null}
          {draft.rest.trim() === '' ? null : (
            <p className={pageStyles.muted}>
              You’re also saving advanced settings. Review them in the draft below.
            </p>
          )}
          <Disclosure label="Review the whole draft" detail="JSON">
            <pre
              className={css({
                fontFamily: 'mono',
                fontSize: 'sm',
                whiteSpace: 'pre-wrap',
                overflowWrap: 'anywhere',
                padding: '14px',
                backgroundColor: 'bg.slip',
                borderRadius: 'panelField',
              })}
            >
              {JSON.stringify(built.body, null, 2)}
            </pre>
          </Disclosure>
        </div>
      ) : null}
      {built.kind === 'invalid' ? (
        <p role="status" className={pageStyles.muted}>
          {built.message}
        </p>
      ) : null}
      {built.kind === 'built' && built.body.effects === undefined ? (
        <p
          className={css({
            padding: '12px',
            borderRadius: 'panelField',
            backgroundColor: 'bg.kept',
            textStyle: 'noteStrong',
          })}
        >
          You haven’t limited this rule to specific actions. It can apply to any action that meets
          the other conditions.
        </p>
      ) : null}
      {props.blockedBy === null ? null : <p role="alert">{props.blockedBy}</p>}
      <div>
        <Pressable
          label={save.isPending ? 'Saving…' : 'Save'}
          size="medium"
          kind="sky"
          disabled={save.isPending || built.kind === 'invalid' || props.blockedBy !== null}
          onClick={() => {
            if (built.kind === 'built') {
              save.mutate({ body: built.body, base });
            }
          }}
          type="button"
        />
      </div>
      <PressWait press={press} />
      {saved === null || save.isPending ? null : <p role="status">Saved as version {saved}.</p>}
      {outcome === null ? null : (
        <SaveProblem
          error={save.error}
          onSaveOver={(current) => {
            setBase(current);

            if (built.kind === 'built') {
              save.mutate({ body: built.body, base: current });
            }
          }}
          outcome={outcome}
        />
      )}
    </section>
  );
}

function buildChangeInput(opened: OpenedRule | null, change: RuleChange): InputOf<'rules.change'> {
  return opened === null
    ? { kind: 'write', body: change.body }
    : { kind: 'edit', rule: opened.rule, base: change.base, body: change.body };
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
          draft is kept. Read the newer version above, then save your draft over it.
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
