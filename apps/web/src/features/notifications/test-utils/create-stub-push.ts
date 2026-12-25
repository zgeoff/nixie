import type { BrowserPush, HeldPush, PushRegistration } from '../types.ts';

export interface StubPush {
  readonly push: BrowserPush;

  // What the browser holds, which a test changes and the page's presses do.
  readonly browser: { held: HeldPush };

  // The user's answer to the browser's own prompt. It starts as yes.
  readonly permission: { answer: 'granted' | 'denied' | 'dismissed' };

  // What the browser fails to say what it holds with, or null.
  readonly reading: { failure: Error | null };

  // What the browser's push service fails the next registration with, or null.
  readonly service: { failure: Error | null };
}

const REGISTRATION: PushRegistration = {
  endpoint: 'https://push.example.test/send/shed-tablet',
  keys: { p256dh: 'shed-tablet-key', auth: 'shed-tablet-secret' },
};

// A stand-in for the browser's own push, which registers with an invented push service.
export function createStubPush(): StubPush {
  const browser: { held: HeldPush } = { held: { kind: 'off' } };
  const permission: StubPush['permission'] = { answer: 'granted' };
  const reading: StubPush['reading'] = { failure: null };
  const service: StubPush['service'] = { failure: null };

  return {
    browser,
    permission,
    reading,
    service,
    push: {
      readHeld: () =>
        reading.failure === null ? Promise.resolve(browser.held) : Promise.reject(reading.failure),
      register: (publicKey) => {
        if (permission.answer !== 'granted') {
          browser.held = { kind: permission.answer === 'denied' ? 'blocked' : 'off' };

          return Promise.resolve(null);
        }

        if (service.failure !== null) {
          return Promise.reject(service.failure);
        }

        browser.held = { kind: 'held', registration: REGISTRATION, publicKey };

        return Promise.resolve(REGISTRATION);
      },
      unregister: () => {
        browser.held = { kind: 'off' };

        return Promise.resolve();
      },
    },
  };
}
