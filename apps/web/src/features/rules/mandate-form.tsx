import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { MandateDraft } from './build-mandate-input.ts';
import { buildMandateInput } from './build-mandate-input.ts';
import { describeMandateError } from './describe-mandate-error.ts';
import { buildEmptyRuleDraft } from './rule-form/build-empty-rule-draft.ts';
import { RuleForm } from './rule-form/rule-form.tsx';
import type { MandateInput, StartedMandate } from './types.ts';
import { useAgentChoices } from './use-agent-choices.ts';
import { useBareSubjectType } from './use-bare-subject-type.ts';

export interface MandateFormProps {
  // the zone that the end is read in
  readonly zone: string;
  readonly onStarted: (mandate: StartedMandate) => void;
}

const MOST_RULES = 10;
const field = css({ display: 'grid', fontSize: 'sm', gap: '1' });

const box = css({
  backgroundColor: 'canvas',
  borderColor: 'borderStrong',
  borderRadius: 'md',
  borderWidth: '1px',
  color: 'text',
  padding: '2',
});

// A mandate of 1 to 10 allow rules, which starts when you press and ends by itself.
export function MandateForm(props: MandateFormProps): ReactNode {
  const queryClient = useQueryClient();
  const bareType = useBareSubjectType();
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

        const built = buildMandateInput(draft, props.zone, bareType);

        if (built.kind === 'invalid') {
          setProblem(built.message);

          return;
        }

        setProblem(null);

        start.mutate(built.input);
      }}
    >
      <label className={field}>
        Title
        <input
          className={box}
          maxLength={120}
          onChange={(event) => {
            setDraft({ ...draft, title: event.target.value });
          }}
          value={draft.title}
        />
      </label>
      <label className={field}>
        Ends ({props.zone}), or at the next midnight when empty
        <input
          className={box}
          onChange={(event) => {
            setDraft({ ...draft, ends: event.target.value });
          }}
          type="datetime-local"
          value={draft.ends}
        />
      </label>
      {draft.rules.map((rule, index) => (
        <section className={pageStyles.stack} key={index}>
          <h3 className={pageStyles.subheading}>Rule {index + 1}: nixie may</h3>
          <RuleForm
            agents={choices.agents}
            draft={rule}
            isDisabled={start.isPending}
            isInMandate
            label={`Rule ${String(index + 1)}`}
            onDraft={(next) => {
              const rules = draft.rules.map((entry, position) =>
                position === index ? next : entry,
              );

              setDraft({ ...draft, rules });
            }}
            zone={props.zone}
          />
          {draft.rules.length > 1 ? (
            <button
              className={pageStyles.button}
              onClick={() => {
                const rules = draft.rules.filter((_rule, position) => position !== index);

                setDraft({ ...draft, rules });
              }}
              type="button"
            >
              Remove rule {index + 1}
            </button>
          ) : null}
        </section>
      ))}
      {draft.rules.length < MOST_RULES ? (
        <button
          className={pageStyles.button}
          onClick={() => {
            setDraft({ ...draft, rules: [...draft.rules, buildEmptyRuleDraft()] });
          }}
          type="button"
        >
          Add a rule
        </button>
      ) : null}
      <button className={pageStyles.button} disabled={start.isPending} type="submit">
        {start.isPending ? 'Starting…' : 'Start the mandate'}
      </button>
      <PressWait press={press} />
      {problem === null ? null : <p role="alert">{problem}</p>}
      {start.isError && problem === null ? (
        <p role="alert">{describeMandateError(start.error, props.zone)}</p>
      ) : null}
    </form>
  );
}
