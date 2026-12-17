import type { ReactNode } from 'react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { SignedInApp } from './app/signed-in-app.tsx';
import { buildBrowserClient } from './client/build-browser-client.ts';
import { documentBody } from './components/document-body.ts';
import { EnrolForm } from './session/enrol-form.tsx';
import { SessionWait } from './session/session-wait.tsx';
import { useSession } from './session/use-session.ts';
import { themeStorageKey } from './theme/theme-storage-key.ts';
import { updateDocumentTheme } from './theme/update-document-theme.ts';
import { startPlatformTimer } from './utils/start-platform-timer.ts';

updateDocumentTheme(themeStorageKey);

const root = globalThis.document.querySelector('#root');

invariant(root, 'index.html holds the root element');

globalThis.document.body.className = documentBody;

// a bare fetch reference loses its `this` in a browser, so wrap it
const client = buildBrowserClient((url, init) => fetch(url, init));

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

function App(): ReactNode {
  const session = useSession(client, startPlatformTimer);

  return match(session.state)
    .with({ kind: 'checking' }, () => null)
    .with({ kind: 'waiting' }, (waiting) => (
      <SessionWait onRetry={session.checkAgain} text={waiting.text} />
    ))
    .with({ kind: 'signed-out' }, (signedOut) => (
      <EnrolForm client={client} notice={signedOut.notice} onEnrolled={session.markSignedIn} />
    ))
    .with({ kind: 'signed-in' }, (signedIn) => (
      <SignedInApp
        client={client}
        key={signedIn.generation}
        now={readNow}
        onSignedOut={session.markSignedOut}
      />
    ))
    .exhaustive();
}

function readNow(): number {
  return Date.now();
}
