import type { Page } from 'playwright-core';
import { DISPLAY_HEIGHT, DISPLAY_WIDTH } from '../desktop/constants.ts';
import { PICTURE_QUALITY } from '../page/take-picture.ts';
import { buildKeyNames } from '../screen/build-key-names.ts';
import type { DesktopDriver } from '../screen/types.ts';

const WHEEL_STEP_PIXELS = 100;
const STUB_WINDOW_ID = 'stub-browser';

// The desktop of the test build, which has no display: one browser window the size of the display,
// whose page is the newest tab. Pointer and key events go to that page, and the picture is the page's
// own. It lets every screen tool run where no display exists.
export function makeStubDriver(listPages: () => readonly Page[]): DesktopDriver {
  const readPage = (): Page => {
    const page = listPages().at(-1);

    if (page === undefined) {
      throw new Error('the browser has no page open');
    }

    return page;
  };

  return {
    readWindows: () =>
      Promise.resolve({
        windows: [
          {
            id: STUB_WINDOW_ID,
            kind: 'browser',
            x: 0,
            y: 0,
            width: DISPLAY_WIDTH,
            height: DISPLAY_HEIGHT,
          },
        ],
        activeID: STUB_WINDOW_ID,
      }),
    readTitle: async () => {
      const page = readPage();

      const title = await page.title();

      // Chromium titles a page that has no title with its address, without the scheme
      const shown = title === '' ? page.url().replace(/^https?:\/\//u, '') : title;

      return `${shown} - Chromium`;
    },
    probeShown: (page) => Promise.resolve(page === readPage()),
    capture: () => readPage().screenshot({ type: 'jpeg', quality: PICTURE_QUALITY }),
    click: (x, y, button) => readPage().mouse.click(x, y, { button }),
    scroll: async (x, y, steps) => {
      const page = readPage();

      await page.mouse.move(x, y);
      await page.mouse.wheel(0, steps * WHEEL_STEP_PIXELS);
    },
    typeText: (text) => readPage().keyboard.type(text),
    pressChord: (chord) => readPage().keyboard.press(buildKeyNames(chord, 'browser')),
  };
}
