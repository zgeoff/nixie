import { useState } from 'react';
import type { ReactNode } from 'react';
import { css, cx } from '../../../styled-system/css';
import { Disclosure } from '../../../system/design/disclosure/disclosure.tsx';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { TextField } from '../../../system/design/text-field/text-field.tsx';
import { TickBox } from '../../../system/design/tick-box/tick-box.tsx';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { ActionPicker } from './action-picker.tsx';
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
  readonly canBrowseActions?: boolean;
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
  textStyle: 'menuGroup',
  gap: '6px',
  minWidth: '0',
  alignContent: 'start',
});

const pair = css({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%, 15rem),1fr))',
  gap: '16px',
  alignItems: 'start',
});

const decision = css({
  backgroundColor: 'bg.slip',
  borderRadius: 'panel',
  padding: { base: '14px', md: '20px' },
  '& select': { textStyle: 'menuGroup', color: 'text.onBright' },
  '& select option': { color: 'text', backgroundColor: 'bg.raised' },
  '&[data-ruling=allow] select': { backgroundColor: 'bright.sky' },
  '&[data-ruling=ask] select': { backgroundColor: 'bright.pink' },
  '&[data-ruling=deny] select': { backgroundColor: 'bright.blank' },
});

const box = css({
  fontFamily: 'mono',
  fontSize: 'sm',
  minWidth: '0',
  width: 'full',
  resize: 'vertical',
  lineHeight: '1.6',
  fontWeight: 'normal',
});

const group = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr)',
  gap: '14px',
  paddingBlock: '14px',
  borderBlockStartWidth: '1px',
  borderColor: 'border.hairline',
  minWidth: '0',
});

const checks = css({
  display: 'grid',
  gap: '12px',
  gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%, 10rem),1fr))',
  alignItems: 'start',
  minWidth: '0',
});

const checkRow = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr)',
  padding: '14px',
  gap: '12px',
  backgroundColor: 'bg.slip',
  borderRadius: 'panelField',
});

const RULINGS = [
  ['allow', 'Allow it'],
  ['ask', 'Ask me first'],
  ['deny', 'Refuse it'],
] as const;

const impacts = [
  { key: 'changesData', label: 'Data changes', yes: 'Changes data', no: 'Leaves data unchanged' },
  { key: 'undoable', label: 'Reversibility', yes: 'Can be undone', no: 'Cannot be undone' },
  {
    key: 'widensAccess',
    label: 'Access changes',
    yes: 'Widens access',
    no: 'Does not widen access',
  },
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
  const [hasInitialJSON] = useState(draft.rest.trim() !== '');
  const nowhere = draft.places.trim().toLowerCase() === 'nowhere';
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
        <div
          className={props.canBrowseActions === true ? cx(pair, decision) : pair}
          data-ruling={draft.ruling}
        >
          <TextField
            label="Name"
            placeholder="Mail to the shop"
            maxLength={120}
            onChange={(event) => {
              props.onDraft({ ...draft, name: event.target.value });
            }}
            value={draft.name}
          />
          <label className={field}>
            What nixie does
            <select
              className={pageStyles.select}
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
        </div>
      )}
      <div className={group}>
        <h3 className={pageStyles.subheading}>When this applies</h3>
        <p className={pageStyles.muted}>
          {draft.rest.trim() === ''
            ? 'An empty field sets no limit. Without an action pattern, any action can match.'
            : 'Write one entry per line. Advanced settings may contain additional limits.'}
        </p>
        {props.agents.length === 0 ? null : (
          <fieldset
            className={css({
              display: 'flex',
              flexWrap: 'wrap',
              gap: '16px',
              minWidth: '0',
              paddingBlock: '8px',
              '& label': { minHeight: '44px', minWidth: '0', maxWidth: 'full' },
              '& > p': { flexBasis: '100%' },
            })}
          >
            <legend className={field}>Agents</legend>
            <p className={pageStyles.muted}>
              {draft.rest.trim() === ''
                ? 'Leave all unchecked for any caller.'
                : 'Check the JSON below for additional agent IDs.'}
            </p>
            {props.agents.map((agent) => (
              <label className={pageStyles.check} key={agent.agentID}>
                <TickBox
                  label={agent.name}
                  isTicked={isDraftAgent(draft, agent)}
                  onTick={(checked) => {
                    props.onDraft(toggleDraftAgent(draft, agent, checked));
                  }}
                />
                {agent.name}
              </label>
            ))}
          </fieldset>
        )}
        <div className={pageStyles.stack}>
          <div className={pageStyles.rowHeader}>
            <strong>Actions</strong>
            {props.canBrowseActions === true ? (
              <ActionPicker
                effects={draft.effects}
                onChange={(effects) => {
                  props.onDraft({ ...draft, effects });
                }}
              />
            ) : null}
          </div>
          <label className={field}>
            <span className={pageStyles.muted}>Actions and patterns, one per line</span>
            <textarea
              aria-label="Actions, one a line, such as mail.send or mail.*"
              placeholder="One action per line"
              spellCheck={false}
              className={box}
              onChange={(event) => {
                props.onDraft({ ...draft, effects: event.target.value });
              }}
              rows={2}
              value={draft.effects}
            />
            <span className={pageStyles.muted}>
              Use <code>mail.send</code> for one action or <code>mail.*</code> for the whole group.
            </span>
          </label>
        </div>
        <div className={pair}>
          <div className={pageStyles.stack}>
            <label className={field}>
              Places
              <textarea
                aria-label="Places, one a line, such as address sam@shop.example, or nowhere"
                placeholder="address orders@shop.example"
                spellCheck={false}
                className={box}
                onChange={(event) => {
                  props.onDraft({ ...draft, places: event.target.value });
                }}
                rows={2}
                value={draft.places}
              />
              <span className={pageStyles.muted}>
                One place per line. A kind alone covers every place of that kind.
              </span>
            </label>
            <label className={pageStyles.check}>
              <TickBox
                label="No outside destination"
                isTicked={nowhere}
                disabled={!nowhere && draft.places.trim() !== ''}
                onTick={(checked) => {
                  props.onDraft({ ...draft, places: checked ? 'nowhere' : '' });
                }}
              />
              No outside destination
            </label>
          </div>
          <label className={field}>
            Part of
            <textarea
              placeholder="threads.thread"
              spellCheck={false}
              className={box}
              onChange={(event) => {
                props.onDraft({ ...draft, partOf: event.target.value });
              }}
              rows={2}
              value={draft.partOf}
            />
            <span className={pageStyles.muted}>
              Enter a type like threads.thread. Add a space and an ID to pick one thread.
            </span>
          </label>
        </div>
      </div>
      <div className={group}>
        <h3 className={pageStyles.subheading}>Limits</h3>
        <div
          className={css({
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,11rem),1fr))',
            gap: '3',
          })}
        >
          {impacts.map((item) => {
            const chosen = draft[item.key];
            const value = chosen === true ? 'yes' : 'no';

            return (
              <label key={item.key} className={field}>
                {item.label}
                <select
                  className={pageStyles.select}
                  value={chosen === undefined ? '' : value}
                  onChange={(event) => {
                    const next = event.currentTarget.value;

                    props.onDraft({
                      ...draft,
                      [item.key]: next === '' ? undefined : next === 'yes',
                    });
                  }}
                >
                  <option value="">Either</option>
                  <option value="yes">{item.yes}</option>
                  <option value="no">{item.no}</option>
                </select>
              </label>
            );
          })}
        </div>
        <div className={pair}>
          <TextField
            label="Price at most, in dollars"
            placeholder="0.50"
            inputMode="decimal"
            onChange={(event) => {
              props.onDraft({ ...draft, price: event.target.value });
            }}
            value={draft.price}
          />
          {isInMandate ? null : (
            <TextField
              label={`Ends (${props.zone})`}
              hint={
                draft.rest.trim() === ''
                  ? 'Leave empty for no end date.'
                  : 'Check the JSON below for an end date.'
              }
              onChange={(event) => {
                props.onDraft({ ...draft, ends: event.target.value });
              }}
              type="datetime-local"
              value={draft.ends}
            />
          )}
        </div>
        <fieldset className={form}>
          <legend className={field}>Checks on what the action is given</legend>
          <p className={pageStyles.muted}>
            For example, check that the argument <code>to.address</code> is{' '}
            <code>orders@shop.example</code>.
          </p>
          {draft.checks.map((check, index) => (
            <div
              aria-label={`Check ${String(index + 1)}`}
              className={checkRow}
              key={index}
              role="group"
            >
              <div className={checks}>
                <label className={field}>
                  Argument
                  <input
                    aria-label={`Check ${String(index + 1)} argument`}
                    className={box}
                    onChange={(event) => {
                      setCheck(index, { ...check, arg: event.target.value });
                    }}
                    placeholder="to.address"
                    value={check.arg}
                  />
                </label>
                <label className={field}>
                  Test
                  <select
                    aria-label={`Check ${String(index + 1)} test`}
                    className={pageStyles.select}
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
                </label>
                {check.op === 'left-out' ? null : (
                  <label className={field}>
                    Value
                    <textarea
                      aria-label={`Check ${String(index + 1)} value`}
                      className={box}
                      onChange={(event) => {
                        setCheck(index, { ...check, value: event.target.value });
                      }}
                      placeholder={check.op === 'in' ? 'One per line' : 'Value to compare'}
                      rows={check.op === 'in' ? 3 : 1}
                      value={check.value}
                    />
                  </label>
                )}
              </div>
              <div>
                <Pressable
                  label="Remove check"
                  kind="plain"
                  size="small"
                  aria-label={`Remove check ${String(index + 1)}`}
                  onClick={() => {
                    setCheck(index, null);
                  }}
                />
              </div>
            </div>
          ))}
          <div>
            <Pressable
              label="Add a check"
              icon="add"
              kind="plain"
              size="small"
              onClick={() => {
                props.onDraft({
                  ...draft,
                  checks: [...draft.checks, { arg: '', op: 'eq', value: '' }],
                });
              }}
            />
          </div>
        </fieldset>
      </div>
      <label className={field}>
        Note{' '}
        <span className={pageStyles.muted}>
          Explain why you want this rule. Include a note if you use a condition.
        </span>
        <textarea
          className={box}
          placeholder="Why this rule applies"
          onChange={(event) => {
            props.onDraft({ ...draft, note: event.target.value });
          }}
          rows={2}
          value={draft.note}
        />
      </label>
      <Disclosure
        label="Advanced settings"
        detail={draft.rest.trim() === '' ? 'JSON' : 'Includes JSON'}
        open={hasInitialJSON}
      >
        <label className={field}>
          Everything else, as a JSON object, such as an exception or a condition
          <textarea
            className={box}
            onChange={(event) => {
              props.onDraft({ ...draft, rest: event.target.value });
            }}
            rows={draft.rest === '' ? 2 : 8}
            spellCheck={false}
            value={draft.rest}
          />
        </label>
      </Disclosure>
    </fieldset>
  );
}
