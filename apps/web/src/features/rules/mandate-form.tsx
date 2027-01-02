import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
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
  readonly onClose: () => void;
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
  const [selected, setSelected] = useState(0);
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
    <ConfirmationDialog
      heading="Start a mandate"
      size="form"
      onDismiss={start.isPending ? null : props.onClose}
    >
      <form
        aria-label="Start a mandate"
        className={pageStyles.stack}
        onSubmit={(event) => {
          event.preventDefault();

          if (start.isPending) {
            return;
          }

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
            data-dialog-focus=""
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
        <div className={pageStyles.actions}>
          <label className={pageStyles.check}>
            Editing
            <select
              aria-label="Mandate rule"
              value={selected}
              disabled={start.isPending}
              onChange={(event) => {
                setSelected(Number(event.currentTarget.value));
              }}
            >
              {draft.rules.map((_, index) => (
                <option key={index} value={index}>
                  Rule {index + 1}
                </option>
              ))}
            </select>
          </label>
          {draft.rules.length < MOST_RULES ? (
            <div>
              <Pressable
                kind="plain"
                size="small"
                icon="add"
                label="Add a rule"
                disabled={start.isPending}
                onClick={() => {
                  setSelected(draft.rules.length);
                  setDraft({ ...draft, rules: [...draft.rules, buildEmptyRuleDraft()] });
                }}
              />
            </div>
          ) : null}

          {draft.rules.length > 1 ? (
            <div>
              <Pressable
                kind="plain"
                size="small"
                label={`Remove rule ${String(selected + 1)}`}
                disabled={start.isPending}
                onClick={() => {
                  setSelected(Math.max(0, selected - 1));
                  setDraft({ ...draft, rules: draft.rules.toSpliced(selected, 1) });
                }}
              />
            </div>
          ) : null}
        </div>
        {draft.rules.map((rule, index) =>
          index === selected ? (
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
              <p className={pageStyles.muted}>
                Allow matching actions until the mandate ends. Choose at least one action or other
                limit.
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
            </section>
          ) : null,
        )}
        <div
          className={css({
            position: 'sticky',
            bottom: '0',
            backgroundColor: 'bg.card',
            zIndex: '1',
            borderTopWidth: '1px',
            borderColor: 'border.hairline',
            paddingBlock: '3',
            display: 'grid',
            gap: '2',
            '& [role=alert]': { maxHeight: '24dvh', overflowY: 'auto' },
          })}
        >
          {draft.rules.length > 1 ? (
            <strong>All {draft.rules.length} rules will start together.</strong>
          ) : null}
          <div className={pageStyles.actions}>
            <Pressable
              kind="sky"
              size="medium"
              label={start.isPending ? 'Starting…' : 'Start the mandate'}
              disabled={start.isPending}
              type="submit"
            />
            <Pressable
              kind="plain"
              label="Cancel"
              disabled={start.isPending}
              size="medium"
              onClick={props.onClose}
              type="button"
            />
          </div>
          <PressWait press={press} />
          {problem === null ? null : <p role="alert">{problem}</p>}
          {start.isError && problem === null ? (
            <p role="alert">{describeMandateError(start.error, props.zone)}</p>
          ) : null}
        </div>
      </form>
    </ConfirmationDialog>
  );
}
