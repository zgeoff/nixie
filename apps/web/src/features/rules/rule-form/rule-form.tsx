import {
  Disclosure,
  FieldGrid,
  Inline,
  ListHeading,
  Pressable,
  Section,
  Select,
  Stack,
  TextArea,
  TextField,
  TickGroup,
  TickRow,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ActionPicker } from './action-picker.tsx';
import { PlacePicker } from './place-picker.tsx';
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

// The fields of one rule. What has no input here rides along as JSON, so saving never drops a field.
export function RuleForm(props: RuleFormProps): ReactNode {
  const draft = props.draft;
  const [hasInitialJSON] = useState(draft.rest.trim() !== '');
  const hasRest = draft.rest.trim() !== '';
  const nowhere = draft.places.trim().toLowerCase() === 'nowhere';
  const isInMandate = props.isInMandate === true;

  const updateDraft = (change: Partial<RuleDraft>): void => {
    props.onDraft({ ...draft, ...change });
  };

  return (
    <fieldset
      aria-label={props.label}
      className={css({ minWidth: '0' })}
      disabled={props.isDisabled === true}
    >
      <Stack>
        {isInMandate ? null : (
          <FieldGrid>
            <TextField
              label="Name"
              maxLength={120}
              onChange={(event) => {
                updateDraft({ name: event.target.value });
              }}
              placeholder="Mail to the shop"
              value={draft.name}
            />
            <Select
              label="What nixie does"
              onChange={(event) => {
                const picked = RULINGS.find(([ruling]) => ruling === event.target.value);

                updateDraft({ ruling: picked?.[0] ?? draft.ruling });
              }}
              value={draft.ruling}
            >
              {RULINGS.map(([ruling, words]) => (
                <option key={ruling} value={ruling}>
                  {words}
                </option>
              ))}
            </Select>
          </FieldGrid>
        )}
        <Section level={3} size="group" title="When this applies">
          <p>
            {hasRest
              ? 'Advanced settings may contain additional limits.'
              : 'An empty field sets no limit. Without an action pattern, any action can match.'}
          </p>
          {props.agents.length === 0 ? null : (
            <TickGroup
              hint={
                hasRest
                  ? 'Check the JSON below for additional agent IDs.'
                  : 'Leave all unchecked for any caller.'
              }
              legend="Agents"
            >
              {props.agents.map((agent) => (
                <TickRow
                  isDisabled={props.isDisabled}
                  isTicked={isDraftAgent(draft, agent)}
                  key={agent.agentID}
                  label={agent.name}
                  onTick={(checked) => {
                    props.onDraft(toggleDraftAgent(draft, agent, checked));
                  }}
                />
              ))}
            </TickGroup>
          )}
          <Stack gap="tight">
            <TextArea
              font="code"
              hint={
                <>
                  One per line. <code>mail.send</code> is one action, <code>mail.*</code> is the
                  whole group.
                </>
              }
              label="Actions"
              onChange={(event) => {
                updateDraft({ effects: event.target.value });
              }}
              placeholder="One action per line"
              rows={2}
              spellCheck={false}
              value={draft.effects}
            />
            {props.canBrowseActions === true ? (
              <ActionPicker
                effects={draft.effects}
                onChange={(effects) => {
                  updateDraft({ effects });
                }}
              />
            ) : null}
          </Stack>
          <FieldGrid>
            <Stack gap="tight">
              <TextArea
                font="code"
                hint="One per line. A kind alone covers every place of that kind."
                label="Places"
                onChange={(event) => {
                  updateDraft({ places: event.target.value });
                }}
                placeholder="address orders@shop.example"
                rows={2}
                spellCheck={false}
                value={draft.places}
              />
              <PlacePicker
                isDisabled={nowhere}
                onChange={(places) => {
                  updateDraft({ places });
                }}
                places={draft.places}
              />
              <TickRow
                isDisabled={!nowhere && draft.places.trim() !== ''}
                isTicked={nowhere}
                label="No outside destination"
                onTick={(checked) => {
                  updateDraft({ places: checked ? 'nowhere' : '' });
                }}
              />
            </Stack>
            <TextArea
              font="code"
              hint="Enter a type like threads.thread. Add a space and an ID to pick one thread."
              label="Part of"
              onChange={(event) => {
                updateDraft({ partOf: event.target.value });
              }}
              placeholder="threads.thread"
              rows={2}
              spellCheck={false}
              value={draft.partOf}
            />
          </FieldGrid>
        </Section>
        <Section level={3} size="group" title="Limits">
          <FieldGrid>
            {impacts.map((item) => {
              const chosen = draft[item.key];
              const value = chosen === true ? 'yes' : 'no';

              return (
                <Select
                  key={item.key}
                  label={item.label}
                  onChange={(event) => {
                    const next = event.currentTarget.value;

                    updateDraft({ [item.key]: next === '' ? undefined : next === 'yes' });
                  }}
                  value={chosen === undefined ? '' : value}
                >
                  <option value="">Either</option>
                  <option value="yes">{item.yes}</option>
                  <option value="no">{item.no}</option>
                </Select>
              );
            })}
            <TextField
              inputMode="decimal"
              label="Price at most, in dollars"
              onChange={(event) => {
                updateDraft({ price: event.target.value });
              }}
              placeholder="0.50"
              value={draft.price}
            />
            {isInMandate ? null : (
              <TextField
                hint={
                  hasRest ? 'Check the JSON below for an end date.' : 'Leave empty for no end date.'
                }
                label={`Ends (${props.zone})`}
                onChange={(event) => {
                  updateDraft({ ends: event.target.value });
                }}
                type="datetime-local"
                value={draft.ends}
              />
            )}
          </FieldGrid>
        </Section>
        <Section
          detail={
            <>
              Such as the argument <code>to.address</code> is <code>orders@shop.example</code>.
            </>
          }
          level={3}
          size="group"
          title="Checks on what the action is given"
        >
          {draft.checks.map((check, index) => (
            <CheckFields
              check={check}
              key={index}
              name={`Check ${String(index + 1)}`}
              onCheck={(next) => {
                updateDraft({ checks: draft.checks.with(index, next) });
              }}
              onRemove={() => {
                updateDraft({ checks: draft.checks.toSpliced(index, 1) });
              }}
            />
          ))}
          <Inline>
            <Pressable
              icon="add"
              kind="plain"
              label="Add a check"
              onClick={() => {
                updateDraft({ checks: [...draft.checks, { arg: '', op: 'eq', value: '' }] });
              }}
              size="small"
            />
          </Inline>
        </Section>
        <TextArea
          hint="Needed when you use a condition."
          label="Note"
          onChange={(event) => {
            updateDraft({ note: event.target.value });
          }}
          placeholder="Why this rule applies"
          rows={2}
          value={draft.note}
        />
        <Disclosure
          detail={hasRest ? 'Includes JSON' : 'JSON'}
          label="Advanced settings"
          open={hasInitialJSON}
        >
          <TextArea
            font="code"
            label="Everything else, as a JSON object, such as an exception or a condition"
            onChange={(event) => {
              updateDraft({ rest: event.target.value });
            }}
            rows={draft.rest === '' ? 2 : 8}
            spellCheck={false}
            value={draft.rest}
          />
        </Disclosure>
      </Stack>
    </fieldset>
  );
}

const TESTS = [
  ['eq', 'is'],
  ['in', 'is one of'],
  ['matches', 'matches'],
  ['first-words', 'starts with the words'],
  ['left-out', 'is left out'],
  ['lt', 'is below'],
  ['gt', 'is above'],
] as const;

interface CheckFieldsProps {
  readonly check: CheckDraft;
  readonly name: string;
  readonly onCheck: (check: CheckDraft) => void;
  readonly onRemove: () => void;
}

function CheckFields(props: CheckFieldsProps): ReactNode {
  const check = props.check;
  const name = props.name;

  return (
    <Stack aria-label={name} gap="tight" role="group">
      <ListHeading
        actions={
          <Pressable
            aria-label={`Remove ${name.toLowerCase()}`}
            kind="plain"
            label="Remove"
            onClick={props.onRemove}
            size="small"
          />
        }
        level={4}
        size="label"
        title={name}
      />
      <FieldGrid>
        <TextField
          aria-label={`${name} argument`}
          font="code"
          label="Argument"
          onChange={(event) => {
            props.onCheck({ ...check, arg: event.target.value });
          }}
          placeholder="to.address"
          value={check.arg}
        />
        <Select
          aria-label={`${name} test`}
          label="Test"
          onChange={(event) => {
            const picked = TESTS.find(([op]) => op === event.target.value);

            props.onCheck({ ...check, op: picked?.[0] ?? check.op });
          }}
          value={check.op}
        >
          {TESTS.map(([op, words]) => (
            <option key={op} value={op}>
              {words}
            </option>
          ))}
        </Select>
        {check.op === 'left-out' ? null : (
          <TextArea
            aria-label={`${name} value`}
            font="code"
            label="Value"
            onChange={(event) => {
              props.onCheck({ ...check, value: event.target.value });
            }}
            placeholder={check.op === 'in' ? 'One per line' : 'Value to compare'}
            rows={check.op === 'in' ? 3 : 1}
            value={check.value}
          />
        )}
      </FieldGrid>
    </Stack>
  );
}
