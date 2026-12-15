import type { ComputerHandler } from '@heynixie/wire/computer';
import { match } from 'ts-pattern';

export interface ComputerHandlers {
  readonly browser: ComputerHandler;
  readonly shell: ComputerHandler;
}

// One guest answers for the whole computer: the page requests go to the browser, and a command and
// the files go to the terminal.
export function makeComputerHandler(handlers: ComputerHandlers): ComputerHandler {
  return (request, askScan, askScanText, askCardFramesPicked) => {
    const handler = match(request.op)
      .with('run', 'readFile', 'writeFile', () => handlers.shell)
      .with(
        'open',
        'navigate',
        'reload',
        'read',
        'tabURL',
        'element',
        'screenFocus',
        'screenshot',
        'scroll',
        'injectSolution',
        'act',
        'origin',
        'total',
        'inspect',
        'fill',
        'clearSite',
        'close',
        'download',
        'desktopShot',
        'screenScroll',
        'screenBind',
        'screenAct',
        'takeoverBegin',
        'takeoverEnd',
        () => handlers.browser,
      )
      .exhaustive();

    return handler(request, askScan, askScanText, askCardFramesPicked);
  };
}
