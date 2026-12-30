import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../../styled-system/css';
import { useMicrophoneAccess } from '../../../system/microphone/use-microphone-access.ts';

const control = css({ color: 'textMuted', fontSize: 'sm' });

const steps = css({
  listStyleType: 'decimal',
  marginBlock: '1',
  maxWidth: 'sm',
  paddingInlineStart: '5',
});

// Your phone's keyboard types what you say only while the page may use the microphone, and asks for it
// nowhere itself. This asks once, and records nothing.
export function VoiceTypingControl(): ReactNode {
  const microphone = useMicrophoneAccess();

  return match(microphone.access)
    .with('checking', () => null)
    .with('unknown', 'not-asked', 'asking', (access) => (
      <button
        className={control}
        disabled={access === 'asking'}
        onClick={microphone.request}
        type="button"
      >
        {access === 'asking' ? 'Asking for the microphone…' : 'Turn on voice typing'}
      </button>
    ))
    .with('on', () => (
      <p className={control} role="status">
        Voice typing on
      </p>
    ))
    .with('blocked', 'refused', (access) => (
      <details className={control}>
        <summary>
          {access === 'blocked' ? 'Voice typing blocked' : 'Voice typing needs microphone access'}
        </summary>
        <ol className={steps}>
          <li>
            Allow the microphone for this site in your browser or web app settings. On iPhone or
            iPad, open the site in Safari, then open Website Settings from the page menu and set
            Microphone to Allow. On Android, open Chrome’s Settings, then Site settings, then
            Microphone. Select this site under Blocked and tap Allow.
          </li>
          <li>
            If access is still blocked, allow the microphone for your browser or app in your device
            settings. On Android, open the device’s Settings and tap Apps. Select your browser or
            installed app, tap Permissions, then Microphone, and allow access.
          </li>
        </ol>
        <button onClick={microphone.request} type="button">
          Try again
        </button>
      </details>
    ))
    .with('failed', () => (
      <p className={control} role="alert">
        The microphone did not start.{' '}
        <button onClick={microphone.request} type="button">
          Try again
        </button>
      </p>
    ))
    .with('unavailable', () => <p className={control}>Voice typing needs nixie over HTTPS.</p>)
    .exhaustive();
}
