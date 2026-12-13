import type { ScreenPixels } from './read-screen-pixels';

// Nothing sent yet means the server may hold another size.
export function pickPixelsToSend(
  sent: ScreenPixels | null,
  current: ScreenPixels,
): ScreenPixels | null {
  const isSame =
    sent !== null &&
    sent.width === current.width &&
    sent.height === current.height &&
    sent.pixelRatio === current.pixelRatio &&
    sent.theme === current.theme;

  return isSame ? null : current;
}
