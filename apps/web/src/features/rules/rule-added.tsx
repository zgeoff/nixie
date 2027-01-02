import { ErrorNote, Inline, Pressable, Stack, TickGroup, TickRow } from '@heynixie/design-system';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { readRefusalCode } from '../../system/act/read-refusal-code.ts';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { useVisitRead } from '../../system/act/use-visit-read.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import type { RuleAddedProps } from '../../system/modules/types.ts';
import type { SavedRule } from '../../system/questions/find-rule-offer.ts';
import { RuleSentence } from '../../system/questions/rule-sentence.tsx';
import { useRuleNames } from '../../system/questions/use-rule-names.ts';
import { buildNarrowedRule } from './build-narrowed-rule.ts';
import { collectRulePlaces } from './collect-rule-places.ts';
import type { RuleInput } from './rule-form/types.ts';

// The rule that Always allow added, with a way to take it back or to make it cover fewer places.
export function RuleAdded(props: RuleAddedProps): ReactNode {
  const queryClient = useQueryClient();
  const [held, setHeld] = useState<SavedRule>(props.saved);
  const [isUndone, setUndone] = useState(false);
  const [unticked, setUnticked] = useState<ReadonlySet<string> | null>(null);
  const press = usePress('rules.change', held.version);

  // A list that another page read can be from before the rule was added, so this one reads its own.
  const listed = useVisitRead({
    operation: 'rules.list',
    input: { state: 'any' },
    isEnabled: true,
  });

  const places = collectRulePlaces(held.body);
  const narrowed = unticked === null ? null : buildNarrowedRule(held.body, unticked);

  const current = listed.data?.find(
    (rule) => rule.rule === held.rule && rule.version === held.version,
  );

  const isForgotten = listed.data?.some((rule) => rule.rule === held.rule) === false;
  const words = current?.words?.words ?? held.words;
  const names = useRuleNames(words, held.body);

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
    mutationFn: async (body: RuleInput) => {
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
    return <p role="status">The rule is gone. nixie asks you again.</p>;
  }

  const isPending = undo.isPending || narrow.isPending;
  const error = undo.error ?? narrow.error;

  return (
    <Stack aria-label="Rule added" gap="tight" role="group">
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
        <Inline>
          <Pressable
            disabled={isPending}
            kind="plain"
            label="Undo"
            onClick={() => {
              undo.mutate();
            }}
            size="small"
          />
          {places.length > 1 ? (
            <Pressable
              disabled={isPending}
              kind="plain"
              label="Edit"
              onClick={() => {
                setUnticked(new Set());
              }}
              size="small"
            />
          ) : null}
        </Inline>
      ) : (
        <>
          <TickGroup legend="Places it covers">
            {places.map((place) => (
              <TickRow
                isDisabled={isPending}
                isTicked={!unticked.has(place.text)}
                key={place.text}
                label={place.text}
                onTick={(checked) => {
                  const rest = [...unticked].filter((text) => text !== place.text);
                  const next = checked ? rest : [...rest, place.text];

                  setUnticked(new Set(next));
                }}
              />
            ))}
          </TickGroup>
          {narrowed === null ? (
            <p>
              Keep at least one place, and a site when the rule names one. Without them the rule
              would cover more, so undo it instead.
            </p>
          ) : null}
          <Inline>
            <Pressable
              disabled={isPending || narrowed === null || unticked.size === 0}
              kind="sky"
              label="Save"
              onClick={() => {
                if (narrowed !== null) {
                  narrow.mutate(narrowed);
                }
              }}
              size="small"
            />
            <Pressable
              disabled={isPending}
              kind="plain"
              label="Cancel"
              onClick={() => {
                setUnticked(null);
              }}
              size="small"
            />
          </Inline>
        </>
      )}
      <PressWait press={press} />
      {error === null ? null : <ErrorNote>{describeChangeError(error)}</ErrorNote>}
    </Stack>
  );
}

function describeChangeError(error: unknown): string {
  return match(readRefusalCode(error))
    .with('stale', () => 'The rule changed since, so nothing was changed here. Open it in Rules.')
    .with('missing', () => 'The rule is gone already, or no longer in force.')
    .otherwise(() => describePressError('The rule did not change.', error));
}
