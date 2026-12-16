import type { ReactNode } from 'react';
import { useState } from 'react';
import { ThemePicker } from '../components/theme-picker.tsx';
import { css } from '../styled-system/css';

export interface SignInFormProps {
  readonly onSignIn: (token: string) => void;

  // set when nixie refused the last token
  readonly isRefused: boolean;
}

const page = css({
  marginInline: 'auto',
  maxWidth: 'md',
  padding: '4',
  '& > label': { marginBottom: '4' },
});

const heading = css({ fontSize: 'xl', fontWeight: 'bold', marginBottom: '4' });

const fields = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  '& input': {
    backgroundColor: 'surface',
    borderColor: 'borderStrong',
    borderWidth: '1px',
    display: 'block',
    padding: '2',
    width: 'full',
  },
  '& button': { borderColor: 'borderStrong', borderWidth: '1px', paddingBlock: '2' },
});

const hint = css({ color: 'textMuted', fontSize: 'sm' });

export function SignInForm(props: SignInFormProps): ReactNode {
  const [token, setToken] = useState('');

  return (
    <main className={page}>
      <ThemePicker />
      <h1 className={heading}>Sign in to nixie</h1>
      <form
        className={fields}
        onSubmit={(event) => {
          event.preventDefault();
          props.onSignIn(token.trim());
        }}
      >
        <label>
          Owner token
          <input
            autoComplete="current-password"
            onChange={(event) => {
              setToken(event.target.value);
            }}
            required
            type="password"
            value={token}
          />
        </label>
        <p className={hint}>This tab keeps the token until you close it or sign out.</p>
        <button type="submit">Sign in</button>
      </form>
      {props.isRefused ? (
        <p role="alert">nixie refused that token. Check it, then sign in again.</p>
      ) : null}
    </main>
  );
}
