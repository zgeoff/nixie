import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { LockSetupNotice } from '../lock/lock-setup-notice';
import type { RuleDraft } from '../rule/rule-draft';
import { toRuleDraft } from '../rule/rule-draft';
import { RuleSentence } from '../rule/rule-sentence';
import { css } from '../styled-system/css';
import type { ApprovalRead } from '../types';
import type { StartTimer } from '../utils/start-platform-timer';
import { useNixieClient } from '../utils/use-nixie-client';
import { ApprovalBounds } from './approval-bounds';
import { ApprovalChanges } from './approval-changes';
import { ApprovalCode } from './approval-code';
import { ApprovalControls } from './approval-controls';
import { ApprovalImages } from './approval-images';
import { ApprovalMailEditor } from './approval-mail-editor';
import { ApprovalMailHTML } from './approval-mail-html';
import { ApprovalPackage } from './approval-package';
import { ApprovalRuleEditor } from './approval-rule-editor';
import { ApprovalRuleNotice } from './approval-rule-notice';
import { ApprovalScreen } from './approval-screen';
import { ApprovalTaskRulesNotice } from './approval-task-rules-notice';
import { buildApprovalChanges } from './build-approval-changes';
import type { DeferSettings } from './build-defer-times';
import { formatApprovalCause } from './format-approval-cause';
import { formatApprovalState } from './format-approval-state';
import { formatLapsesIn } from './format-lapses-in';
import { formatRefusalReason } from './format-refusal-reason';
import { pickMailEdit } from './pick-mail-edit';
import type { MailDraft } from './types';
import type { ApprovalOutcome } from './use-approval-answer';
import { useApprovalAnswer } from './use-approval-answer';
import { useCardSeen } from './use-card-seen';

export interface ApprovalCardProps {
  readonly item: ApprovalRead;
  readonly isInDigest?: boolean;
  readonly defer: DeferSettings;

  // asks the parent to read the row again, after an answer or a refusal
  readonly onRefresh: () => void;

  // called once an Always allow added its rule, so a parent keeps the card's notice on screen
  readonly onRuleAdded?: () => void;

  // runs the 2 seconds a card stays on screen before nixie counts it as seen
  readonly startTimer?: StartTimer;
}

const frames = {
  routine: css({ borderWidth: '1px' }),
  always_ask: css({ borderColor: 'borderStrong', borderWidth: '2px' }),
  lifting: css({ borderColor: 'text', borderWidth: '3px' }),
} as const;

const frameLabels = {
  routine: 'Routine proposal',
  always_ask: 'Always-ask proposal',
  lifting: 'Lifting proposal',
} as const;

const marker = css({
  alignSelf: 'flex-start',
  backgroundColor: 'text',
  borderRadius: 'sm',
  color: 'canvas',
  fontSize: 'sm',
  fontWeight: 'semibold',
  paddingBlock: '1',
  paddingInline: '2',
});

const meta = css({ color: 'textMuted', fontSize: 'sm' });

const stack = css({
  backgroundColor: 'canvas',
  borderRadius: 'lg',
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  lineHeight: 'normal',
  minWidth: '0',
  overflowWrap: 'anywhere',
  padding: { base: '3', sm: '4' },
  '& :is(button, summary, a, input, textarea):focus-visible': {
    outline: '2px solid',
    outlineColor: 'link',
    outlineOffset: '2px',
  },
  '& summary': { cursor: 'pointer' },
});

const context = css({
  alignItems: 'baseline',
  color: 'textMuted',
  display: 'flex',
  flexWrap: 'wrap',
  fontSize: 'sm',
  gap: '2',
  justifyContent: 'space-between',
  '& ol': { borderInlineStartWidth: '2px', marginTop: '2', paddingInlineStart: '3' },
  '& summary': { paddingBlock: '1' },
});

// One proposal as a card. The text and the state come from the row and its answer results, never
// from a model's reply. A card keeps the body it first showed, so a change under it shows as a
// before and after, and the next answer goes against what the host holds now.
export function ApprovalCard(props: ApprovalCardProps): ReactNode {
  const nixie = useNixieClient();
  const item = props.item;
  const proposal = item.proposal;
  const body = item.body;
  const [shown] = useState(item);
  const [outcome, setOutcome] = useState<ApprovalOutcome | null>(null);
  const [ruleID, setRuleID] = useState<string | null>(null);
  const [mailDraft, setMailDraft] = useState<MailDraft | null>(null);
  const [ruleDraft, setRuleDraft] = useState<RuleDraft | null>(null);
  const [hasSeenBounds, setSeenBounds] = useState(false);
  const isOpen = proposal.state === 'pending' || proposal.state === 'deferred';

  const seenRef = useCardSeen({
    proposalID: proposal.proposalID,
    isOpen,
    ...(props.startTimer === undefined ? {} : { startTimer: props.startTimer }),
  });

  const answerer = useApprovalAnswer({
    passkeyChoices: item.passkeyChoices,
    isFreshTap: item.isFreshTap,
    onOutcome: (next) => {
      setOutcome(next);

      if (next.status === 'answered' && next.result.state === 'approved' && next.result.rule) {
        setRuleID(next.result.rule.id);
        props.onRuleAdded?.();
      }

      props.onRefresh();
    },
  });

  const isChanged =
    shown.proposal.actionHash !== proposal.actionHash ||
    shown.proposal.ruleHash !== proposal.ruleHash;

  const changes =
    isChanged && shown.body !== null && body !== null ? buildApprovalChanges(shown.body, body) : [];

  const state = formatApprovalState(item);

  const isTaskRulesApproved =
    proposal.cause === 'task_rules' &&
    (proposal.state === 'approved' ||
      (outcome?.status === 'answered' && outcome.result.state === 'approved'));

  const isLifting = proposal.riskClass === 'lifting';
  const proposedRule = proposal.cause === 'proposed_rule' ? body?.rule : undefined;
  const mailEdit = body?.mailEdit;
  const editedMail = mailDraft === null || body === null ? null : pickMailEdit(body, mailDraft);
  const isDroppingHTML = body?.html !== undefined && editedMail?.text !== undefined;

  return (
    <section
      aria-label={frameLabels[proposal.riskClass]}
      className={`${frames[proposal.riskClass]} ${stack}`}
      ref={seenRef}
    >
      {proposal.riskClass === 'always_ask' ? <p className={marker}>Always asks</p> : null}
      {isLifting ? <p className={marker}>Lifts the always-ask set</p> : null}
      {body === null ? (
        <p>The details of this proposal are gone, so it cannot be shown.</p>
      ) : (
        <>
          <div>
            {props.isInDigest === true ? null : (
              <p
                className={css({
                  fontSize: 'lg',
                  fontWeight: 'semibold',
                  lineHeight: 'snug',
                  marginBottom: '1',
                })}
              >
                {proposal.kind === 'internal_change' ? (
                  <RuleSentence sentence={body.sentence} />
                ) : (
                  body.sentence
                )}
              </p>
            )}
            <p className={meta}>{formatApprovalCause({ proposal })}</p>
          </div>
          {isLifting && !hasSeenBounds && isOpen ? (
            <button
              className={css({
                borderColor: 'borderStrong',
                borderRadius: 'md',
                borderWidth: '1px',
                cursor: 'pointer',
                minHeight: '11',
                padding: '2',
              })}
              onClick={() => {
                setSeenBounds(true);
              }}
              type="button"
            >
              Show the rule's bounds
            </button>
          ) : (
            <ApprovalBounds body={mailDraft === null ? body : omitMailFields(body)} />
          )}
          {mailEdit === undefined || mailDraft === null ? null : (
            <ApprovalMailEditor
              draft={mailDraft}
              hasSubject={mailEdit.subject}
              isDroppingHTML={isDroppingHTML}
              onDraft={setMailDraft}
            />
          )}
          {body.html === undefined || isDroppingHTML ? null : <ApprovalMailHTML html={body.html} />}
          {body.images === undefined || body.images.length === 0 ? null : (
            <ApprovalImages imageIDs={body.images} />
          )}
          {body.package === undefined ? null : <ApprovalPackage package={body.package} />}
          {body.code === undefined ? null : <ApprovalCode code={body.code} />}
          {body.screen === undefined ? null : <ApprovalScreen screen={body.screen} />}
        </>
      )}
      <div className={context}>
        {item.chain.length < 2 && item.chain[0]?.kind !== 'message' ? (
          item.task?.name
        ) : (
          <details>
            <summary>{item.task?.name ?? 'How this came about'}</summary>
            <ol aria-label="How this came about">
              {item.chain.map((step) => (
                <li key={step.id}>{formatChainStep(step)}</li>
              ))}
            </ol>
          </details>
        )}
        {isOpen ? <p>{formatLapsesIn(proposal.lapsesAt, new Date(nixie.clock.now()))}</p> : null}
      </div>
      {state === null ? null : <p role="status">{state}</p>}
      {changes.length === 0 && !isChanged ? null : <ApprovalChanges changes={changes} />}
      {ruleDraft === null ? null : (
        <ApprovalRuleEditor
          draft={ruleDraft}
          item={item}
          onDraft={setRuleDraft}
          onEdited={() => {
            setRuleDraft(null);

            props.onRefresh();
          }}
        />
      )}
      <OutcomeLine isFailed={answerer.isFailed} outcome={outcome} />
      {isOpen && body !== null ? (
        <ApprovalControls
          answerer={answerer}
          defer={props.defer}
          editedMail={editedMail}
          isApprovable={!isLifting || hasSeenBounds}
          isEditable={proposedRule !== undefined || mailEdit !== undefined}
          isEditing={ruleDraft !== null || mailDraft !== null}
          isRuleProposal={proposal.cause === 'proposed_rule'}
          item={item}
          onEditToggle={() => {
            if (mailEdit !== undefined) {
              const original = {
                subject: body?.fields['subject'] ?? '',
                text: body?.fields['text'] ?? '',
              };

              const next = mailDraft === null ? original : null;

              setMailDraft(next);

              return;
            }

            if (proposedRule !== undefined) {
              const nextRule = ruleDraft === null ? toRuleDraft(proposedRule) : null;

              setRuleDraft(nextRule);
            }
          }}
        />
      ) : null}
      {ruleID === null ? null : <ApprovalRuleNotice ruleID={ruleID} />}
      {isTaskRulesApproved ? <ApprovalTaskRulesNotice proposalID={proposal.proposalID} /> : null}
    </section>
  );
}

// The subject and the text show in the editor while the user edits the mail.
function omitMailFields(
  body: NonNullable<ApprovalRead['body']>,
): NonNullable<ApprovalRead['body']> {
  const { subject: _subject, text: _text, ...rest } = body.fields;

  return { ...body, fields: rest };
}

function formatChainStep(step: ApprovalRead['chain'][number]): string {
  return `${step.label} ${step.id}: ${step.name}`;
}

interface OutcomeLineProps {
  readonly outcome: ApprovalOutcome | null;
  readonly isFailed: boolean;
}

function OutcomeLine(props: OutcomeLineProps): ReactNode {
  if (props.isFailed) {
    return <p role="alert">The answer did not finish. Answer again to retry it.</p>;
  }

  const outcome = props.outcome;

  if (outcome?.status === 'closed') {
    return <p role="alert">This proposal was answered, withdrawn or lapsed, so nothing changed.</p>;
  }

  if (outcome?.status === 'no_passkey') {
    return (
      <p role="alert">
        No passkey is set up, so nothing changed. <Link to="/passkeys">Add a passkey</Link>, or run
        nixie passkey-code on the host for a one-time code.
      </p>
    );
  }

  if (outcome?.status === 'lock_copy') {
    return <LockSetupNotice credentialID={outcome.credentialID} reason={outcome.reason} />;
  }

  if (outcome?.status === 'passkey_failed') {
    return <p role="alert">The passkey check did not pass, so nothing changed. Try again.</p>;
  }

  if (outcome?.status === 'refused') {
    return <p role="alert">{formatRefusalReason(outcome.reason)}</p>;
  }

  return null;
}
