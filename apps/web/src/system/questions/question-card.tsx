import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../act/build-operation-query.ts';
import { PressWait } from '../act/press-wait.tsx';
import { runForValue } from '../act/run-for-value.ts';
import { usePress } from '../act/use-press.ts';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { BACKUPS_KEEP_FORGOTTEN_TEXT } from '../forget/constants.ts';
import { useCatchingUp } from '../live/use-catching-up.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { PrivateWordsControl } from '../private-words/private-words-control.tsx';
import { usePrivateWords } from '../private-words/use-private-words.ts';
import type { GivenAnswer } from './build-answer-input.ts';
import { buildAnswerInput } from './build-answer-input.ts';
import { buildErasedDescription } from './build-erased-description.ts';
import { canHaveRun } from './can-have-run.ts';
import { CardFieldList } from './card-field-list.tsx';
import { CardIntro } from './card-intro.tsx';
import { CardLine } from './card-line.tsx';
import type { CardFold } from './card-line.tsx';
import { CardOutcomeText } from './card-outcome-text.tsx';
import { collectDescriptionChanges } from './collect-description-changes.ts';
import { collectEdits } from './collect-edits.ts';
import type { SchemaDraft } from './collect-edits.ts';
import { DescriptionChanges } from './description-changes.tsx';
import type { RuleOffer, SavedRule } from './find-rule-offer.ts';
import { findRuleOffer } from './find-rule-offer.ts';
import { formatAnswer } from './format-answer.ts';
import { formatRuleFailure } from './format-rule-failure.ts';
import { GrantUndoPart } from './grant-undo-part.tsx';
import { isApprovedOutcome } from './is-approved-outcome.ts';
import { isEditableField } from './is-editable-field.ts';
import { isSettledAnswer } from './is-settled-answer.ts';
import { NoteField } from './note-field.tsx';
import { OfferButtons } from './offer-buttons.tsx';
import { OfferWarnings } from './offer-warnings.tsx';
import { PermissionOffer } from './permission-offer.tsx';
import { pickAnsweredField } from './pick-answered-field.ts';
import { pickChoiceLabel } from './pick-choice-label.ts';
import { pickDrawingVersion } from './pick-drawing-version.ts';
import { pickFieldDraft } from './pick-field-draft.ts';
import type { CardOutcome, PageAnswer } from './pick-question-cards.ts';
import { ProgramPart } from './program-part.tsx';
import { QuestionField } from './question-field.tsx';
import { QuestionLaterMenu } from './question-later-menu.tsx';
import { toFieldKey } from './to-field-key.ts';
import type { Question } from './types.ts';
import { useCardNames } from './use-card-names.ts';
import { useCardOffers } from './use-card-offers.ts';
import { useCardSeen } from './use-card-seen.ts';
import { useFollowedFields } from './use-followed-fields.ts';
import { useForgottenCard } from './use-forgotten-card.ts';
import { useHeldHeight } from './use-held-height.ts';
import { useListTicks } from './use-list-ticks.ts';
import { useRuleCardParts } from './use-rule-card-parts.ts';

export interface QuestionCardProps {
  readonly question: Question;

  // null while the question still waits for the owner
  readonly outcome: CardOutcome | null;

  // whether each name and warning on this card and the cards above it has loaded or failed, so none can
  // still come and move the buttons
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

  // makes the card one line that opens to the rest. Left out, the card always shows whole.
  readonly fold?: CardFold;
}

interface CardAnswer extends GivenAnswer {
  // the rule to save once the approval stands
  readonly offer?: RuleOffer;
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
  const ruleParts = useRuleCardParts();
  const forgotten = useForgottenCard(question, props.outcome !== null);
  const names = useCardNames(forgotten.kept, props.areNamesSettled);
  const isCatchingUp = useCatchingUp('kernel.questions');
  const [drafts, setDrafts] = useState<ReadonlyMap<string, string>>(new Map());
  const [schemaDrafts, setSchemaDrafts] = useState<ReadonlyMap<string, SchemaDraft>>(new Map());
  const [isEditing, setEditing] = useState(false);
  const [isRejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const [ruleError, setRuleError] = useState<string | null>(null);
  const [savedRule, setSavedRule] = useState<SavedRule | null>(null);

  // what the card said as it first showed, to set beside a new drawing
  const [first] = useState(question);
  const version = pickDrawingVersion(question);
  const words = usePrivateWords(question.actionID, version);
  const drawn = question.description.kind === 'drawn' ? question.description.value : null;
  const hasPrivate = drawn?.fields.some((field) => field.isPrivate === true) === true;

  // The version the answer names is still the one on the card, so nixie refuses the answer when the
  // words it opened are of a later drawing.
  const fields = (hasPrivate ? words.opened?.card?.fields : undefined) ?? drawn?.fields ?? [];
  const isWhole = props.fold === undefined || props.fold.isOpen;

  const lists = useListTicks({
    question,
    fields,
    isReading: props.outcome === null && isWhole && answerPress.state === 'idle',
  });

  const hasTicksOff = lists.offCount > 0;
  const edits = [...collectEdits(fields, drafts, schemaDrafts), ...lists.edits];
  const outcomeEdits = props.outcome === null || isApprovedOutcome(props.outcome) ? edits : [];

  const followed = useFollowedFields({
    question,
    fields,
    edits: outcomeEdits,
    opened: words.opened,
  });

  const isUnsendable =
    followed.isBehind ||
    lists.isUnsendable ||
    [...schemaDrafts.values()].some((draft) => draft.kind === 'invalid');

  const offer = isUnsendable ? null : findRuleOffer(question, edits);
  const waiting = props.outcome === null ? [question] : [];
  const [offered] = useCardOffers(waiting);

  const isProgram = modules.some(
    (module) => module.programOperations?.some((name) => name === question.operation) === true,
  );

  const isErasing = modules.some(
    (module) => module.erasingOperations?.some((name) => name === question.operation) === true,
  );

  const answer = useMutation({
    onMutate: () => {
      lists.keepAnswered();
      props.onBusy?.(question, true);
    },
    mutationFn: async (given: CardAnswer) => {
      const result = await runForValue(answerPress, buildAnswerInput(question, given, edits, note));

      // Saved once the approval stands, so a card that changed leaves no rule behind.
      if (given.offer !== undefined && (result.kind === 'answered' || result.kind === 'held')) {
        try {
          const saved = await runForValue(rulePress, { kind: 'write', body: given.offer.rule });

          setSavedRule({ ...saved, body: given.offer.rule, words: given.offer.words });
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
    onSettled: (result) => {
      const isSettled = result !== undefined && isSettledAnswer(result);

      props.onBusy?.(question, !isSettled && (isEditing || isRejecting || hasTicksOff));
      void queryClient.invalidateQueries({ queryKey: buildOperationKey('kernel.questions') });
    },
  });

  // The list can drop a question before the reply to this page's answer lands, and the reply says
  // how it ended.
  const outcome = props.outcome?.kind === 'gone' && answer.isPending ? null : props.outcome;
  const cardRef = useCardSeen(question.id, outcome === null && isWhole);

  // A reply can add lines above the buttons, so the card keeps its height from the press on, until it
  // folds.
  useHeldHeight(cardRef, isWhole && (outcome !== null || !answer.isIdle));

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

  const isApproved = isApprovedOutcome(outcome);

  // The words the card drew are words that a forget erased.
  const erased =
    drawn !== null &&
    ((isErasing && canHaveRun(outcome)) || (outcome !== null && forgotten.isForgotten))
      ? buildErasedDescription(drawn, question.operation, forgotten.isForgotten)
      : null;

  const description = erased ?? (drawn === null ? null : { ...drawn, fields: followed.fields });
  const sentence = description?.sentence ?? question.operation;
  const hasChanged = isStale || pickDrawingVersion(first) !== version;

  const changes =
    first.description.kind !== 'drawn' || drawn === null
      ? []
      : collectDescriptionChanges(first.description.value, drawn);

  // A rule that nixie suggests asks for nothing, so leaving it is one press with nothing to say.
  const isSuggestion = question.operation === ruleParts?.suggestOperation;

  // Rejecting is the only answer to an action whose details are gone.
  const choices = question.choices.filter(
    (choice) =>
      choice.choice !== 'later' &&
      (question.description.kind === 'drawn' || choice.choice === 'reject'),
  );

  const rejectLabel =
    question.choices.find((choice) => choice.choice === 'reject')?.label ?? 'Reject';

  const isPutOffOffered = question.description.kind === 'drawn';

  const answeredDrafts = new Map([
    ...lists.answered,
    ...drafts,
    ...[...schemaDrafts].map(
      ([key, draft]) =>
        [key, (draft.kind === 'built' ? draft.words : undefined) ?? 'As you changed it'] as const,
    ),
  ]);

  const noteField = <NoteField note={note} onNote={setNote} />;

  return (
    <section aria-label={`Question ${question.operation}`} className={card} ref={cardRef}>
      {props.fold === undefined ? null : <CardLine fold={props.fold} sentence={sentence} />}
      {outcome === null && isWhole && hasChanged ? (
        <div aria-label="What changed" className={changed} ref={changedRef} role="alert">
          <p>This changed after you opened it. Check it before you answer.</p>
          <DescriptionChanges changes={changes} />
        </div>
      ) : null}
      {isWhole ? (
        <>
          {props.fold === undefined ? <p className={title}>{sentence}</p> : null}
          <CardIntro
            isDescribed={description !== null}
            isPutOff={props.isPutOff === true}
            isWaiting={outcome === null}
            names={names}
            question={forgotten.kept}
          />
          <CardFieldList
            fields={description?.fields ?? []}
            renderField={(field) => (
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
                isRule={isSuggestion}
                schemaDraft={schemaDrafts.get(toFieldKey(field)) ?? null}
                ticks={outcome === null ? (lists.ticks.get(toFieldKey(field)) ?? null) : null}
                onTick={(item, isOn) => {
                  lists.update(toFieldKey(field), item, isOn);
                  props.onBusy?.(question, isEditing || isRejecting || !isOn || lists.offCount > 1);
                }}
                onSchemaDraft={(draft) => {
                  setSchemaDrafts(
                    new Map([
                      ...[...schemaDrafts].filter(([key]) => key !== toFieldKey(field)),
                      ...(draft === null ? [] : [[toFieldKey(field), draft] as const]),
                    ]),
                  );
                }}
                onDraft={(value) => {
                  setDrafts(new Map(drafts).set(toFieldKey(field), value));
                  props.onBusy?.(question, true);
                }}
              />
            )}
          />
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
          {outcome === null && isErasing ? (
            <p className={meta}>{BACKUPS_KEEP_FORGOTTEN_TEXT}</p>
          ) : null}
        </>
      ) : null}
      {outcome === null ? null : (
        <CardOutcomeText actionID={question.actionID} outcome={outcome} questionID={question.id} />
      )}
      {ruleError === null ? null : <p role="alert">{ruleError}</p>}
      {ruleParts === null || savedRule === null ? null : <ruleParts.RuleAdded saved={savedRule} />}
      {question.operation === ruleParts?.grantOperation ? (
        <GrantUndoPart
          actionID={question.actionID}
          GrantUndo={ruleParts.GrantUndo}
          outcome={outcome}
        />
      ) : null}
      {followed.isFailed ? (
        <p role="alert">
          nixie could not check what your change does, so you can&apos;t approve it yet. Change it
          again, or cancel the edit.
        </p>
      ) : null}
      {outcome === null &&
      (answer.data?.kind === 'not-run' || answer.data?.kind === 'invalid-edit') ? (
        <p role="status">{formatAnswer(answer.data, answer.variables?.choice ?? '')}</p>
      ) : null}
      {outcome === null && answer.isError ? (
        <p role="alert">{describeRequestError(answer.error)}</p>
      ) : null}
      {outcome === null ? <OfferWarnings warnings={offered?.warnings ?? []} /> : null}
      {props.outcome === null && isWhole && isRejecting ? (
        <div className={controls}>
          {noteField}
          <button
            disabled={areChoicesOff}
            name="reject"
            onClick={() => {
              answer.mutate({ choice: 'reject' });
            }}
            type="button"
          >
            {rejectLabel}
          </button>
          <button
            disabled={answer.isPending}
            onClick={() => {
              setRejecting(false);
              props.onBusy?.(question, isEditing || hasTicksOff);
            }}
            type="button"
          >
            Keep it
          </button>
        </div>
      ) : null}
      {props.outcome === null && isWhole && !isRejecting ? (
        <div className={controls}>
          {choices.map((choice) => (
            <button
              disabled={areChoicesOff || (choice.choice === 'approve' && isUnsendable)}
              key={choice.choice}
              name={choice.choice}
              onClick={() => {
                if (choice.choice === 'reject' && !isSuggestion) {
                  setRejecting(true);
                  props.onBusy?.(question, true);
                } else {
                  answer.mutate({ choice: choice.choice });
                }
              }}
              type="button"
            >
              {pickChoiceLabel(choice, description, isSuggestion)}
            </button>
          ))}
          <OfferButtons
            isDisabled={areChoicesOff || isUnsendable}
            offers={offered?.offers ?? []}
            onBusy={(isBusy) => {
              props.onBusy?.(question, isBusy || isEditing || hasTicksOff);
            }}
            onDone={() => {
              answer.mutate({ choice: 'approve' });
            }}
            question={question}
          />
          {fields.some((field) => 'value' in field && isEditableField(field)) ? (
            <button
              disabled={isCatchingUp || answer.isPending}
              name="edit"
              onClick={() => {
                setEditing(!isEditing);
                setSchemaDrafts(new Map());
                props.onBusy?.(question, !isEditing || hasTicksOff);

                setDrafts(
                  new Map(
                    [...drafts].filter(([key]) =>
                      fields.some((field) => toFieldKey(field) === key && !('value' in field)),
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
            .filter((choice) => choice.choice === 'later' && isPutOffOffered)
            .map((choice) => (
              <QuestionLaterMenu
                deadlineMs={question.expiry?.source === 'operation' ? question.expiry.atMs : null}
                isDisabled={areChoicesOff}
                key={choice.choice}
                label={choice.label}
                onLater={(untilMs) => {
                  answer.mutate({ choice: 'later', laterUntilMs: untilMs });
                }}
              >
                {noteField}
              </QuestionLaterMenu>
            ))}
          {offer === null ? null : (
            <PermissionOffer
              isDisabled={areChoicesOff}
              onAllow={() => {
                answer.mutate({ choice: 'approve', offer });
              }}
              words={offer.words}
            />
          )}
        </div>
      ) : null}
      <PressWait press={answerPress} />
      <PressWait press={rulePress} />
    </section>
  );
}
