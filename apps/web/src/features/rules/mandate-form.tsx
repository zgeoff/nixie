import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { MandateDraft } from './build-mandate-input.ts';
import { buildMandateInput } from './build-mandate-input.ts';
import { describeMandateError } from './describe-mandate-error.ts';
import { buildEmptyRuleDraft } from './rule-form/build-empty-rule-draft.ts';
import { RuleForm } from './rule-form/rule-form.tsx';
import type { MandateInput, StartedMandate } from './types.ts';
import { useAgentChoices } from './use-agent-choices.ts';

export interface MandateFormProps {
  // the zone that the end is read in
  readonly zone: string;
  readonly onStarted: (mandate: StartedMandate) => void;
}

const MOST_RULES = 10;

const pair = css({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%, 15rem),1fr))',
  gap: '14px',
  alignItems: 'start',
});

// A mandate of 1 to 10 allow rules, which starts when you press and ends by itself.
export function MandateForm(props: MandateFormProps): ReactNode {
  const queryClient = useQueryClient();
  const choices = useAgentChoices();
  const press = usePress('rules.propose-mandate', 'new');
  const [problem, setProblem] = useState<string | null>(null);

  const [draft, setDraft] = useState<MandateDraft>({
    title: '',
    ends: '',
    rules: [buildEmptyRuleDraft()],
  });

  const start = useMutation({
    mutationFn: (input: MandateInput) => runForValue(press, input),
    onSuccess: (started) => {
      props.onStarted(started);
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: buildOperationKey('rules.list-standing') }),
        queryClient.invalidateQueries({ queryKey: buildOperationKey('rules.list') }),
      ]),
  });

  return (
    <form
      aria-label="Start a mandate"
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();

        const built = buildMandateInput(draft, props.zone);

        if (built.kind === 'invalid') {
          setProblem(built.message);

          return;
        }

        setProblem(null);

        start.mutate(built.input);
      }}
    >
      <div className={pair}>
        <TextField
          label="Title"
          placeholder="Handle invitations"
          disabled={start.isPending}
          maxLength={120}
          onChange={(event) => {
            setDraft({ ...draft, title: event.target.value });
          }}
          value={draft.title}
        />
        <TextField
          label={`Ends (${props.zone})`}
          hint="Leave empty to end at the next midnight."
          disabled={start.isPending}
          onChange={(event) => {
            setDraft({ ...draft, ends: event.target.value });
          }}
          type="datetime-local"
          value={draft.ends}
        />
      </div>
      {draft.rules.map((rule, index) => (
        <section
          className={css({
            display: 'grid',
            gridTemplateColumns: 'minmax(0,1fr)',
            gap: '12px',
            borderRadius: 'panel',
            borderWidth: '1px',
            borderColor: 'border.hairline',
            padding: { base: '12px', md: '18px' },
          })}
          key={index}
        >
          <h3 className={pageStyles.subheading}>Rule {index + 1}</h3>
          <p className={pageStyles.muted}>
            Allow an action while the mandate lasts. Set at least one limit, such as a place or
            action.
          </p>
          <RuleForm
            canBrowseActions
            agents={choices.agents}
            draft={rule}
            isDisabled={start.isPending}
            isInMandate
            label={`Rule ${String(index + 1)}`}
            onDraft={(next) => {
              setDraft({ ...draft, rules: draft.rules.with(index, next) });
            }}
            zone={props.zone}
          />
          {draft.rules.length > 1 ? (
            <div>
              <Pressable
                kind="plain"
                size="small"
                label={`Remove rule ${String(index + 1)}`}
                disabled={start.isPending}
                onClick={() => {
                  setDraft({ ...draft, rules: draft.rules.toSpliced(index, 1) });
                }}
              />
            </div>
          ) : null}
        </section>
      ))}
      {draft.rules.length < MOST_RULES ? (
        <div>
          <Pressable
            kind="plain"
            size="small"
            icon="add"
            label="Add a rule"
            disabled={start.isPending}
            onClick={() => {
              setDraft({ ...draft, rules: [...draft.rules, buildEmptyRuleDraft()] });
            }}
          />
        </div>
      ) : null}
      <div>
        <Pressable
          kind="sky"
          size="medium"
          label={start.isPending ? 'Starting…' : 'Start the mandate'}
          disabled={start.isPending}
          type="submit"
        />
      </div>
      <PressWait press={press} />
      {problem === null ? null : <p role="alert">{problem}</p>}
      {start.isError && problem === null ? (
        <p role="alert">{describeMandateError(start.error, props.zone)}</p>
      ) : null}
    </form>
  );
}
