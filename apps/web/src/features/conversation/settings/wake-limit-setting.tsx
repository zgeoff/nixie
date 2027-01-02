import {
  Inline,
  Loading,
  Note,
  Notice,
  Pressable,
  Section,
  Stack,
  TextField,
} from '@heynixie/design-system';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ActionFailureError } from '../../../system/act/action-failure-error.ts';
import { PressError } from '../../../system/act/press-error.tsx';
import { InlineLink } from '../../../system/links/inline-link.ts';

interface WakeLimitSettingProps {
  readonly limit: { readonly times: number; readonly isDamaged: boolean };
  readonly isCatchingUp: boolean;
  readonly readFailure?: ReactNode;
  readonly writeLimit: (times: number) => Promise<void>;
  readonly waitingForPress?: ReactNode;
}

export function WakeLimitSetting(props: WakeLimitSettingProps): ReactNode {
  const current = props.limit.times;
  const [draft, setDraft] = useState<string | null>(null);
  const hasReadFailure = props.readFailure !== undefined && props.readFailure !== null;
  const text = draft ?? (hasReadFailure ? '' : String(current));
  const times = parseWakeLimit(text);

  const write = useMutation({
    mutationFn: props.writeLimit,
    onSuccess: () => {
      setDraft(null);
    },
  });

  const hasChange = props.limit.isDamaged || times !== current;
  const asked = write.error instanceof ActionFailureError && write.error.result.kind === 'asked';
  const isReady = !props.isCatchingUp && !hasReadFailure;
  const isSaved = write.isSuccess && !hasReadFailure && !props.limit.isDamaged;
  const canWrite = times !== null && hasChange && isReady && !write.isPending && !asked;

  return (
    <Section title="Messages between agents">
      {props.readFailure ?? (
        <p>
          Agents can wake each other <strong>{formatWakeLimit(current)}</strong>, even across
          threads.
          {current === 0 ? null : (
            <>
              {' '}
              At the limit, nixie saves their next message without waking anyone. Your next message
              starts a new count.
            </>
          )}
        </p>
      )}
      {props.limit.isDamaged && !hasReadFailure ? (
        <div role="alert">
          <Notice tone="pink">
            nixie can’t read the number you set, so it uses {current} until you set it again.
          </Notice>
        </div>
      ) : null}
      <form
        aria-label="Messages between agents"
        onSubmit={(event) => {
          event.preventDefault();

          if (canWrite) {
            write.mutate(times);
          }
        }}
      >
        <Stack gap="tight">
          <TextField
            error={
              times === null && !hasReadFailure
                ? 'Write a whole number, or 0 for no limit.'
                : undefined
            }
            hint="Enter 0 for no limit. Changes apply to new messages in all threads."
            inputMode="numeric"
            label="Wake limit"
            onChange={(event) => {
              setDraft(event.target.value);

              write.reset();
            }}
            readOnly={write.isPending}
            value={text}
          />
          <Inline>
            <Pressable
              disabled={!canWrite}
              kind="sky"
              label={write.isPending ? 'Saving…' : 'Save'}
              size="medium"
              type="submit"
            />
            {isSaved ? (
              <Note role="status">
                {write.variables === current
                  ? 'Saved.'
                  : 'The limit changed again. Check the current value above.'}
              </Note>
            ) : null}
          </Inline>
          {props.isCatchingUp && !hasReadFailure ? <Loading>Checking the limit…</Loading> : null}
          {props.waitingForPress}
          {asked && hasChange ? (
            <p role="status">
              Review this change in <InlineLink to="/approvals">Approvals</InlineLink>.
            </p>
          ) : null}
          {asked ? null : <PressError error={write.error}>The setting did not change.</PressError>}
        </Stack>
      </form>
    </Section>
  );
}

function parseWakeLimit(text: string): number | null {
  const trimmed = text.trim();
  const times = Number(trimmed);

  return /^\d+$/u.test(trimmed) && Number.isSafeInteger(times) ? times : null;
}

function formatWakeLimit(times: number): string {
  if (times === 0) {
    return 'without a limit';
  }

  return times === 1 ? 'once' : `up to ${String(times)} times in a row`;
}
