import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { runRead } from '../../system/act/run-read.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import type { BuiltRule } from '../../system/rule-form/build-rule-body.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { TestForm } from './build-test-input.ts';
import { buildTestInput } from './build-test-input.ts';
import { formatTested } from './format-tested.ts';
import { RuleWordsText } from './rule-words-text.tsx';
import type { TestInput } from './types.ts';

interface TestRun {
  readonly input: TestInput;
  readonly key: string;
}

export interface RuleTesterProps {
  // the rule that the draft replaces, or null for a new one
  readonly rule: string | null;
  readonly draft: BuiltRule;
  readonly names: ReadonlyMap<string, string>;
}

const field = css({ display: 'grid', fontSize: 'sm', gap: '1' });

const box = css({
  borderColor: 'borderStrong',
  borderWidth: '1px',
  fontFamily: 'mono',
  padding: '2',
});

// Tests the draft against one sample action: what the rules in force decide, then what they decide
// with the draft in place of the rule. The test runs no action and changes no rule.
export function RuleTester(props: RuleTesterProps): ReactNode {
  const nixie = useNixieClient();
  const actors = useActors();
  const [problem, setProblem] = useState<string | null>(null);

  const [form, setForm] = useState<TestForm>({
    operation: '',
    actorID: '',
    inputText: '',
    changesData: true,
    undoable: true,
    widensAccess: false,
    destinationsText: '',
    priceText: '',
    usesText: '',
    effectsText: '',
    contactsText: '',
    causeText: '',
  });

  const actorID =
    form.actorID === '' ? ([...actors.labels.keys()][0] ?? actors.youID) : form.actorID;

  const test = useMutation({
    mutationFn: (tested: TestRun) => runRead(nixie, 'rules.test', tested.input),
  });

  // A result counts only for the draft and the action it tested, so an edit since hides it.
  const key = JSON.stringify({ draft: props.draft, form, actorID });
  const result = test.variables?.key === key ? test.data : undefined;
  const isOutdated = test.data !== undefined && result === undefined;

  return (
    <section aria-label="Test the draft" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading}>Test the draft</h2>
      <label className={field}>
        Operation
        <input
          className={box}
          onChange={(event) => {
            setForm({ ...form, operation: event.target.value });
          }}
          placeholder="garden.water"
          value={form.operation}
        />
      </label>
      <label className={field}>
        Asked by
        <select
          className={box}
          onChange={(event) => {
            setForm({ ...form, actorID: event.target.value });
          }}
          value={actorID}
        >
          {[...actors.labels].map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className={field}>
        Input, as a JSON object
        <textarea
          className={box}
          onChange={(event) => {
            setForm({ ...form, inputText: event.target.value });
          }}
          rows={3}
          value={form.inputText}
        />
      </label>
      <label className={pageStyles.check}>
        <input
          checked={form.changesData}
          onChange={(event) => {
            setForm({ ...form, changesData: event.target.checked });
          }}
          type="checkbox"
        />
        Changes data
      </label>
      <label className={pageStyles.check}>
        <input
          checked={form.undoable}
          onChange={(event) => {
            setForm({ ...form, undoable: event.target.checked });
          }}
          type="checkbox"
        />
        Can be undone
      </label>
      <label className={pageStyles.check}>
        <input
          checked={form.widensAccess}
          onChange={(event) => {
            setForm({ ...form, widensAccess: event.target.checked });
          }}
          type="checkbox"
        />
        Widens access
      </label>
      <label className={field}>
        Destinations, one a line as its kind, a space, then its ID
        <textarea
          className={box}
          onChange={(event) => {
            setForm({ ...form, destinationsText: event.target.value });
          }}
          rows={2}
          value={form.destinationsText}
        />
      </label>
      <label className={field}>
        Part of, one a line as its type, a space, then its short ID, such as tasks.task tsk_4k2p
        <textarea
          className={box}
          onChange={(event) => {
            setForm({ ...form, causeText: event.target.value });
          }}
          rows={2}
          value={form.causeText}
        />
      </label>
      <label className={field}>
        Effects, one a line, when they aren't the operation's own name
        <textarea
          className={box}
          onChange={(event) => {
            setForm({ ...form, effectsText: event.target.value });
          }}
          rows={2}
          value={form.effectsText}
        />
      </label>
      <label className={field}>
        Sites it contacts, one a line, such as https://api.shop.example, or any
        <textarea
          className={box}
          onChange={(event) => {
            setForm({ ...form, contactsText: event.target.value });
          }}
          rows={2}
          value={form.contactsText}
        />
      </label>
      <label className={field}>
        Things it uses, one a line as its type, a space, then its short ID
        <textarea
          className={box}
          onChange={(event) => {
            setForm({ ...form, usesText: event.target.value });
          }}
          rows={2}
          value={form.usesText}
        />
      </label>
      <label className={field}>
        Price in dollars, or no rate; leave it empty when it costs nothing
        <input
          className={box}
          onChange={(event) => {
            setForm({ ...form, priceText: event.target.value });
          }}
          value={form.priceText}
        />
      </label>
      <button
        className={pageStyles.button}
        disabled={test.isPending}
        onClick={() => {
          if (props.draft.kind === 'invalid') {
            setProblem(props.draft.message);

            return;
          }

          const built = buildTestInput(props.draft.body, props.rule, { ...form, actorID });

          if (built.kind === 'invalid') {
            setProblem(built.message);

            return;
          }

          setProblem(null);

          test.mutate({ input: built.input, key });
        }}
        type="button"
      >
        {test.isPending ? 'Testing…' : 'Test'}
      </button>
      {problem === null ? null : <p role="alert">{problem}</p>}
      {test.isError ? (
        <p role="alert">The test did not run. {describeCallError(test.error)}</p>
      ) : null}
      {isOutdated ? (
        <p className={pageStyles.muted} role="status">
          The draft or the action changed since the last test. Test again to see what it decides.
        </p>
      ) : null}
      {result === undefined ? null : (
        <dl aria-label="Test result" className={field}>
          <dt className={pageStyles.muted}>Your draft in words</dt>
          <dd>
            <RuleWordsText words={result.draft.words} />
          </dd>
          <dt className={pageStyles.muted}>With the rules in force</dt>
          <dd>{formatTested(result.current, props.names)}</dd>
          <dt className={pageStyles.muted}>With your draft</dt>
          <dd>{formatTested(result.draft, props.names)}</dd>
          {result.issues.length === 0 ? null : (
            <>
              <dt className={pageStyles.muted}>Problems</dt>
              <dd>{result.issues.join(' ')}</dd>
            </>
          )}
        </dl>
      )}
    </section>
  );
}
