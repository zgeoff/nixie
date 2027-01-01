import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { runRead } from '../../system/act/run-read.ts';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { TickBox } from '../../system/design/tick-box/tick-box.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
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

const field = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr)',
  gap: '6px',
  minWidth: '0',
  textStyle: 'menuGroup',
});

const pair = css({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%, 15rem),1fr))',
  gap: '14px',
  alignItems: 'start',
});

const box = css({
  fontFamily: 'mono',
  fontSize: 'sm',
  width: 'full',
  minWidth: '0',
  resize: 'vertical',
  lineHeight: '1.6',
  fontWeight: 'normal',
});

const sample = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr)',
  gap: '14px',
  borderRadius: 'panel',
  padding: { base: '14px', md: '20px' },
  backgroundColor: 'bg.slip',
  minWidth: '0',
  overflowWrap: 'anywhere',
});

const resultPanel = css({
  padding: '14px',
  borderRadius: 'panelField',
  backgroundColor: 'bg.card',
  display: 'grid',
  gap: '8px',
  minWidth: '0',
  overflowWrap: 'anywhere',
  '& dt': { display: 'flex', gap: '8px', alignItems: 'center' },
  '& dt::before': {
    content: '""',
    width: '18px',
    height: '15px',
    borderRadius: '5px',
    backgroundColor: 'bright.blank',
    flexShrink: 0,
  },
  '&[data-decision=ask] dt::before': { backgroundColor: 'bright.pink' },
  '&[data-decision=allow] dt::before': { backgroundColor: 'bright.sky' },
  '& dd': { textStyle: 'menuGroup' },
});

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

  return (
    <section aria-label="Test the draft" className={sample}>
      <h2 className={pageStyles.subheading}>Test the draft</h2>
      <p className={pageStyles.muted}>
        Try a sample action to see how your draft changes the decision. The test runs no action and
        saves no rule.
      </p>
      <div className={pair}>
        <TextField
          label="Operation"
          onChange={(event) => {
            setForm({ ...form, operation: event.target.value });
          }}
          placeholder="garden.water"
          hint="Enter one operation without wildcards."
          value={form.operation}
        />
        <label className={field}>
          Asked by
          <select
            className={pageStyles.select}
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
          </select>
        </label>
      </div>
      {examples.length === 0 ? null : (
        <div
          className={css({
            display: 'flex',
            flexWrap: 'wrap',
            gap: '8px',
            maxHeight: '10rem',
            overflowY: 'auto',
            padding: '4px',
          })}
        >
          {examples.map((example) => (
            <button
              key={example}
              className={pageStyles.button}
              type="button"
              onClick={() => {
                setForm({ ...form, operation: example });
              }}
            >
              Use {example}
            </button>
          ))}
        </div>
      )}
      <label className={field}>
        Input, as a JSON object
        <textarea
          spellCheck={false}
          placeholder={'{"bed":"north"}'}
          className={box}
          onChange={(event) => {
            setForm({ ...form, inputText: event.target.value });
          }}
          rows={3}
          value={form.inputText}
        />
      </label>
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          columnGap: '24px',
          rowGap: '4px',
          '& > label': { minHeight: '44px' },
        })}
      >
        <label className={pageStyles.check}>
          <TickBox
            label="Changes data"
            isTicked={form.changesData}
            onTick={(checked) => {
              setForm({ ...form, changesData: checked });
            }}
          />
          Changes data
        </label>
        <label className={pageStyles.check}>
          <TickBox
            label="Can be undone"
            isTicked={form.undoable}
            onTick={(checked) => {
              setForm({ ...form, undoable: checked });
            }}
          />
          Can be undone
        </label>
        <label className={pageStyles.check}>
          <TickBox
            label="Widens access"
            isTicked={form.widensAccess}
            onTick={(checked) => {
              setForm({ ...form, widensAccess: checked });
            }}
          />
          Widens access
        </label>
      </div>
      <Disclosure
        label="Destinations, resources and price"
        detail={
          <span className={css({ whiteSpace: 'nowrap' })}>
            {form.destinationsText !== '' || form.usesText !== '' || form.priceText !== ''
              ? 'Included'
              : 'Optional'}
          </span>
        }
      >
        <div className={pageStyles.stack}>
          <div className={pair}>
            <label className={field}>
              Destinations{' '}
              <span className={pageStyles.muted}>One per line, as a kind and an ID.</span>
              <textarea
                placeholder="address orders@shop.example"
                spellCheck={false}
                className={box}
                onChange={(event) => {
                  setForm({ ...form, destinationsText: event.target.value });
                }}
                rows={2}
                value={form.destinationsText}
              />
            </label>
            <label className={field}>
              Things it uses{' '}
              <span className={pageStyles.muted}>One per line, as a type and a short ID.</span>
              <textarea
                placeholder="threads.thread thr_2g4s"
                spellCheck={false}
                className={box}
                onChange={(event) => {
                  setForm({ ...form, usesText: event.target.value });
                }}
                rows={2}
                value={form.usesText}
              />
            </label>
          </div>
          <div>
            <TextField
              label="Price in dollars"
              hint="Leave empty for a free action. Enter “no rate” for an unknown price."
              placeholder="0.50"
              onChange={(event) => {
                setForm({ ...form, priceText: event.target.value });
              }}
              value={form.priceText}
            />
          </div>
        </div>
      </Disclosure>
      {selected.length > 1 ? (
        <p role="status" className={pageStyles.muted}>
          This sample assumes <strong>{new Intl.ListFormat('en').format(selected)}</strong>{' '}
          together. A real action can use fewer effects.
        </p>
      ) : null}
      <div>
        <Pressable
          label={test.isPending ? 'Testing…' : 'Test'}
          kind="plain"
          size="medium"
          disabled={test.isPending}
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
        />
      </div>
      {problem?.key === key ? <p role="alert">{problem.message}</p> : null}
      {test.isError && isCurrent ? (
        <p role="alert">The test did not run. {describeRequestError(test.error)}</p>
      ) : null}
      {isOutdated ? (
        <p className={pageStyles.muted} role="status">
          The draft or the action changed since the last test. Test again to see what it decides.
        </p>
      ) : null}
      {result !== undefined && operations.current === undefined ? (
        <p className={pageStyles.muted} role="status">
          This sample assumes all declared effects together.{' '}
          {operations.isLoading
            ? 'nixie is still loading the exact list.'
            : 'nixie couldn’t load the exact list.'}{' '}
          A real action can use fewer effects.
        </p>
      ) : null}
      {result === undefined ? null : (
        <dl aria-label="Test result" aria-live="polite" className={pair}>
          <div className={resultPanel} data-decision={result.current.kind}>
            <dt className={pageStyles.muted}>With the rules in force</dt>
            <dd>{formatTested(result.current, props.names)}</dd>
          </div>
          <div className={resultPanel} data-decision={result.draft.kind}>
            <dt className={pageStyles.muted}>With your draft</dt>
            <dd>{formatTested(result.draft, props.names)}</dd>
          </div>
          {result.issues.length === 0 ? null : (
            <div
              className={css({
                gridColumn: '1 / -1',
                backgroundColor: 'bg.needsYou',
                borderRadius: 'panelField',
                padding: '12px',
              })}
            >
              <dt className={pageStyles.muted}>Problems</dt>
              <dd>{result.issues.join(' ')}</dd>
            </div>
          )}
        </dl>
      )}
    </section>
  );
}
