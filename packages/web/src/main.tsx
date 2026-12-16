import type { ReactNode } from 'react';
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import invariant from 'tiny-invariant';
import { SignedInApp } from './app/signed-in-app.tsx';
import { documentBody } from './components/document-body.ts';
import { SignInForm } from './sign-in/sign-in-form.tsx';
import { useOwnerToken } from './sign-in/use-owner-token.ts';
import { themeStorageKey } from './theme/theme-storage-key.ts';
import { updateDocumentTheme } from './theme/update-document-theme.ts';

updateDocumentTheme(themeStorageKey);

const root = globalThis.document.querySelector('#root');

invariant(root, 'index.html holds the root element');

globalThis.document.body.className = documentBody;

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

function App(): ReactNode {
  const owner = useOwnerToken();
  const [isRefused, setRefused] = useState(false);

  if (owner.token === null) {
    return (
      <SignInForm
        isRefused={isRefused}
        onSignIn={(token) => {
          setRefused(false);

          owner.setToken(token);
        }}
      />
    );
  }

  return (
    <SignedInApp
      key={owner.token}
      onSignOut={(refused) => {
        setRefused(refused);

        owner.clearToken();
      }}
      token={owner.token}
    />
  );
}
