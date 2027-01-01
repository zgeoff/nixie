import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../../styled-system/css';
import { Disclosure } from '../../../system/design/disclosure/disclosure.tsx';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { useMicrophoneAccess } from '../../../system/microphone/use-microphone-access.ts';

const control = css({ color: 'textMuted', fontSize: 'sm' });
const voice = css({ display: 'grid', justifyItems: 'start', gap: '2' });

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
      <div className={voice}>
        <Pressable
          icon="mic"
          kind="sky"
          size="small"
          disabled={access === 'asking'}
          onClick={microphone.request}
          type="button"
          label={access === 'asking' ? 'Asking for the microphone…' : 'Turn on voice typing'}
        />
        <p className={control}>Use your keyboard’s microphone to type a message.</p>
      </div>
    ))
    .with('on', () => (
      <div className={voice}>
        <p className={css({ textStyle: 'noteStrong' })} role="status">
          Voice typing on
        </p>
        <p className={control}>Tap the microphone on your keyboard to dictate.</p>
      </div>
    ))
    .with('blocked', 'refused', (access) => (
      <Disclosure
        className={control}
        label={
          access === 'blocked' ? 'Voice typing blocked' : 'Voice typing needs microphone access'
        }
      >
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
        <Pressable kind="plain" size="small" label="Try again" onClick={microphone.request} />
      </Disclosure>
    ))
    .with('failed', () => (
      <div className={voice} role="alert">
        <p className={control}>The microphone did not start. </p>
        <Pressable kind="plain" size="small" label="Try again" onClick={microphone.request} />
      </div>
    ))
    .with('unavailable', () => <p className={control}>Voice typing needs nixie over HTTPS.</p>)
    .exhaustive();
}
