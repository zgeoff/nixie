import type { ReactNode } from 'react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { conversationModule } from './features/conversation/conversation-module.ts';
import { devicesModule } from './features/devices/devices-module.ts';
import { filesModule } from './features/files/files-module.ts';
import { memoryModule } from './features/memory/memory-module.tsx';
import { notebookModule } from './features/notebook/notebook-module.tsx';
import { remindersModule } from './features/reminders/reminders-module.ts';
import { rulesModule } from './features/rules/rules-module.tsx';
import { tasksModule } from './features/tasks/tasks-module.ts';
import { buildBrowserClient } from './system/client/build-browser-client.ts';
import type { WebModule } from './system/modules/types.ts';
import { EnrolForm } from './system/session/enrol-form.tsx';
import { SessionWait } from './system/session/session-wait.tsx';
import { useSession } from './system/session/use-session.ts';
import { documentBody } from './system/shell/document-body.ts';
import { SignedInApp } from './system/shell/signed-in-app.tsx';
import { themeStorageKey } from './system/theme/theme-storage-key.ts';
import { updateDocumentTheme } from './system/theme/update-document-theme.ts';
import { startPlatformTimer } from './system/utils/start-platform-timer.ts';

// The content modules this build includes, in the order the bar lists them.
const modules: readonly WebModule[] = [
  conversationModule,
  devicesModule,
  filesModule,
  notebookModule,
  remindersModule,
  tasksModule,
  memoryModule,
  rulesModule,
];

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
      <EnrolForm client={client} notice={signedOut.notice} onEnrolled={session.checkAgain} />
    ))
    .with({ kind: 'signed-in' }, (signedIn) => (
      <SignedInApp
        client={client}
        key={signedIn.generation}
        modules={modules}
        now={readNow}
        onSignedOut={session.markSignedOut}
        you={signedIn.you}
      />
    ))
    .exhaustive();
}

function readNow(): number {
  return Date.now();
}
