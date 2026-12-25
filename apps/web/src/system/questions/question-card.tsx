import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { P, isMatching } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../act/build-operation-query.ts';
import { PressWait } from '../act/press-wait.tsx';
import { runForValue } from '../act/run-for-value.ts';
import { usePress } from '../act/use-press.ts';
import { ActionContents } from '../activity/action-contents.tsx';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { BACKUPS_KEEP_FORGOTTEN_TEXT } from '../forget/constants.ts';
import { useCatchingUp } from '../live/use-catching-up.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { PrivateWordsControl } from '../private-words/private-words-control.tsx';
import { usePrivateWords } from '../private-words/use-private-words.ts';
import { formatSentenceStart } from '../utils/format-sentence-start.ts';
import type { GivenAnswer } from './build-answer-input.ts';
import { buildAnswerInput } from './build-answer-input.ts';
import { canHaveRun } from './can-have-run.ts';
import { CardOutcomeText } from './card-outcome-text.tsx';
import { collectEdits } from './collect-edits.ts';
import type { SchemaDraft } from './collect-edits.ts';
import { collectFailedConditions } from './collect-failed-conditions.ts';
import type { OfferedRule } from './find-rule-offer.ts';
import { findRuleOffer } from './find-rule-offer.ts';
import { formatAnswer } from './format-answer.ts';
import { formatQuestionReason } from './format-question-reason.ts';
import { formatRuleFailure } from './format-rule-failure.ts';
import { pickAnsweredField } from './pick-answered-field.ts';
import { pickFieldDraft } from './pick-field-draft.ts';
import type { CardOutcome, PageAnswer } from './pick-question-cards.ts';
import { QuestionField } from './question-field.tsx';
import { QuestionLaterMenu } from './question-later-menu.tsx';
import { RuleSentence } from './rule-sentence.tsx';
import { SendChecks } from './send-checks.tsx';
import type { QuestionField as Field, Question } from './types.ts';
import { useCardNames } from './use-card-names.ts';
import { useCardSeen } from './use-card-seen.ts';
import { useHeldHeight } from './use-held-height.ts';

export interface QuestionCardProps {
  readonly question: Question;

  // null while the question still waits for the owner
  readonly outcome: CardOutcome | null;

  // whether each name on this card and the cards above it has loaded or failed, so none can still
  // come and move the buttons
  readonly areNamesSettled: boolean;

  // whether nixie refused the drawing on this card, and the new one is still to come, which would
  // change the card under a press
  readonly isRedrawDue?: boolean;
  readonly onSettled: (question: Question, answer: PageAnswer) => void;

  // whether the time you put the question off to is still ahead
  readonly isPutOff?: boolean;

  // whether the page is answering this card itself, with others
  readonly isBeingAnswered?: boolean;

  // told as you start and stop writing on the card, and as your answer goes out, so the page leaves
  // the card out of an answer to several
  readonly onBusy?: (question: Question, isBusy: boolean) => void;
}

interface CardAnswer extends GivenAnswer {
  // the rule to save once the approval stands
  readonly rule?: OfferedRule;
}

const card = css({
  backgroundColor: 'canvas',
  borderRadius: 'lg',
  borderWidth: '1px',
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  lineHeight: 'normal',
  minWidth: '0',
  overflowWrap: 'anywhere',
  padding: { base: '3', sm: '4' },
  '& :is(button):focus-visible': {
    outline: '2px solid',
    outlineColor: 'link',
    outlineOffset: '2px',
  },
});

const title = css({
  fontSize: 'lg',
  fontWeight: 'semibold',
  lineHeight: 'snug',
  marginBottom: '1',
});

const meta = css({ color: 'textMuted', fontSize: 'sm' });

const fieldList = css({
  backgroundColor: 'surface',
  borderRadius: 'md',
  display: 'grid',
  fontSize: 'sm',
  gap: '2',
  padding: '3',
  '& > div': {
    display: 'grid',
    gridTemplateColumns: 'clamp(6rem, 28%, 8rem) minmax(0, 1fr)',
    gap: '2',
  },
  '& dt': { color: 'textMuted', fontWeight: 'medium' },
  '& dd': { gridColumn: '2', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' },
});

const changed = css({
  borderColor: 'borderStrong',
  borderInlineStartWidth: '4px',
  fontSize: 'sm',
  paddingInlineStart: '3',

  // clear of the screen's edge, where a part of a pixel would be cut off
  scrollMargin: '2',
});

const controls = css({
  alignItems: 'flex-start',
  display: 'flex',
  flexWrap: 'wrap',
  fontSize: 'sm',
  gap: '2',
  '& button': {
    borderRadius: 'md',
    borderWidth: '1px',
    borderColor: 'borderStrong',
    cursor: 'pointer',
    fontWeight: 'medium',
    minHeight: '11',
    paddingBlock: '2',
    paddingInline: '3',
    _hover: { textDecoration: 'underline' },
    _disabled: { cursor: 'not-allowed', opacity: '0.55', textDecoration: 'none' },
  },
  '& textarea, & input[type=datetime-local]': {
    backgroundColor: 'canvas',
    borderColor: 'borderStrong',
    borderRadius: 'md',
    borderWidth: '1px',
    color: 'text',
    maxWidth: '100%',
    padding: '2',
  },
  '& button[name=approve]': {
    backgroundColor: 'link',
    borderColor: 'link',
    color: 'canvas',
    fontWeight: 'semibold',
  },
});

const disclosure = css({
  borderTopWidth: '1px',
  flexBasis: '100%',
  marginTop: '1',
  minWidth: '0',
  '& > summary': { cursor: 'pointer', fontWeight: 'medium', minHeight: '11', paddingTop: '3' },
});

const permission = css({
  alignItems: 'flex-start',
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  marginTop: '3',
});

const noteField = css({ display: 'flex', flexBasis: '100%', flexDirection: 'column', gap: '1' });

// One question as a card. Its words come from the drawn description, the rule that asked and the
// API's answer, never from a model's reply, and the raw input shows only in the closed part of a
// card that runs a program. The answer names the description shown, which nixie refuses once stale.
export function QuestionCard(props: QuestionCardProps): ReactNode {
  const question = props.question;
  const answerPress = usePress('kernel.answer', question);

  // oxlint-disable-next-line nixie/declared-names -- a ruling offers a rule and names no operation that saves it
  const rulePress = usePress('rules.change', question);
  const queryClient = useQueryClient();
  const modules = useWebModules();
  const names = useCardNames(question, props.areNamesSettled);
  const isCatchingUp = useCatchingUp('kernel.questions');
  const [drafts, setDrafts] = useState<ReadonlyMap<string, string>>(new Map());
  const [schemaDrafts, setSchemaDrafts] = useState<ReadonlyMap<string, SchemaDraft>>(new Map());
  const [isEditing, setEditing] = useState(false);
  const [note, setNote] = useState('');
  const [ruleError, setRuleError] = useState<string | null>(null);
  const version = question.description.kind === 'drawn' ? question.description.version : null;
  const words = usePrivateWords(question.actionID, version);
  const drawn = question.description.kind === 'drawn' ? question.description.value : null;
  const hasPrivate = drawn?.fields.some((field) => field.isPrivate === true) === true;

  // The version the answer names is still the one on the card, so nixie refuses the answer when the
  // words it opened are of a later drawing.
  const fields = (hasPrivate ? words.opened?.card?.fields : undefined) ?? drawn?.fields ?? [];
  const edits = collectEdits(fields, drafts, schemaDrafts);
  const isUnsendable = [...schemaDrafts.values()].some((draft) => draft.kind === 'invalid');
  const offer = isUnsendable ? null : findRuleOffer(question, edits);
  const failedConditions = collectFailedConditions(question);

  const isProgram = modules.some(
    (module) => module.programOperations?.some((name) => name === question.operation) === true,
  );

  const isErasing = modules.some(
    (module) => module.erasingOperations?.some((name) => name === question.operation) === true,
  );

  const answer = useMutation({
    onMutate: () => {
      props.onBusy?.(question, true);
    },
    mutationFn: async (given: CardAnswer) => {
      const result = await runForValue(answerPress, buildAnswerInput(question, given, edits, note));

      // Saved once the approval stands, so a card that changed leaves no rule behind.
      if (given.rule !== undefined && (result.kind === 'answered' || result.kind === 'held')) {
        try {
          await runForValue(rulePress, { kind: 'write', body: given.rule });
        } catch (error) {
          setRuleError(formatRuleFailure(error));
        }
      }

      return result;
    },
    onSuccess: (result, given) => {
      props.onSettled(question, { kind: 'answered', answer: result, choice: given.choice });
    },
    onError: () => {
      props.onSettled(question, { kind: 'failed' });
    },
    onSettled: () => {
      props.onBusy?.(question, isEditing);
      void queryClient.invalidateQueries({ queryKey: buildOperationKey('kernel.questions') });
    },
  });

  // The list can drop a question before the reply to this page's answer lands, and the reply says
  // how it ended.
  const outcome = props.outcome?.kind === 'gone' && answer.isPending ? null : props.outcome;
  const cardRef = useCardSeen(question.id, outcome === null);

  // A reply can add lines above the buttons, so the card keeps its height from the press on.
  useHeldHeight(cardRef, outcome !== null || !answer.isIdle);

  const isStale =
    answer.data?.kind === 'stale' || (answer.data?.kind === 'held' && props.outcome === null);

  const changedRef = useRef<HTMLDivElement>(null);

  // The card can be taller than the screen, and the press was at its end.
  useEffect(() => {
    if (isStale) {
      changedRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [isStale]);

  const areChoicesOff =
    isCatchingUp ||
    answer.isPending ||
    !props.areNamesSettled ||
    props.isRedrawDue === true ||
    props.isBeingAnswered === true;

  const isApproved = isApproval(outcome);

  // The words the card drew are words the forget erased.
  const erased =
    drawn !== null && isErasing && canHaveRun(outcome)
      ? { ...drawn, sentence: drawn.approveLabel ?? question.operation, fields: [] }
      : null;

  const description = erased ?? (drawn === null ? null : { ...drawn, fields });

  const answeredDrafts = new Map([
    ...drafts,
    ...[...schemaDrafts].flatMap(([label, draft]) =>
      draft.kind === 'built' ? [[label, draft.words] as const] : [],
    ),
  ]);

  return (
    <section aria-label={`Question ${question.operation}`} className={card} ref={cardRef}>
      {outcome === null && isStale ? (
        <div aria-label="What changed" className={changed} ref={changedRef} role="alert">
          <p>This changed after you opened it. Check it before you answer.</p>
        </div>
      ) : null}
      <div>
        <p className={title}>{description?.sentence ?? question.operation}</p>
        <p className={meta}>
          {formatSentenceStart(formatQuestionReason(question.reason))}. {names.asker} at{' '}
          <time dateTime={new Date(question.raisedAtMs).toISOString()}>
            {formatTime(question.raisedAtMs)}
          </time>
          .{names.causes.length === 0 ? null : <> It came from {names.causes.join(', then ')}.</>}
          {question.laterUntilMs === null || props.isPutOff !== true ? null : (
            <>
              {' '}
              You put it off until{' '}
              <time dateTime={new Date(question.laterUntilMs).toISOString()}>
                {formatTime(question.laterUntilMs)}
              </time>
              .
            </>
          )}
          {question.expiry === null ? null : (
            <>
              {' '}
              Answer by{' '}
              <time dateTime={new Date(question.expiry.atMs).toISOString()}>
                {formatTime(question.expiry.atMs)}
              </time>
              .
            </>
          )}
        </p>
        <SendChecks reason={question.reason} />
        {description === null ? (
          <p className={meta}>nixie could not describe this action.</p>
        ) : (
          <p className={meta}>{question.operation}</p>
        )}
        {names.credits.length === 0 ? null : (
          <p className={meta}>Asked because of {names.credits.join(', ')}.</p>
        )}
        {failedConditions.length === 0 ? null : (
          <ul aria-label="Conditions that failed" className={meta}>
            {failedConditions.map((failed, index) => (
              <li key={index}>
                The condition of the rule <code>{failed.rule}</code> failed with the error{' '}
                <code>{failed.code}</code>.
              </li>
            ))}
          </ul>
        )}
      </div>
      {description === null || description.fields.length === 0 ? null : (
        <dl className={fieldList}>
          {description.fields.map((field, index) => (
            <div key={index}>
              <dt>{field.label}</dt>
              <dd>
                <QuestionField
                  actionID={question.actionID}
                  draft={
                    outcome?.kind === 'answered' ? null : pickFieldDraft(field, drafts, isEditing)
                  }
                  field={
                    outcome?.kind === 'answered'
                      ? pickAnsweredField(field, answeredDrafts, isApproved)
                      : field
                  }
                  isEditing={isEditing && outcome === null}
                  isReadOnly={props.outcome !== null || answer.isPending}
                  onSchemaDraft={(draft) => {
                    setSchemaDrafts(
                      new Map([
                        ...[...schemaDrafts].filter(([label]) => label !== field.label),
                        ...(draft === null ? [] : [[field.label, draft] as const]),
                      ]),
                    );
                  }}
                  onDraft={(value) => {
                    setDrafts(new Map(drafts).set(field.label, value));
                    props.onBusy?.(question, true);
                  }}
                />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {hasPrivate && (outcome === null || words.opened !== null) ? (
        <PrivateWordsControl
          areChanged={
            outcome === null &&
            collectEdits(
              fields.filter((field) => field.isPrivate === true),
              drafts,
            ).length > 0
          }
          words={words}
        />
      ) : null}
      {isProgram ? <ProgramPart actionID={question.actionID} /> : null}
      {outcome === null && isErasing ? <p className={meta}>{BACKUPS_KEEP_FORGOTTEN_TEXT}</p> : null}
      {outcome === null ? null : <CardOutcomeText outcome={outcome} questionID={question.id} />}
      {ruleError === null ? null : <p role="alert">{ruleError}</p>}
      {outcome === null &&
      (answer.data?.kind === 'not-run' || answer.data?.kind === 'invalid-edit') ? (
        <p role="status">{formatAnswer(answer.data, answer.variables?.choice ?? '')}</p>
      ) : null}
      {outcome === null && answer.isError ? (
        <p role="alert">{describeRequestError(answer.error)}</p>
      ) : null}
      {props.outcome === null ? (
        <div className={controls}>
          {question.choices
            .filter((choice) => choice.choice !== 'later')
            .map((choice) => (
              <button
                disabled={areChoicesOff || (choice.choice === 'approve' && isUnsendable)}
                key={choice.choice}
                name={choice.choice}
                onClick={() => {
                  answer.mutate({ choice: choice.choice });
                }}
                type="button"
              >
                {(choice.choice === 'approve' ? description?.approveLabel : undefined) ??
                  choice.label}
              </button>
            ))}
          {fields.some((field) => 'value' in field && isEditable(field)) ? (
            <button
              disabled={isCatchingUp || answer.isPending}
              name="edit"
              onClick={() => {
                setEditing(!isEditing);
                setSchemaDrafts(new Map());
                props.onBusy?.(question, !isEditing);

                setDrafts(
                  new Map(
                    [...drafts].filter(([label]) =>
                      fields.some((field) => field.label === label && !('value' in field)),
                    ),
                  ),
                );
              }}
              type="button"
            >
              {isEditing ? 'Cancel edit' : 'Edit'}
            </button>
          ) : null}
          {question.choices
            .filter((choice) => choice.choice === 'later')
            .map((choice) => (
              <QuestionLaterMenu
                deadlineMs={question.expiry?.source === 'operation' ? question.expiry.atMs : null}
                isDisabled={areChoicesOff}
                key={choice.choice}
                label={choice.label}
                onLater={(untilMs) => {
                  answer.mutate({ choice: 'later', laterUntilMs: untilMs });
                }}
              />
            ))}
          {question.choices.some(
            (choice) => choice.choice === 'reject' || choice.choice === 'later',
          ) ? (
            <label className={noteField}>
              Note (optional), sent with a reject or a later
              <textarea
                maxLength={500}
                onChange={(event) => {
                  setNote(event.target.value);
                }}
                value={note}
              />
            </label>
          ) : null}
          {offer === null ? null : (
            <details aria-label="Remember a permission" className={disclosure}>
              <summary>Remember a permission</summary>
              <p>Saving a permission also approves this request.</p>
              <div className={permission}>
                <p>
                  <RuleSentence sentence={offer.words} />
                </p>
                <button
                  disabled={areChoicesOff}
                  name="always-allow"
                  onClick={() => {
                    answer.mutate({ choice: 'approve', rule: offer.rule });
                  }}
                  type="button"
                >
                  Always allow
                </button>
              </div>
            </details>
          )}
        </div>
      ) : null}
      <PressWait press={answerPress} />
      <PressWait press={rulePress} />
    </section>
  );
}

// Whether this page's answer approved the words on the card. A question that was already closed took
// none of them.
function isApproval(outcome: CardOutcome | null): boolean {
  return isMatching(
    {
      kind: 'answered',
      choice: 'approve',
      answer: { kind: P.union('answered', 'held', 'not-run') },
    },
    outcome,
  );
}

function formatTime(atMs: number): string {
  return new Date(atMs).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

interface ProgramPartProps {
  readonly actionID: string;
}

// Loads only while it is open, so a card holds no program until the user asks for it.
function ProgramPart(props: ProgramPartProps): ReactNode {
  const [isOpen, setOpen] = useState(false);

  return (
    <details
      aria-label="What nixie will run"
      className={disclosure}
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
      }}
    >
      <summary>What nixie will run</summary>
      {isOpen ? <ActionContents actionID={props.actionID} shows="input" /> : null}
    </details>
  );
}

function isEditable(field: Field): boolean {
  return 'edit' in field && (field.edit?.kind === 'text' || field.edit?.kind === 'time');
}
