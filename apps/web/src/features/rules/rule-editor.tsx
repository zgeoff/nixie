import type { InputOf } from '@heynixie/contract';
import {
  CodeBlock,
  Disclosure,
  ErrorNote,
  Inline,
  Notice,
  Pressable,
  Section,
  Stack,
} from '@heynixie/design-system';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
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
import { RulePatterns } from './rule-patterns.tsx';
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

  const form = (
    <Stack>
      <RuleForm
        agents={choices.agents}
        canBrowseActions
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
        <Section
          detail={`${formatRuling(draft.ruling)} when the rule matches.`}
          level={3}
          size="group"
          title={built.body.name}
        >
          {effects.length === 0 ? null : <RulePatterns effects={effects} />}
          {draft.rest.trim() === '' ? null : (
            <p>You’re also saving advanced settings. Review them in the draft below.</p>
          )}
          <Disclosure label="Review the whole draft" detail="JSON">
            <CodeBlock label="The whole draft">{JSON.stringify(built.body, null, 2)}</CodeBlock>
          </Disclosure>
        </Section>
      ) : (
        <p role="status">{built.message}</p>
      )}
      {built.kind === 'built' && built.body.effects === undefined ? (
        <Notice tone="yellow">
          You haven’t limited this rule to specific actions. It can apply to any action that meets
          the other conditions.
        </Notice>
      ) : null}
      {props.blockedBy === null ? null : <p role="alert">{props.blockedBy}</p>}
      <Inline>
        <Pressable
          disabled={save.isPending || built.kind === 'invalid' || props.blockedBy !== null}
          kind="sky"
          label={save.isPending ? 'Saving…' : 'Save'}
          onClick={() => {
            if (built.kind === 'built') {
              save.mutate({ body: built.body, base });
            }
          }}
          size="medium"
        />
      </Inline>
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
    </Stack>
  );

  return opened === null ? (
    form
  ) : (
    <Section detail={`Your draft changes version ${String(base)}.`} title="Edit the rule">
      {form}
    </Section>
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
  const outcome = props.outcome;

  if (outcome.kind === 'stale') {
    return (
      <div role="alert">
        <Notice
          action={
            <Pressable
              kind="plain"
              label={`Save over version ${String(outcome.current)}`}
              onClick={() => {
                props.onSaveOver(outcome.current);
              }}
              size="small"
            />
          }
          tone="pink"
        >
          The rule changed to version {outcome.current} while you edited, so nothing was saved. Your
          draft is kept. Read the newer version above, then save your draft over it.
        </Notice>
      </div>
    );
  }

  const words = match(outcome)
    .with({ kind: 'unchanged' }, () => 'Nothing was saved: the draft matches the rule.')
    .with({ kind: 'missing' }, () => 'This rule is no longer in force, so nothing was saved.')
    .with(
      { kind: 'damaged' },
      (damaged) => `The stored rule would not open (${damaged.detail}), so nothing was saved.`,
    )
    .with({ kind: 'failed' }, () => describePressError('The rule did not save.', props.error))
    .exhaustive();

  return <ErrorNote>{words}</ErrorNote>;
}
