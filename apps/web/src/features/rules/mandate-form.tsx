import {
  ErrorNote,
  FieldGrid,
  FormDialog,
  Inline,
  Pressable,
  Select,
  TextField,
} from '@heynixie/design-system';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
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

// A mandate of 1 to 10 allow rules, which starts when you press and ends by itself.
export function MandateForm(props: MandateFormProps): ReactNode {
  const queryClient = useQueryClient();
  const choices = useAgentChoices();
  const press = usePress('rules.propose-mandate', 'new');
  const addButton = useRef<HTMLButtonElement>(null);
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

  // A problem is with the mandate as it was sent, so a change to the mandate takes it away.
  const updateDraft = (changed: Partial<MandateDraft>): void => {
    setDraft({ ...draft, ...changed });
    setProblem(null);

    if (start.isError) {
      start.reset();
    }
  };

  const error = problem ?? (start.isError ? describeMandateError(start.error, props.zone) : null);

  return (
    <FormDialog
      canSubmit={!start.isPending}
      hasChanges={draft.rules.length > 1}
      heading="Start a mandate"
      isPending={start.isPending && press.openSheet === null}
      onClose={props.onClose}
      onSubmit={() => {
        const built = buildMandateInput(draft, props.zone);

        if (built.kind === 'invalid') {
          setProblem(built.message);

          return;
        }

        setProblem(null);

        start.mutate(built.input);
      }}
      size="wide"
      status={
        <>
          {draft.rules.length > 1 ? (
            <p>All {draft.rules.length} rules will start together.</p>
          ) : null}
          <PressWait press={press} />
          {error === null ? null : <ErrorNote>{error}</ErrorNote>}
        </>
      }
      submitLabel={start.isPending ? 'Starting…' : 'Start the mandate'}
    >
      <FieldGrid>
        <TextField
          data-dialog-focus=""
          disabled={start.isPending}
          label="Title"
          maxLength={120}
          onChange={(event) => {
            updateDraft({ title: event.target.value });
          }}
          placeholder="Handle invitations"
          value={draft.title}
        />
        <TextField
          disabled={start.isPending}
          hint="Leave empty to end at the next midnight."
          label={`Ends (${props.zone})`}
          onChange={(event) => {
            updateDraft({ ends: event.target.value });
          }}
          type="datetime-local"
          value={draft.ends}
        />
      </FieldGrid>
      <Inline>
        {draft.rules.length > 1 ? (
          <Select
            disabled={start.isPending}
            label="Mandate rule"
            labelPlacement="side"
            onChange={(event) => {
              setSelected(Number(event.currentTarget.value));
            }}
            value={selected}
          >
            {draft.rules.map((_, index) => (
              <option key={index} value={index}>
                Rule {index + 1}
              </option>
            ))}
          </Select>
        ) : null}
        {draft.rules.length < MOST_RULES ? (
          <Pressable
            disabled={start.isPending}
            icon="add"
            kind="plain"
            label="Add a rule"
            ref={addButton}
            onClick={() => {
              setSelected(draft.rules.length);
              updateDraft({ rules: [...draft.rules, buildEmptyRuleDraft()] });
            }}
            size="small"
          />
        ) : null}
        {draft.rules.length > 1 ? (
          <Pressable
            disabled={start.isPending}
            kind="plain"
            label={`Remove rule ${String(selected + 1)}`}
            onClick={() => {
              setSelected(Math.max(0, selected - 1));
              updateDraft({ rules: draft.rules.toSpliced(selected, 1) });

              // the last rule takes this button away
              if (draft.rules.length === 2) {
                addButton.current?.focus();
              }
            }}
            size="small"
          />
        ) : null}
      </Inline>
      <p>Each rule allows matching actions. Give it at least one action or other limit.</p>
      {draft.rules.map((rule, index) =>
        index === selected ? (
          <RuleForm
            agents={choices.agents}
            canBrowseActions
            draft={rule}
            isDisabled={start.isPending}
            isInMandate
            key={index}
            label={`Rule ${String(index + 1)}`}
            onDraft={(next) => {
              updateDraft({ rules: draft.rules.with(index, next) });
            }}
            zone={props.zone}
          />
        ) : null,
      )}
    </FormDialog>
  );
}
