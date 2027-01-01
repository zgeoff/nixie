import type { NixieClient } from '@heynixie/contract';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../design/pressable/pressable.tsx';
import { SlippedCard } from '../design/slipped-card/slipped-card.tsx';
import { Wordmark } from '../design/wordmark/wordmark.tsx';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { ThemePicker } from '../shell/theme-picker.tsx';

export interface EnrolFormProps {
  readonly client: NixieClient;

  // why the owner sees the form, such as a session that ended
  readonly notice: string | null;
  readonly onEnrolled: () => void;
}

interface Attempt {
  readonly clientActionID: string;
  readonly code: string;
  readonly deviceName: string;
}

const page = css({
  marginInline: 'auto',
  maxWidth: '30rem',
  paddingInline: '5',
  paddingBlock: 'clamp(1rem, 8dvh, 6rem)',
  display: 'flex',
  flexDirection: 'column',
  gap: '6',
  overflowWrap: 'anywhere',
});

// Enrols this browser with a code from nixie enrol-code. nixie answers with an HttpOnly session
// cookie, so the tab never holds the token. A retry of the same code and name reuses its action ID,
// so a lost answer can't enrol the browser twice.
export function EnrolForm(props: EnrolFormProps): ReactNode {
  const [code, setCode] = useState('');
  const [deviceName, setDeviceName] = useState('Browser');
  const [isPending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const lastAttempt = useRef<Attempt | undefined>(undefined);

  const enrol = async (attempt: Attempt): Promise<void> => {
    setPending(true);
    setError(null);

    try {
      await props.client.session.enrol({ ...attempt, tokenDelivery: 'cookie' });

      props.onEnrolled();
    } catch (error_) {
      setError(error_);
      setPending(false);
    }
  };

  return (
    <main className={page}>
      <div className={pageStyles.rowHeader}>
        <Wordmark size="small" />
        <ThemePicker />
      </div>
      <SlippedCard variant="panel">
        <div className={css({ display: 'grid', gap: '4', padding: { base: '4', md: '6' } })}>
          <h1 className={pageStyles.subheading}>Enrol this browser</h1>
          {props.notice === null ? null : <p role="status">{props.notice}</p>}
          <form
            className={pageStyles.stack}
            onSubmit={(event) => {
              event.preventDefault();

              lastAttempt.current = buildAttempt(
                lastAttempt.current,
                code.trim(),
                deviceName.trim(),
              );

              void enrol(lastAttempt.current);
            }}
          >
            <label className={pageStyles.field}>
              Enrolment code
              <input
                autoComplete="one-time-code"
                onChange={(event) => {
                  setCode(event.target.value);
                }}
                required
                value={code}
              />
            </label>
            <label className={pageStyles.field}>
              Device name
              <input
                onChange={(event) => {
                  setDeviceName(event.target.value);
                }}
                required
                value={deviceName}
              />
            </label>
            <p className={pageStyles.muted}>
              Run nixie enrol-code on the host for a code. It works once, for 15 minutes. For a
              screen on a wall, press Get a code on the Screens page of a browser that is signed in
              to nixie.
            </p>
            <Pressable type="submit" kind="sky" size="large" label="Enrol" disabled={isPending} />
          </form>
          {error === null ? null : <p role="alert">{describeRequestError(error)}</p>}
        </div>
      </SlippedCard>
    </main>
  );
}

function buildAttempt(last: Attempt | undefined, code: string, deviceName: string): Attempt {
  if (last?.code === code && last.deviceName === deviceName) {
    return last;
  }

  return { clientActionID: crypto.randomUUID(), code, deviceName };
}
