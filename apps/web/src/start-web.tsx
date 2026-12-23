import type { NixieClient } from '@heynixie/contract';
import type { ReactNode } from 'react';
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { buildBrowserClient } from './system/client/build-browser-client.ts';
import { pickUsableModules } from './system/modules/pick-usable-modules.ts';
import type { WebModule } from './system/modules/types.ts';
import { EnrolForm } from './system/session/enrol-form.tsx';
import { SessionWait } from './system/session/session-wait.tsx';
import { useSession } from './system/session/use-session.ts';
import { documentBody } from './system/shell/document-body.ts';
import { SignedInApp } from './system/shell/signed-in-app.tsx';
import { themeStorageKey } from './system/theme/theme-storage-key.ts';
import { updateDocumentTheme } from './system/theme/update-document-theme.ts';
import { startPlatformTimer } from './system/utils/start-platform-timer.ts';

export interface WebOptions {
  // the pages of this distribution's features, in the order the bar lists them
  readonly modules: readonly WebModule[];
}

// Starts the web client in the page that the build made. A distribution's web entry calls it once.
export function startWeb(options: WebOptions): void {
  updateDocumentTheme(themeStorageKey);

  const root = globalThis.document.querySelector('#root');

  invariant(root, 'index.html holds the root element');

  globalThis.document.body.className = documentBody;

  // a bare fetch reference loses its `this` in a browser, so wrap it
  const client = buildBrowserClient((url, init) => fetch(url, init));

  createRoot(root).render(
    <StrictMode>
      <App client={client} modules={options.modules} />
    </StrictMode>,
  );
}

interface AppProps {
  readonly client: NixieClient;
  readonly modules: readonly WebModule[];
}

function App(props: AppProps): ReactNode {
  const client = props.client;
  const session = useSession(client, startPlatformTimer);
  const [isNewlySignedIn, setNewlySignedIn] = useState(false);

  return match(session.state)
    .with({ kind: 'checking' }, () => null)
    .with({ kind: 'waiting' }, (waiting) => (
      <SessionWait onRetry={session.checkAgain} text={waiting.text} />
    ))
    .with({ kind: 'signed-out' }, (signedOut) => (
      <EnrolForm
        client={client}
        notice={signedOut.notice}
        onEnrolled={() => {
          setNewlySignedIn(true);

          session.checkAgain();
        }}
      />
    ))
    .with({ kind: 'signed-in' }, (signedIn) => (
      <SignedInApp
        client={client}
        isNewlySignedIn={isNewlySignedIn}
        key={signedIn.generation}
        modules={pickUsableModules(props.modules, signedIn.heldOperations)}
        now={readNow}
        onSignedOut={session.markSignedOut}
        sessionID={signedIn.sessionID}
        you={signedIn.you}
      />
    ))
    .exhaustive();
}

function readNow(): number {
  return Date.now();
}
