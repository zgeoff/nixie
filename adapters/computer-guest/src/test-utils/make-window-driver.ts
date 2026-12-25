import type { DesktopDriver, DesktopWindow } from '../screen/types.ts';

export interface WindowDriver extends DesktopDriver {
  // each input that reached the display, in order
  readonly inputs: string[];
}

export interface WindowDriverOptions {
  readonly windows: readonly DesktopWindow[];
  readonly activeID: string | null;

  // the desktop gives no picture
  readonly isBlind?: boolean;
}

const ONE_PIXEL_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

// A desktop of fixed windows that notes each input and shows none of its effects.
export function makeWindowDriver(options: WindowDriverOptions): WindowDriver {
  const inputs: string[] = [];

  const note = (input: string): Promise<void> => {
    inputs.push(input);

    return Promise.resolve();
  };

  return {
    inputs,
    readWindows: () => Promise.resolve(options),
    readTitle: (id) => Promise.resolve(`window ${id}`),
    probeShown: () => Promise.resolve(false),
    capture: () =>
      options.isBlind === true
        ? Promise.reject(new Error('no picture'))
        : Promise.resolve(Buffer.from(ONE_PIXEL_PNG, 'base64')),
    click: (x, y, button) => note(`click ${button} ${String(x)} ${String(y)}`),
    scroll: (x, y, steps) => note(`scroll ${String(x)} ${String(y)} ${String(steps)}`),
    typeText: (text) => note(`type ${text}`),
    pressChord: (chord) => note(`press ${chord.join('+')}`),
  };
}
