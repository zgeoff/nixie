import {
  Disclosure,
  ErrorNote,
  FactList,
  FieldGrid,
  Inline,
  Notice,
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
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { runRead } from '../../system/act/run-read.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { TestForm } from './build-test-input.ts';
import { buildTestInput } from './build-test-input.ts';
import { formatTested } from './format-tested.ts';
import type { BuiltRule } from './rule-form/build-rule-body.ts';
import { useRuleActions } from './rule-form/use-rule-actions.ts';
import type { TestInput } from './types.ts';
import { useAgentChoices } from './use-agent-choices.ts';

interface TestRun {
  readonly input: TestInput;
  readonly key: string;
}

// Those that can ask and are no agent.
const OTHER_CALLERS = [
  ['you', 'You'],
  ['host', "A command typed on nixie's own machine"],
  ['sign-in', 'Sign-in'],
  ['screen', 'A wall screen'],
  ['reader', 'The reader'],
] as const;

export interface RuleTesterProps {
  // the rule that the draft replaces, or null for a new one
  readonly rule: string | null;
  readonly draft: BuiltRule;
  readonly names: ReadonlyMap<string, string>;
}

// Tests the draft against one sample action: what the rules in force decide, then what they decide
// with the draft in place of the rule. The test runs no action and changes no rule.
export function RuleTester(props: RuleTesterProps): ReactNode {
  const nixie = useNixieClient();
  const choices = useAgentChoices();

  const [problem, setProblem] = useState<{ readonly key: string; readonly message: string } | null>(
    null,
  );

  const [form, setForm] = useState<TestForm>({
    operation: '',
    askedBy: '',
    inputText: '',
    changesData: true,
    undoable: true,
    widensAccess: false,
    destinationsText: '',
    priceText: '',
    usesText: '',
  });

  const askedBy = form.askedBy === '' ? (choices.agents[0]?.id ?? 'you') : form.askedBy;
  const effects = props.draft.kind === 'built' ? props.draft.body.effects : undefined;
  const operations = useRuleActions();

  const exact = Array.isArray(effects)
    ? effects.filter(
        (effect): effect is string =>
          typeof effect === 'string' && effect.includes('.') && !effect.includes('*'),
      )
    : [];

  const listed = operations.current ?? [];

  const examples = [
    ...new Set(
      listed.filter((item) => exact.includes(item.effect)).flatMap((item) => item.operations),
    ),
  ];

  const selected = listed
    .filter((item) => item.operations.includes(form.operation.trim()))
    .map((item) => item.effect);

  const test = useMutation({
    mutationFn: (tested: TestRun) => runRead(nixie, 'rules.test', tested.input),
  });

  // A result counts only for the draft and the action it tested, so an edit since hides it.
  const key = JSON.stringify({ draft: props.draft, form, askedBy });
  const isCurrent = test.variables?.key === key;
  const result = isCurrent ? test.data : undefined;
  const isOutdated = test.data !== undefined && result === undefined;
  const hasMore = form.destinationsText !== '' || form.usesText !== '' || form.priceText !== '';

  return (
    <Section
      detail="See how your draft changes the decision on a sample action. Nothing runs, and nothing is saved."
      level={3}
      size="group"
      title="Test the draft"
    >
      <FieldGrid>
        <TextField
          hint="Enter one operation without wildcards."
          label="Operation"
          onChange={(event) => {
            setForm({ ...form, operation: event.target.value });
          }}
          placeholder="garden.water"
          value={form.operation}
        />
        <Select
          label="Asked by"
          onChange={(event) => {
            setForm({ ...form, askedBy: event.target.value });
          }}
          value={askedBy}
        >
          {choices.agents.map((agent) => (
            <option key={agent.agentID} value={agent.id}>
              {agent.name}
            </option>
          ))}
          {OTHER_CALLERS.map(([name, words]) => (
            <option key={name} value={name}>
              {words}
            </option>
          ))}
        </Select>
      </FieldGrid>
      {examples.length === 0 ? null : (
        <Inline>
          {examples.map((example) => (
            <Pressable
              key={example}
              kind="plain"
              label={`Use ${example}`}
              onClick={() => {
                setForm({ ...form, operation: example });
              }}
              size="small"
            />
          ))}
        </Inline>
      )}
      <TextArea
        font="code"
        label="Input, as a JSON object"
        onChange={(event) => {
          setForm({ ...form, inputText: event.target.value });
        }}
        placeholder={'{"bed":"north"}'}
        rows={3}
        spellCheck={false}
        value={form.inputText}
      />
      <TickGroup legend="What it does">
        <TickRow
          isTicked={form.changesData}
          label="Changes data"
          onTick={(checked) => {
            setForm({ ...form, changesData: checked });
          }}
        />
        <TickRow
          isTicked={form.undoable}
          label="Can be undone"
          onTick={(checked) => {
            setForm({ ...form, undoable: checked });
          }}
        />
        <TickRow
          isTicked={form.widensAccess}
          label="Widens access"
          onTick={(checked) => {
            setForm({ ...form, widensAccess: checked });
          }}
        />
      </TickGroup>
      <Disclosure
        detail={
          <span className={css({ whiteSpace: 'nowrap' })}>{hasMore ? 'Included' : 'Optional'}</span>
        }
        label="Destinations, resources and price"
      >
        <Stack>
          <FieldGrid>
            <TextArea
              font="code"
              hint="One per line, as a kind and an ID."
              label="Destinations"
              onChange={(event) => {
                setForm({ ...form, destinationsText: event.target.value });
              }}
              placeholder="address orders@shop.example"
              rows={2}
              spellCheck={false}
              value={form.destinationsText}
            />
            <TextArea
              font="code"
              hint="One per line, as a type and a short ID."
              label="Things it uses"
              onChange={(event) => {
                setForm({ ...form, usesText: event.target.value });
              }}
              placeholder="threads.thread thr_2g4s"
              rows={2}
              spellCheck={false}
              value={form.usesText}
            />
          </FieldGrid>
          <TextField
            hint="Leave empty for a free action. Enter “no rate” for an unknown price."
            label="Price in dollars"
            onChange={(event) => {
              setForm({ ...form, priceText: event.target.value });
            }}
            placeholder="0.50"
            value={form.priceText}
          />
        </Stack>
      </Disclosure>
      {selected.length > 1 ? (
        <p role="status">
          This sample assumes <strong>{new Intl.ListFormat('en').format(selected)}</strong>{' '}
          together. A real action can use fewer effects.
        </p>
      ) : null}
      <Inline>
        <Pressable
          disabled={test.isPending}
          kind="plain"
          label={test.isPending ? 'Testing…' : 'Test'}
          onClick={() => {
            if (props.draft.kind === 'invalid') {
              setProblem({ key, message: props.draft.message });

              return;
            }

            const built = buildTestInput(props.draft.body, props.rule, { ...form, askedBy });

            if (built.kind === 'invalid') {
              setProblem({ key, message: built.message });

              return;
            }

            setProblem(null);

            test.mutate({ input: built.input, key });
          }}
          size="medium"
        />
      </Inline>
      {problem?.key === key ? <ErrorNote>{problem.message}</ErrorNote> : null}
      {test.isError && isCurrent ? (
        <ErrorNote>The test did not run. {describeRequestError(test.error)}</ErrorNote>
      ) : null}
      {isOutdated ? (
        <p role="status">
          The draft or the action changed since the last test. Test again to see what it decides.
        </p>
      ) : null}
      {result !== undefined && operations.current === undefined ? (
        <p role="status">
          This sample assumes all declared effects together.{' '}
          {operations.isLoading
            ? 'nixie is still loading the exact list.'
            : 'nixie couldn’t load the exact list.'}{' '}
          A real action can use fewer effects.
        </p>
      ) : null}
      {result === undefined ? null : (
        <Stack aria-label="Test result" aria-live="polite" role="group">
          <FactList
            facts={[
              {
                label: 'With the rules in force',
                value: formatTested(result.current, props.names),
              },
              { label: 'With your draft', value: formatTested(result.draft, props.names) },
            ]}
          />
          {result.issues.length === 0 ? null : (
            <Notice title="Problems" tone="pink">
              {result.issues.join(' ')}
            </Notice>
          )}
        </Stack>
      )}
    </Section>
  );
}
