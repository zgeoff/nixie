import { join } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import invariant from 'tiny-invariant';

interface StubWindow {
  readonly name: string;
  readonly url: string;
  readonly isControlled: boolean;
}

interface NoticeTap {
  readonly notification: { readonly data: { readonly link: string }; readonly close: () => void };
  readonly waitUntil: (work: Promise<void>) => void;
}

interface WindowSearch {
  readonly includeUncontrolled?: boolean;
}

const workerPath = join(import.meta.dir, '../../../../public/service-worker.js');

// Runs the worker that the app ships, in a scope whose windows answer as a browser's do: a search
// leaves out an uncontrolled window unless asked for it, and an uncontrolled window refuses to
// navigate. The steps list what the worker did, in order.
export async function startServiceWorker(windows: readonly StubWindow[]) {
  const steps: string[] = [];

  const listeners = new Map<string, (event: NoticeTap) => void>();

  const buildClient = (window: StubWindow) => {
    const client = {
      url: window.url,
      navigate: (link: string) => {
        if (!window.isControlled) {
          return Promise.reject(new TypeError('the worker does not control the window'));
        }

        steps.push(`navigate ${window.name} to ${link}`);

        return Promise.resolve(client);
      },
      focus: () => {
        steps.push(`focus ${window.name}`);

        return Promise.resolve(client);
      },
    };

    return client;
  };

  const scope = createContext({
    URL,
    addEventListener: (kind: string, listener: (event: NoticeTap) => void) => {
      listeners.set(kind, listener);
    },
    clients: {
      matchAll: (search: WindowSearch) =>
        Promise.resolve(
          windows
            .filter((window) => window.isControlled || search.includeUncontrolled === true)
            .map((window) => buildClient(window)),
        ),
      openWindow: (link: string) => {
        steps.push(`open ${link}`);

        return Promise.resolve(null);
      },
    },
  });

  const source = await Bun.file(workerPath).text();

  runInContext(source, scope);

  return {
    steps,

    // Resolves once the work that the worker asked the browser to wait for is done.
    tapNotice: async (link: string): Promise<void> => {
      const listener = listeners.get('notificationclick');

      invariant(listener, 'the worker listens for a tap on a notice');

      const work: Promise<void>[] = [];

      listener({
        notification: {
          data: { link },
          close: () => {
            steps.push('close notice');
          },
        },
        waitUntil: (promise) => {
          work.push(promise);
        },
      });

      await Promise.all(work);
    },
  };
}
