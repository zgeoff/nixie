import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { isDraftAgent, toggleDraftAgent } from './toggle-draft-agent.ts';
import type { AgentChoice, CheckDraft, RuleDraft } from './types.ts';

export interface RuleFormProps {
  // names the group, so a page with several forms names each
  readonly label: string;
  readonly draft: RuleDraft;
  readonly onDraft: (draft: RuleDraft) => void;

  // The zone that the end is read in.
  readonly zone: string;

  // the agents that the rule can be for
  readonly agents: readonly AgentChoice[];

  // A rule of a mandate always allows, and takes its name and its end from the mandate.
  readonly isInMandate?: boolean;
  readonly isDisabled?: boolean;
}

const form = css({
  borderWidth: '0',
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  minWidth: '0',
});

const field = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr)',
  textStyle: 'noteStrong',
  gap: '6px',
  minWidth: '0',
  paddingBlock: '4px',
});

const box = css({
  backgroundColor: 'canvas',
  borderColor: 'border.slip',
  borderRadius: 'panelField',
  borderWidth: 'thin',
  textStyle: 'field',
  color: 'text',
  maxWidth: 'full',
  minWidth: '0',
  paddingBlock: '10px',
  paddingInline: '12px',
  width: 'full',
});

const code = css({ fontFamily: 'mono', fontSize: 'xs' });

const checkRow = css({
  alignItems: 'start',
  display: 'grid',
  gap: '2',
  gridTemplateColumns: {
    base: 'minmax(0, 1fr)',
    lg: 'minmax(0, 2fr) minmax(0, 2fr) minmax(0, 3fr) auto',
  },
  padding: '12px',
  backgroundColor: 'bg.slip',
  borderRadius: 'panelField',
});

const RULINGS = [
  ['allow', 'Allow it'],
  ['ask', 'Ask me first'],
  ['deny', 'Refuse it'],
] as const;

const TESTS = [
  ['eq', 'is'],
  ['in', 'is one of'],
  ['matches', 'matches'],
  ['first-words', 'starts with the words'],
  ['left-out', 'is left out'],
  ['lt', 'is below'],
  ['gt', 'is above'],
] as const;

// The fields of one rule. What has no input here rides along as JSON, so saving never drops a field.
export function RuleForm(props: RuleFormProps): ReactNode {
  const draft = props.draft;
  const isInMandate = props.isInMandate === true;

  const setCheck = (index: number, next: CheckDraft | null): void => {
    props.onDraft({
      ...draft,
      checks: draft.checks.flatMap((check, at) => {
        const kept = at === index ? next : check;

        return kept === null ? [] : [kept];
      }),
    });
  };

  return (
    <fieldset aria-label={props.label} className={form} disabled={props.isDisabled === true}>
      {isInMandate ? null : (
        <>
          <label className={field}>
            Name
            <input
              className={box}
              maxLength={120}
              onChange={(event) => {
                props.onDraft({ ...draft, name: event.target.value });
              }}
              value={draft.name}
            />
          </label>
          <label className={field}>
            What nixie does
            <select
              className={box}
              onChange={(event) => {
                const picked = RULINGS.find(([ruling]) => ruling === event.target.value);

                props.onDraft({ ...draft, ruling: picked?.[0] ?? draft.ruling });
              }}
              value={draft.ruling}
            >
              {RULINGS.map(([ruling, words]) => (
                <option key={ruling} value={ruling}>
                  {words}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {props.agents.length === 0 ? null : (
        <fieldset
          className={css({
            display: 'flex',
            flexWrap: 'wrap',
            gap: '16px',
            minWidth: '0',
            paddingBlock: '8px',
            '& label': { minHeight: '44px' },
          })}
        >
          <legend className={field}>Agents, or any caller when none is ticked</legend>
          {props.agents.map((agent) => (
            <label className={pageStyles.check} key={agent.agentID}>
              <input
                checked={isDraftAgent(draft, agent)}
                onChange={(event) => {
                  props.onDraft(toggleDraftAgent(draft, agent, event.target.checked));
                }}
                type="checkbox"
              />
              {agent.name}
            </label>
          ))}
        </fieldset>
      )}
      <label className={field}>
        Actions, one a line, such as mail.send or mail.*
        <textarea
          className={box}
          onChange={(event) => {
            props.onDraft({ ...draft, effects: event.target.value });
          }}
          rows={2}
          value={draft.effects}
        />
      </label>
      <label className={field}>
        Places, one a line, such as address sam@shop.example, or nowhere
        <textarea
          className={box}
          onChange={(event) => {
            props.onDraft({ ...draft, places: event.target.value });
          }}
          rows={2}
          value={draft.places}
        />
      </label>
      <label className={field}>
        Part of, one per line. Enter a type such as threads.thread, or a type followed by an ID.
        <textarea
          className={box}
          onChange={(event) => {
            props.onDraft({ ...draft, partOf: event.target.value });
          }}
          rows={2}
          value={draft.partOf}
        />
      </label>
      <label className={field}>
        Price at most, in dollars
        <input
          className={box}
          inputMode="decimal"
          onChange={(event) => {
            props.onDraft({ ...draft, price: event.target.value });
          }}
          value={draft.price}
        />
      </label>
      {isInMandate ? null : (
        <label className={field}>
          Ends ({props.zone}), or never when empty
          <input
            className={box}
            onChange={(event) => {
              props.onDraft({ ...draft, ends: event.target.value });
            }}
            type="datetime-local"
            value={draft.ends}
          />
        </label>
      )}
      <fieldset className={form}>
        <legend className={field}>Checks on what the action is given</legend>
        {draft.checks.map((check, index) => (
          <div
            aria-label={`Check ${String(index + 1)}`}
            className={checkRow}
            key={index}
            role="group"
          >
            <input
              aria-label={`Check ${String(index + 1)} argument`}
              className={box}
              onChange={(event) => {
                setCheck(index, { ...check, arg: event.target.value });
              }}
              placeholder="to.address"
              value={check.arg}
            />
            <select
              aria-label={`Check ${String(index + 1)} test`}
              className={box}
              onChange={(event) => {
                const picked = TESTS.find(([op]) => op === event.target.value);

                setCheck(index, { ...check, op: picked?.[0] ?? check.op });
              }}
              value={check.op}
            >
              {TESTS.map(([op, words]) => (
                <option key={op} value={op}>
                  {words}
                </option>
              ))}
            </select>
            {check.op === 'left-out' ? (
              <span />
            ) : (
              <textarea
                aria-label={`Check ${String(index + 1)} value`}
                className={box}
                onChange={(event) => {
                  setCheck(index, { ...check, value: event.target.value });
                }}
                placeholder={check.op === 'in' ? 'one a line' : ''}
                rows={check.op === 'in' ? 3 : 1}
                value={check.value}
              />
            )}
            <button
              aria-label={`Remove check ${String(index + 1)}`}
              className={pageStyles.button}
              onClick={() => {
                setCheck(index, null);
              }}
              type="button"
            >
              Remove check
            </button>
          </div>
        ))}
        <button
          className={pageStyles.button}
          onClick={() => {
            props.onDraft({
              ...draft,
              checks: [...draft.checks, { arg: '', op: 'eq', value: '' }],
            });
          }}
          type="button"
        >
          Add a check
        </button>
      </fieldset>
      <label className={field}>
        Note, in your own words. A condition needs one
        <textarea
          className={box}
          onChange={(event) => {
            props.onDraft({ ...draft, note: event.target.value });
          }}
          rows={2}
          value={draft.note}
        />
      </label>
      <label className={field}>
        Everything else, as a JSON object, such as an exception or a condition
        <textarea
          className={`${box} ${code}`}
          onChange={(event) => {
            props.onDraft({ ...draft, rest: event.target.value });
          }}
          rows={draft.rest === '' ? 2 : 8}
          spellCheck={false}
          value={draft.rest}
        />
      </label>
    </fieldset>
  );
}
