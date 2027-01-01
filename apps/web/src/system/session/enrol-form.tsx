import type { NixieClient } from '@heynixie/contract';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../design/pressable/pressable.tsx';
import { TextField } from '../design/text-field/text-field.tsx';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { ThemePicker } from '../shell/theme-picker.tsx';
import { AccessPanel } from './access-panel.tsx';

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
    <main>
      <AccessPanel
        heading="Enrol this browser"
        besideWordmark={<ThemePicker />}
        below={
          <p className={pageStyles.muted}>
            For a screen on a wall, press <strong>Get a code</strong> on the Screens page of a
            browser that is signed in to nixie.
          </p>
        }
      >
        {props.notice === null ? null : (
          <p role="status" className={pageStyles.muted}>
            {props.notice}
          </p>
        )}
        <form
          className={pageStyles.stack}
          onSubmit={(event) => {
            event.preventDefault();

            lastAttempt.current = buildAttempt(lastAttempt.current, code.trim(), deviceName.trim());
            void enrol(lastAttempt.current);
          }}
        >
          <TextField
            label="Enrolment code"
            autoComplete="one-time-code"
            hint={
              <>
                Run <code>nixie enrol-code</code> on the host for a code. It works once, for 15
                minutes.
              </>
            }
            placeholder="Enter your code"
            onChange={(event) => {
              setCode(event.target.value);
            }}
            required
            value={code}
          />
          <TextField
            label="Device name"
            placeholder="Kitchen tablet"
            hint="Choose a name you’ll recognise in Devices."
            onChange={(event) => {
              setDeviceName(event.target.value);
            }}
            required
            value={deviceName}
          />
          {error === null ? null : (
            <p
              role="alert"
              className={css({
                textStyle: 'noteStrong',
                borderInlineStartWidth: '4px',
                borderColor: 'bright.pink',
                paddingInlineStart: '2',
              })}
            >
              {describeRequestError(error)}
            </p>
          )}
          <Pressable
            type="submit"
            kind="sky"
            size="large"
            label="Enrol"
            disabled={isPending}
            aria-busy={isPending}
          />
        </form>
      </AccessPanel>
    </main>
  );
}

function buildAttempt(last: Attempt | undefined, code: string, deviceName: string): Attempt {
  if (last?.code === code && last.deviceName === deviceName) {
    return last;
  }

  return { clientActionID: crypto.randomUUID(), code, deviceName };
}
