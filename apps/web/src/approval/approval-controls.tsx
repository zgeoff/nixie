import type { ReactNode } from 'react';
import { useState } from 'react';
import { RuleSentence } from '../rule/rule-sentence';
import { css } from '../styled-system/css';
import type { ApprovalRead } from '../types';
import { ApprovalDeferMenu } from './approval-defer-menu';
import type { DeferSettings } from './build-defer-times';
import type { MailEdit } from './types';
import type { ApprovalAnswerer } from './use-approval-answer';

export interface ApprovalControlsProps {
  readonly item: ApprovalRead;
  readonly answerer: ApprovalAnswerer;
  readonly defer: DeferSettings;

  // false until a lifting proposal's rule bounds are on screen
  readonly isApprovable: boolean;

  // the parts of a mail the user changed, or null
  readonly editedMail: MailEdit | null;

  readonly isEditable: boolean;

  // a proposed rule, whose Decline is Not now and takes no note
  readonly isRuleProposal: boolean;
  readonly isEditing: boolean;
  readonly onEditToggle: () => void;
}

const controls = css({
  alignItems: 'flex-start',
  display: 'flex',
  flexWrap: 'wrap',
  fontSize: 'sm',
  gap: '2',
  lineHeight: 'normal',
  '& button': {
    borderRadius: 'md',
    borderWidth: '1px',
    borderColor: 'borderStrong',
    cursor: 'pointer',
    fontWeight: 'medium',
    maxWidth: '100%',
    minHeight: '11',
    paddingBlock: '2',
    paddingInline: '3',
    _hover: { textDecoration: 'underline' },
    _disabled: { cursor: 'not-allowed', opacity: '0.55', textDecoration: 'none' },
  },
  '& button[name=approve]': {
    backgroundColor: 'link',
    borderColor: 'link',
    color: 'canvas',
    fontWeight: 'semibold',
  },
  '& button[name=defer], & button[name=edit-text]': { borderColor: 'transparent' },
  '& textarea, & input[type=datetime-local]': {
    backgroundColor: 'canvas',
    borderWidth: '1px',
    borderColor: 'borderStrong',
    borderRadius: 'md',
    color: 'text',
    fontSize: 'md',
    maxWidth: '100%',
    padding: '2',
  },
});

const disclosure = css({
  borderTopWidth: '1px',
  flexBasis: '100%',
  marginTop: '1',
  minWidth: '0',
  '& > summary': { cursor: 'pointer', fontWeight: 'medium', paddingTop: '3', minHeight: '11' },
});

const permission = css({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: '2',
  marginTop: '3',
  '& + &': { borderTopWidth: '1px', paddingTop: '3' },
});

const placeList = css({
  border: 'none',
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  margin: '0',
  padding: '0',
});

const field = css({
  flexBasis: '100%',
  display: 'flex',
  flexDirection: 'column',
  fontSize: 'sm',
  gap: '1',
});

export function ApprovalControls(props: ApprovalControlsProps): ReactNode {
  const [note, setNote] = useState<string | null>(null);
  const [unticked, setUnticked] = useState<readonly number[]>([]);
  const item = props.item;
  const proposal = item.proposal;
  const choices = item.choices;
  const isBusy = props.answerer.isPending;
  const base = { proposalID: proposal.proposalID, actionHash: proposal.actionHash };
  const mail = props.editedMail === null ? {} : { mail: props.editedMail };
  const places = item.body?.places;
  const place = item.body?.place;

  const tickedPlaces =
    places === undefined || unticked.length === 0
      ? {}
      : {
          tickedPlaces: places.flatMap((_line, index) => (unticked.includes(index) ? [] : [index])),
        };

  if (note !== null) {
    const trimmed = note.trim();

    return (
      <div aria-label="Decline this proposal" className={controls} role="group">
        <label className={field}>
          Note (optional)
          <textarea
            maxLength={500}
            onChange={(event) => {
              setNote(event.target.value);
            }}
            value={note}
          />
        </label>
        <button
          disabled={isBusy}
          onClick={() => {
            props.answerer.send({
              ...base,
              choice: 'decline',
              ...(trimmed === '' ? {} : { note: trimmed }),
            });
          }}
          type="button"
        >
          Decline
        </button>
        <button
          onClick={() => {
            setNote(null);
          }}
          type="button"
        >
          Keep it
        </button>
      </div>
    );
  }

  const offer = choices.includes('approve') ? place : undefined;
  const ruleSentence = choices.includes('always_allow') ? (item.body?.ruleSentence ?? null) : null;

  return (
    <div className={controls}>
      {places === undefined ? null : (
        <fieldset aria-label="Places to trust" className={placeList}>
          {places.map((line, index) => (
            <label key={line.words}>
              <input
                checked={!unticked.includes(index)}
                onChange={(event) => {
                  const next = event.target.checked
                    ? unticked.filter((entry) => entry !== index)
                    : [...unticked, index];

                  setUnticked(next);
                }}
                type="checkbox"
              />{' '}
              {line.words}, to {line.trust}: {line.why}
            </label>
          ))}
        </fieldset>
      )}
      {choices.includes('approve') ? (
        <button
          disabled={isBusy || !props.isApprovable}
          name="approve"
          onClick={() => {
            props.answerer.send({
              ...base,
              choice: 'approve',
              ...mail,
              ...tickedPlaces,
            });
          }}
          type="button"
        >
          {item.body?.approveLabel ?? 'Approve'}
        </button>
      ) : null}
      {choices.includes('decline') && props.isRuleProposal ? (
        <button
          disabled={isBusy}
          name="decline"
          onClick={() => {
            props.answerer.send({ ...base, choice: 'decline' });
          }}
          type="button"
        >
          Not now
        </button>
      ) : null}
      {choices.includes('decline') && !props.isRuleProposal ? (
        <button
          disabled={isBusy}
          name="decline"
          onClick={() => {
            setNote('');
          }}
          type="button"
        >
          Decline
        </button>
      ) : null}
      {props.isEditable ? (
        <button name="edit-text" onClick={props.onEditToggle} type="button">
          {props.isEditing ? 'Cancel edit' : 'Edit'}
        </button>
      ) : null}
      {choices.includes('defer') ? (
        <ApprovalDeferMenu
          deadlineAt={props.item.proposal.deadlineAt}
          isDisabled={isBusy}
          onDefer={(until, deferNote) => {
            props.answerer.send({
              ...base,
              choice: 'defer',
              deferUntil: until,
              ...(deferNote === null ? {} : { note: deferNote }),
            });
          }}
          settings={props.defer}
        />
      ) : null}
      {offer !== undefined || ruleSentence !== null ? (
        <details aria-label="Remember a permission" className={disclosure}>
          <summary>Remember a permission</summary>
          <p>Saving a permission also approves this request.</p>
          {offer === undefined ? null : (
            <div className={permission}>
              <p>
                Trust applies across tools that use <strong>{offer.words}</strong>.
              </p>
              <p>Read lets nixie view information. Act also lets nixie send it or make changes.</p>
              <div className={css({ display: 'flex', flexWrap: 'wrap', gap: '2' })}>
                <button
                  disabled={isBusy || !props.isApprovable}
                  name="trust-read"
                  onClick={() => {
                    props.answerer.send({
                      ...base,
                      choice: 'approve',
                      ...mail,
                      trust: 'read',
                      placeHash: offer.readHash,
                    });
                  }}
                  type="button"
                >
                  Trust this place to read
                </button>
                <button
                  disabled={isBusy || !props.isApprovable}
                  name="trust-act"
                  onClick={() => {
                    props.answerer.send({
                      ...base,
                      choice: 'approve',
                      ...mail,
                      trust: 'act',
                      placeHash: offer.actHash,
                    });
                  }}
                  type="button"
                >
                  Trust this place to act
                </button>
              </div>
            </div>
          )}
          {ruleSentence === null ? null : (
            <div className={permission}>
              <p>
                <RuleSentence sentence={ruleSentence} />
              </p>
              <button
                disabled={isBusy || !props.isApprovable || props.editedMail !== null}
                name="always_allow"
                onClick={() => {
                  props.answerer.send({
                    ...base,
                    choice: 'always_allow',
                    ...(proposal.ruleHash === null ? {} : { ruleHash: proposal.ruleHash }),
                  });
                }}
                type="button"
              >
                Always allow
              </button>
            </div>
          )}
        </details>
      ) : null}
    </div>
  );
}
