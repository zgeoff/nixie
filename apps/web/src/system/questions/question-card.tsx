import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../act/build-operation-query.ts';
import { PressWait } from '../act/press-wait.tsx';
import { runForValue } from '../act/run-for-value.ts';
import { usePress } from '../act/use-press.ts';
import { ApprovalCard } from '../design/approval-card/approval-card.tsx';
import { Pressable } from '../design/pressable/pressable.tsx';
import { TextAction } from '../design/text-action/text-action.tsx';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { BACKUPS_KEEP_FORGOTTEN_TEXT } from '../forget/constants.ts';
import { useCatchingUp } from '../live/use-catching-up.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { pickField } from '../utils/pick-field.ts';
import type { GivenAnswer } from './build-answer-input.ts';
import { buildAnswerInput } from './build-answer-input.ts';
import { CardFieldList } from './card-field-list.tsx';
import { CardIntro } from './card-intro.tsx';
import { CardLine } from './card-line.tsx';
import type { CardFold } from './card-line.tsx';
import { CardOutcomeText } from './card-outcome-text.tsx';
import { collectAnsweredDrafts } from './collect-answered-drafts.ts';
import { collectDescriptionChanges } from './collect-description-changes.ts';
import { collectEdits } from './collect-edits.ts';
import type { SchemaDraft } from './collect-edits.ts';
import { DescriptionChanges } from './description-changes.tsx';
import type { RuleOffer, SavedRule } from './find-rule-offer.ts';
import { findRuleOffer } from './find-rule-offer.ts';
import { formatAnswer } from './format-answer.ts';
import { formatRuleFailure } from './format-rule-failure.ts';
import { hasClearingEdit } from './has-clearing-edit.ts';
import { isApprovedOutcome } from './is-approved-outcome.ts';
import { isEditableField } from './is-editable-field.ts';
import { isSettledAnswer } from './is-settled-answer.ts';
import { isTapWait } from './is-tap-wait.ts';
import { NoteField } from './note-field.tsx';
import { OfferButtons } from './offer-buttons.tsx';
import { OfferWarnings } from './offer-warnings.tsx';
import { openApprovedSignIn } from './open-approved-sign-in.ts';
import { PermissionOffer } from './permission-offer.tsx';
import { pickAnsweredField } from './pick-answered-field.ts';
import { pickChoiceLabel } from './pick-choice-label.ts';
import { pickDrawingVersion } from './pick-drawing-version.ts';
import { pickFieldDraft } from './pick-field-draft.ts';
import type { CardOutcome, PageAnswer } from './pick-question-cards.ts';
import { ProgramPart } from './program-part.tsx';
import { QuestionField } from './question-field.tsx';
import { QuestionLaterMenu } from './question-later-menu.tsx';
import { RejectQuestion } from './reject-question.tsx';
import { toFieldKey } from './to-field-key.ts';
import type { Question } from './types.ts';
import { useCardNames } from './use-card-names.ts';
import { useCardOffers } from './use-card-offers.ts';
import { useCardSeen } from './use-card-seen.ts';
import { useFollowedFields } from './use-followed-fields.ts';
import { useForgottenCard } from './use-forgotten-card.ts';
import { useHeldHeight } from './use-held-height.ts';
import { useListTicks } from './use-list-ticks.ts';
import { useQuestionDrawing } from './use-question-drawing.ts';
import { useRuleCardParts } from './use-rule-card-parts.ts';

export interface QuestionCardProps {
  readonly question: Question;
  readonly isReadFailed?: boolean;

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

const title = css({ textStyle: 'openedTitle' });
const meta = css({ color: 'text.muted', textStyle: 'note' });

const changed = css({
  backgroundColor: 'bg.raised',
  borderRadius: 'panelField',
  textStyle: 'noteStrong',
  padding: '3',

  // clear of the screen's edge, where a part of a pixel would be cut off
  scrollMargin: '2',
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
  const [customTime, setCustomTime] = useState<string | null>(null);

  const laterChoice =
    question.description.kind === 'drawn'
      ? question.choices.find((choice) => choice.choice === 'later')
      : undefined;

  const isDeferring = customTime !== null && laterChoice !== undefined;
  const [note, setNote] = useState('');
  const [ruleError, setRuleError] = useState<string | null>(null);
  const [savedRule, setSavedRule] = useState<SavedRule | null>(null);

  // what the card said as it first showed, to set beside a new drawing
  const [first] = useState(question);
  const version = pickDrawingVersion(question);
  const drawing = useQuestionDrawing(forgotten.kept, forgotten.isForgotten);
  const drawn = drawing.value;
  const fields = drawn?.fields ?? [];
  const isWhole = props.fold === undefined || props.fold.isOpen;

  const lists = useListTicks({
    question,
    fields,
    isReading: props.outcome === null && isWhole && answerPress.state === 'idle',
  });

  const hasTicksOff = lists.offCount > 0;
  const edits = [...collectEdits(fields, drafts, schemaDrafts), ...lists.edits];
  const outcomeEdits = props.outcome === null || isApprovedOutcome(props.outcome) ? edits : [];
  const followed = useFollowedFields({ question, fields, edits: outcomeEdits });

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

  const showsSignInCode = modules.some(
    (module) => module.signInCodeOperations?.some((name) => name === question.operation) === true,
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

      return given.choice === 'approve' ? openApprovedSignIn(modules, question, result) : result;
    },
    onSuccess: (result, given) => {
      props.onSettled(question, { kind: 'answered', answer: result, choice: given.choice });
    },
    onError: () => {
      props.onSettled(question, { kind: 'failed' });
    },
    onSettled: (result) => {
      const isSettled = result !== undefined && isSettledAnswer(result);

      if (isSettled) {
        setCustomTime(null);
      }

      props.onBusy?.(
        question,
        !isSettled && (isEditing || isRejecting || isDeferring || hasTicksOff),
      );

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
    drawing.isLoading ||
    !props.areNamesSettled ||
    props.isRedrawDue === true ||
    props.isBeingAnswered === true;

  const isApproved = isApprovedOutcome(outcome);

  // The card shows what you wrote until an answer of yours approves nothing, so the HTML never stands
  // beside words that would take it out.
  const areEditsShown = outcome?.kind !== 'answered' || isApproved;
  const isHTMLCleared = areEditsShown && hasClearingEdit(fields, edits);

  // Whether an answer to this card can change the action. Sending again after a lost answer can't.
  const takesEdits = question.choices.some((choice) => choice.takesEdits === true);
  const answeredDrafts = collectAnsweredDrafts(lists.answered, drafts, schemaDrafts);

  const shownFields =
    outcome?.kind === 'answered'
      ? followed.fields.map((field) => pickAnsweredField(field, answeredDrafts, isApproved))
      : followed.fields;

  const description = drawn === null ? null : { ...drawn, fields: shownFields };

  const presentation = modules.find(
    (module) => module.approval?.operation === question.operation,
  )?.approval;

  const recorded = fields.find((field) => field.label === presentation?.label);

  const original =
    recorded !== undefined && 'value' in recorded && recorded.edit === undefined
      ? recorded
      : undefined;

  const preview =
    description === null || isWhole ? null : presentation?.preview(description.fields);

  const sentence = preview ?? description?.sentence ?? question.operation;
  const hasChanged = isStale || pickDrawingVersion(first) !== version;

  const changes =
    first.description.kind !== 'drawn' || drawn === null
      ? []
      : collectDescriptionChanges(first.description.value, drawn);

  // A rule that nixie suggests asks for nothing, so leaving it is one press with nothing to say.
  const isSuggestion = question.operation === ruleParts?.suggestOperation;
  const hasDetails = question.description.kind === 'drawn';

  // Rejecting is the only answer to an action whose details are gone.
  const choices = question.choices.filter(
    (choice) => choice.choice !== 'later' && (hasDetails || choice.choice === 'reject'),
  );

  const rejectLabel =
    question.choices.find((choice) => choice.choice === 'reject')?.label ?? 'Reject';

  const canCancelHeld =
    outcome?.kind === 'answered' &&
    outcome.choice === 'approve' &&
    outcome.answer.kind === 'held' &&
    choices.some((choice) => choice.choice === 'reject');

  const noteField = <NoteField note={note} onNote={setNote} />;

  // Keep the draft mounted without showing a cached question that an erase may have changed.
  if (isCatchingUp && props.isReadFailed === true) {
    return null;
  }

  const showChoices = props.outcome === null && isWhole && !isRejecting;
  const approval = choices.find((choice) => choice.choice === 'approve');

  const takes =
    question.reason.kind === 'ruling'
      ? pickField(question.reason.reason.detail, 'answerTakes')
      : null;

  const needsTap = isTapWait(question) || takes === 'every-time' || takes === 'recent';

  const secondary = showChoices ? (
    <>
      {takesEdits && fields.some((field) => 'value' in field && isEditableField(field)) ? (
        <TextAction
          size="quiet"
          disabled={
            isCatchingUp || answer.isPending || isDeferring || props.isBeingAnswered === true
          }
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
        >
          {isEditing ? 'Cancel edit' : 'Edit'}
        </TextAction>
      ) : null}
      {laterChoice === undefined ? null : (
        <QuestionLaterMenu
          custom={customTime}
          onCustom={(time) => {
            setCustomTime(time);
            props.onBusy?.(question, time !== null || isEditing || hasTicksOff);
          }}
          deadlineMs={question.expiry?.source === 'operation' ? question.expiry.atMs : null}
          isDisabled={areChoicesOff}
          label={laterChoice.label}
          onLater={(untilMs) => {
            answer.mutate({ choice: 'later', laterUntilMs: untilMs });
          }}
        >
          {noteField}
        </QuestionLaterMenu>
      )}

      {choices
        .filter((choice) => choice.choice !== 'approve')
        .map((choice) => (
          <TextAction
            data-choice
            size="quiet"
            disabled={areChoicesOff || isDeferring}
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
          >
            {pickChoiceLabel(choice, description, isSuggestion)}
          </TextAction>
        ))}
    </>
  ) : null;

  return (
    <ApprovalCard
      aria-label={`Question ${question.operation}`}
      expanded={isWhole}
      waiting={outcome === null}
      needsTap={needsTap}
      secondary={secondary}
      primary={
        showChoices && approval !== undefined ? (
          <Pressable
            data-choice
            size="medium"
            kind={needsTap ? 'pink' : 'sky'}
            label={pickChoiceLabel(approval, description, isSuggestion)}
            disabled={areChoicesOff || isDeferring || isUnsendable}
            name={approval.choice}
            onClick={() => {
              answer.mutate({ choice: approval.choice });
            }}
            type="button"
          />
        ) : null
      }
      ref={cardRef}
    >
      {props.fold === undefined ? null : (
        <CardLine
          asker={names.asker}
          fold={props.fold}
          isPutOff={props.isPutOff === true}
          isWaiting={outcome === null}
          question={question}
          sentence={sentence}
        />
      )}
      {outcome === null && isWhole && hasChanged && !isCatchingUp ? (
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
            original={original}
            question={forgotten.kept}
          />
          <CardFieldList
            fields={description?.fields ?? []}
            isHidden={(field) => isHTMLCleared && 'html' in field}
            renderField={(field) =>
              presentation !== undefined && original !== undefined && field === original ? (
                <presentation.Field
                  field={original.value}
                  actorID={question.actorID}
                  actionID={question.actionID}
                />
              ) : (
                <QuestionField
                  actionID={question.actionID}
                  draft={
                    outcome?.kind === 'answered' ? null : pickFieldDraft(field, drafts, isEditing)
                  }
                  field={field}
                  isEditing={isEditing && outcome === null}
                  isReadOnly={
                    props.outcome !== null || answer.isPending || props.isBeingAnswered === true
                  }
                  isRule={isSuggestion}
                  schemaDraft={schemaDrafts.get(toFieldKey(field)) ?? null}
                  ticks={outcome === null ? (lists.ticks.get(toFieldKey(field)) ?? null) : null}
                  onTick={(item, isOn) => {
                    lists.update(toFieldKey(field), item, isOn);

                    props.onBusy?.(
                      question,
                      isEditing || isRejecting || isDeferring || !isOn || lists.offCount > 1,
                    );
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
              )
            }
          />
          {isProgram ? <ProgramPart actionID={question.actionID} /> : null}
          {outcome === null && isErasing ? (
            <p className={meta}>{BACKUPS_KEEP_FORGOTTEN_TEXT}</p>
          ) : null}
        </>
      ) : null}
      {outcome === null ? null : (
        <CardOutcomeText
          actionID={question.actionID}
          isForgotten={forgotten.isForgotten}
          outcome={outcome}
          questionID={question.id}
          showsSignInCode={showsSignInCode}
        />
      )}
      {ruleError === null ? null : <p role="alert">{ruleError}</p>}
      {ruleParts === null || savedRule === null ? null : <ruleParts.RuleAdded saved={savedRule} />}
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
      {(outcome === null || canCancelHeld) && answer.isError ? (
        <p role="alert">{describeRequestError(answer.error)}</p>
      ) : null}
      {outcome === null ? <OfferWarnings warnings={offered?.warnings ?? []} /> : null}
      {isWhole && (props.outcome === null || canCancelHeld) ? (
        <RejectQuestion
          canCancelHeld={canCancelHeld}
          disabled={areChoicesOff}
          isPending={answer.isPending}
          isRejecting={isRejecting}
          label={rejectLabel}
          onAsk={() => {
            setRejecting(true);
          }}
          onConfirm={() => {
            answer.mutate({ choice: 'reject' });
          }}
          onKeep={() => {
            setRejecting(false);
            props.onBusy?.(question, isEditing || hasTicksOff);
          }}
        >
          {noteField}
        </RejectQuestion>
      ) : null}
      {showChoices ? (
        <>
          <OfferButtons
            isDisabled={areChoicesOff || isDeferring || isUnsendable}
            offers={offered?.offers ?? []}
            onBusy={(isBusy) => {
              props.onBusy?.(question, isBusy || isEditing || isDeferring || hasTicksOff);
            }}
            onDone={() => {
              answer.mutate({ choice: 'approve' });
            }}
            question={question}
          />
          {offer === null ? null : (
            <PermissionOffer
              isDisabled={areChoicesOff || isDeferring}
              onAllow={() => {
                answer.mutate({ choice: 'approve', offer });
              }}
              words={offer.words}
            />
          )}
        </>
      ) : null}
      <PressWait press={answerPress} />
      <PressWait press={rulePress} />
    </ApprovalCard>
  );
}
