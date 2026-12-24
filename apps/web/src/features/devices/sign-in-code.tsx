import type { OutputOf } from '@heynixie/contract';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useRef } from 'react';
import { css } from '../../styled-system/css';
import { NoAnswerError } from '../../system/act/no-answer-error.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { useSecretPress } from '../../system/act/use-secret-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';

// Makes a code that signs one more browser in. The code sits in this part alone, so leaving the page
// drops it.
export function SignInCode(): ReactNode {
  const press = useSecretPress('devices.issue-code');

  // kept after a lost answer, so the next press replaces the code that nobody saw
  const unanswered = useRef<string | null>(null);

  const issue = useMutation({
    mutationFn: async () => {
      const clientActionID = unanswered.current ?? crypto.randomUUID();

      unanswered.current = clientActionID;

      try {
        const answer = await runForValue(press, { clientActionID });

        unanswered.current = null;

        return answer;
      } catch (error) {
        if (!(error instanceof NoAnswerError)) {
          unanswered.current = null;
        }

        throw error;
      }
    },
    gcTime: 0,
  });

  return (
    <section aria-label="Sign in another browser" className={pageStyles.stack}>
      <button
        className={pageStyles.button}
        disabled={issue.isPending}
        onClick={() => {
          issue.mutate();
        }}
        type="button"
      >
        {issue.data === undefined ? 'Sign in another browser' : 'Get a new code'}
      </button>
      <PressWait press={press} />
      {issue.data === undefined ? null : <CodeAnswer answer={issue.data} />}
      {issue.isError ? (
        <p role="alert">{describePressError('The code did not come.', issue.error)}</p>
      ) : null}
    </section>
  );
}

interface CodeAnswerProps {
  readonly answer: OutputOf<'devices.issue-code'>;
}

const codeText = css({ display: 'block', fontFamily: 'mono', fontSize: '2xl' });

function CodeAnswer(props: CodeAnswerProps): ReactNode {
  const answer = props.answer;

  if (answer.kind === 'reused') {
    return <p role="status">That code was used or has ended. Get a new one.</p>;
  }

  return (
    <div>
      <p>
        Open {globalThis.location.origin} in the other browser and type this code. It works once,
        until <ShownTime atMs={answer.expiresAtMs} />.
      </p>
      <output aria-label="Enrolment code" className={codeText}>
        {answer.code}
      </output>
      <p className={pageStyles.muted}>
        That browser can then do all that this one can. Signing this one out from another browser
        ends it too. A code you got before this one still works until its own time.
      </p>
    </div>
  );
}
