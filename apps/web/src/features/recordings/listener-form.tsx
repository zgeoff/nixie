import type { InputOf } from '@heynixie/contract';
import { FieldGrid, Inline, Pressable, Section, Stack, TextField } from '@heynixie/design-system';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { AccountControls } from '../../system/modules/account-controls.tsx';
import { AccountPicker } from '../../system/modules/account-picker.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatPrice } from './format-price.ts';
import { parsePrice } from './parse-price.ts';
import type { RecordingsRead } from './types.ts';

interface ListenerFormProps {
  readonly recordings: RecordingsRead;
}

type PriceField = 'dollarsPerSecond' | 'dollarsPerQuestion';

// What you changed and have not saved. An empty price asks for the suggested one.
interface ListenerDraft {
  readonly connectionID?: string | null;
  readonly provider?: string;
  readonly model?: string;
  readonly dollarsPerSecond?: string;
  readonly dollarsPerQuestion?: string;
}

// The model that listens, and the prices that the cost of each question comes from.
export function ListenerForm(props: ListenerFormProps): ReactNode {
  const recordings = props.recordings;
  const press = usePress('recordings.change', recordings);
  const queryClient = useQueryClient();
  const nixie = useNixieClient();
  const [draft, setDraft] = useState<ListenerDraft>({});

  const connectionID =
    draft.connectionID === undefined ? recordings.connectionID : draft.connectionID;

  const provider = draft.provider ?? recordings.provider;
  const model = draft.model ?? recordings.model;
  const second = draft.dollarsPerSecond ?? formatPrice(recordings.dollarsPerSecond);
  const question = draft.dollarsPerQuestion ?? formatPrice(recordings.dollarsPerQuestion);
  const dollarsPerSecond = readPrice(second);
  const dollarsPerQuestion = readPrice(question);

  // nixie picks its own model and prices for what a switch leaves out, so send what you see.
  const isSwitched = connectionID !== recordings.connectionID || model.trim() !== recordings.model;

  const changes =
    dollarsPerSecond === undefined || dollarsPerQuestion === undefined
      ? null
      : {
          ...(connectionID === recordings.connectionID ? {} : { connectionID }),
          ...(isSwitched ? { model: model.trim() } : {}),
          ...(isSwitched || dollarsPerSecond !== recordings.dollarsPerSecond
            ? { dollarsPerSecond }
            : {}),
          ...(isSwitched || dollarsPerQuestion !== recordings.dollarsPerQuestion
            ? { dollarsPerQuestion }
            : {}),
        };

  const [isRefused, setRefused] = useState(false);

  const change = useMutation({
    mutationFn: (input: InputOf<'recordings.change'>) => runOperation(press, input),
    onSuccess: (_, saved) => {
      queryClient.setQueryData(
        buildOperationQuery(nixie, 'recordings.read', {}).queryKey,
        (current) => (current === undefined ? undefined : mergeSaved(current, saved)),
      );
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('recordings.read') }),
  });

  const edit = (field: PriceField, value: string, normalize = false): void => {
    const saved = recordings[field];
    const baseline = formatPrice(saved);
    const submitted = change.isPending && change.variables[field] !== undefined;
    const equivalent = parsePrice(value) === saved;

    setDraft((previous) => {
      const next = { ...previous };

      if (!submitted && (value === baseline || (normalize && equivalent))) {
        delete next[field];
      } else {
        next[field] = value;
      }

      return next;
    });
  };

  const editChoice = (patch: Pick<ListenerDraft, 'connectionID' | 'provider' | 'model'>): void => {
    const saving = change.isPending ? change.variables : {};
    const isSubmitted = saving.connectionID !== undefined || saving.model !== undefined;

    setRefused(false);

    setDraft((previous) => {
      const next = { ...previous, ...patch, dollarsPerSecond: '', dollarsPerQuestion: '' };

      const isSaved =
        (next.connectionID === undefined || next.connectionID === recordings.connectionID) &&
        (next.model === undefined || next.model.trim() === recordings.model);

      return isSaved && !isSubmitted ? {} : next;
    });
  };

  const hasChanges = changes === null || Object.keys(changes).length > 0;
  const canSave = !change.isPending && model.trim() !== '' && hasChanges;
  const refusal = 'Enter a price in dollars, such as 0 or 0.009.';

  return (
    <>
      <Section title="Model and prices">
        <form
          aria-label="Model and prices"
          onSubmit={(event) => {
            event.preventDefault();

            if (!canSave) {
              return;
            }

            if (changes === null) {
              setRefused(true);

              return;
            }

            change.mutate(changes, {
              onSuccess: () => {
                setDraft((current) => dropSaved(current, draft));
              },
            });
          }}
        >
          <Stack>
            <FieldGrid>
              <AccountPicker
                connectionID={connectionID}
                onPick={(id, product, suggested) => {
                  editChoice({
                    connectionID: id,
                    ...(product === null ? {} : { provider: product }),
                    ...(product !== provider && suggested !== null ? { model: suggested } : {}),
                  });
                }}
                purpose="recordings"
              />
              <TextField
                autoCapitalize="none"
                autoComplete="off"
                hint="Another account or model clears the prices."
                label="Model"
                onChange={(event) => {
                  editChoice({ model: event.target.value });
                }}
                placeholder="Model ID"
                spellCheck={false}
                value={model}
              />
              <TextField
                autoComplete="off"
                error={isRefused && dollarsPerSecond === undefined ? refusal : undefined}
                hint="Blank takes the suggested price."
                inputMode="decimal"
                label="Dollars per second"
                onBlur={(event) => {
                  edit('dollarsPerSecond', event.target.value, true);
                }}
                onChange={(event) => {
                  edit('dollarsPerSecond', event.target.value);
                  setRefused(false);
                }}
                placeholder="0.009"
                value={second}
              />
              <TextField
                autoComplete="off"
                error={isRefused && dollarsPerQuestion === undefined ? refusal : undefined}
                hint="Blank takes the suggested price."
                inputMode="decimal"
                label="Dollars per question"
                onBlur={(event) => {
                  edit('dollarsPerQuestion', event.target.value, true);
                }}
                onChange={(event) => {
                  edit('dollarsPerQuestion', event.target.value);
                  setRefused(false);
                }}
                placeholder="0.01"
                value={question}
              />
            </FieldGrid>
            <Inline>
              <Pressable
                disabled={!canSave}
                kind="sky"
                label={change.isPending ? 'Saving…' : 'Save'}
                size="medium"
                type="submit"
              />
              {hasChanges ? (
                <Pressable
                  disabled={change.isPending}
                  kind="plain"
                  label="Cancel"
                  onClick={() => {
                    setDraft({});
                    setRefused(false);

                    change.reset();
                  }}
                  size="medium"
                />
              ) : null}
              {change.isSuccess && !hasChanges ? <p role="status">Saved.</p> : null}
            </Inline>
            <PressWait press={press} />
            <PressError error={change.error}>Nothing was changed.</PressError>
          </Stack>
        </form>
      </Section>
      {connectionID === null ? null : (
        <AccountControls account={{ connectionID }} purpose="recordings" />
      )}
    </>
  );
}

// The dollars you typed, null for a field you left blank, or undefined for a text that is no price.
function readPrice(text: string): number | null | undefined {
  return text.trim() === '' ? null : (parsePrice(text) ?? undefined);
}

// A suggested price shows once nixie answers with it.
function mergeSaved(current: RecordingsRead, saved: InputOf<'recordings.change'>): RecordingsRead {
  return {
    ...current,
    connectionID: saved.connectionID === undefined ? current.connectionID : saved.connectionID,
    model: saved.model ?? current.model,
    dollarsPerSecond: saved.dollarsPerSecond ?? current.dollarsPerSecond,
    dollarsPerQuestion: saved.dollarsPerQuestion ?? current.dollarsPerQuestion,
  };
}

// Keeps what you typed during a save. Its prices belong to the account and model beside them.
function dropSaved(current: ListenerDraft, saved: ListenerDraft): ListenerDraft {
  if (current.connectionID !== saved.connectionID || current.model !== saved.model) {
    return current;
  }

  const second = current.dollarsPerSecond;
  const question = current.dollarsPerQuestion;

  return {
    ...(second === undefined || second === saved.dollarsPerSecond
      ? {}
      : { dollarsPerSecond: second }),
    ...(question === undefined || question === saved.dollarsPerQuestion
      ? {}
      : { dollarsPerQuestion: question }),
  };
}
