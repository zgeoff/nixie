import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { readRefusalCode } from '../../system/act/read-refusal-code.ts';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import type { RuleAddedProps } from '../../system/modules/types.ts';
import type { SavedRule } from '../../system/questions/find-rule-offer.ts';
import { RuleSentence } from '../../system/questions/rule-sentence.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildNarrowedRule } from './build-narrowed-rule.ts';
import { collectRulePlaces } from './collect-rule-places.ts';
import type { RuleBody } from './rule-form/types.ts';
import { useRuleNames } from './use-rule-names.ts';

const box = css({
  alignItems: 'flex-start',
  borderInlineStartWidth: '4px',
  display: 'flex',
  flexDirection: 'column',
  fontSize: 'sm',
  gap: '2',
  paddingInlineStart: '3',
});

// The rule that Always allow added, with a way to take it back or to make it cover fewer places.
export function RuleAdded(props: RuleAddedProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const [held, setHeld] = useState<SavedRule>(props.saved);
  const [isUndone, setUndone] = useState(false);
  const [wasListed, setWasListed] = useState(false);
  const [unticked, setUnticked] = useState<ReadonlySet<string> | null>(null);
  const press = usePress('rules.change', held.version);
  const listed = useQuery(buildOperationQuery(nixie, 'rules.list', { state: 'any' }));
  const places = collectRulePlaces(held.body);
  const narrowed = unticked === null ? null : buildNarrowedRule(held.body, unticked);

  const current = listed.data?.find(
    (rule) => rule.rule === held.rule && rule.version === held.version,
  );

  const isListed = listed.data?.some((rule) => rule.rule === held.rule) === true;

  // A list from before the rule was added lacks it too, so only a rule that was listed can be gone.
  const isForgotten = wasListed && !isListed;

  if (isListed && !wasListed) {
    setWasListed(true);
  }

  const words = current?.words?.words ?? held.words;
  const names = useRuleNames(words);

  const readAgain = (): Promise<unknown> =>
    queryClient.invalidateQueries({ queryKey: buildOperationKey('rules.list') });

  const undo = useMutation({
    mutationFn: () => runForValue(press, { kind: 'retire', rule: held.rule, base: held.version }),
    onSuccess: () => {
      setUndone(true);
    },
    onSettled: readAgain,
  });

  const narrow = useMutation({
    mutationFn: async (body: RuleBody) => {
      const saved = await runForValue(press, {
        kind: 'edit',
        rule: held.rule,
        base: held.version,
        body,
      });

      return { ...held, version: saved.version, body };
    },
    onSuccess: (saved) => {
      setHeld(saved);
      setUnticked(null);
    },
    onSettled: readAgain,
  });

  if (isUndone || isForgotten) {
    return (
      <p className={box} role="status">
        The rule is gone. nixie asks you again.
      </p>
    );
  }

  const isPending = undo.isPending || narrow.isPending;
  const error = undo.error ?? narrow.error;

  return (
    <div aria-label="Rule added" className={box} role="group">
      <p role="status">
        {held.version === props.saved.version || current?.words?.words !== undefined ? (
          <>
            Rule added: <RuleSentence names={names} sentence={words} />
          </>
        ) : (
          'Rule changed. It covers only the places you kept.'
        )}
      </p>
      {unticked === null ? (
        <div className={pageStyles.actions}>
          <button
            className={pageStyles.button}
            disabled={isPending}
            onClick={() => {
              undo.mutate();
            }}
            type="button"
          >
            Undo
          </button>
          {places.length > 1 ? (
            <button
              className={pageStyles.button}
              disabled={isPending}
              onClick={() => {
                setUnticked(new Set());
              }}
              type="button"
            >
              Edit
            </button>
          ) : null}
        </div>
      ) : (
        <>
          {places.map((place) => (
            <label className={pageStyles.check} key={place.text}>
              <input
                checked={!unticked.has(place.text)}
                disabled={isPending}
                onChange={(event) => {
                  const rest = [...unticked].filter((text) => text !== place.text);
                  const next = event.target.checked ? rest : [...rest, place.text];

                  setUnticked(new Set(next));
                }}
                type="checkbox"
              />
              {place.text}
            </label>
          ))}
          {narrowed === null ? (
            <p>
              Keep at least one place, and a site when the rule names one. Without them the rule
              would cover more, so undo it instead.
            </p>
          ) : null}
          <div className={pageStyles.actions}>
            <button
              className={pageStyles.button}
              disabled={isPending || narrowed === null || unticked.size === 0}
              onClick={() => {
                if (narrowed !== null) {
                  narrow.mutate(narrowed);
                }
              }}
              type="button"
            >
              Save
            </button>
            <button
              className={pageStyles.button}
              disabled={isPending}
              onClick={() => {
                setUnticked(null);
              }}
              type="button"
            >
              Cancel
            </button>
          </div>
        </>
      )}
      <PressWait press={press} />
      {error === null ? null : <p role="alert">{describeChangeError(error)}</p>}
    </div>
  );
}

function describeChangeError(error: unknown): string {
  return match(readRefusalCode(error))
    .with('stale', () => 'The rule changed since, so nothing was changed here. Open it in Rules.')
    .with('missing', () => 'The rule is gone already, or no longer in force.')
    .otherwise(() => describePressError('The rule did not change.', error));
}
