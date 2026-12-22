import type { PageView } from '../types.ts';

// The page in a browser. As the user leaves it, pagehide comes while the document still counts as
// visible, and as Back shows it again, pageshow comes last. So the page is off screen between the two,
// whatever the document says.
export const browserPageView: PageView = {
  isShown: isDocumentVisible,
  subscribe: (onChange) => {
    const state = { hasLeft: false };

    const handleVisibility = (): void => {
      onChange(!state.hasLeft && isDocumentVisible());
    };

    const handleLeave = (): void => {
      state.hasLeft = true;

      handleVisibility();
    };

    const handleReturn = (): void => {
      state.hasLeft = false;

      handleVisibility();
    };

    globalThis.document.addEventListener('visibilitychange', handleVisibility);
    globalThis.addEventListener('pagehide', handleLeave);
    globalThis.addEventListener('pageshow', handleReturn);

    return () => {
      globalThis.document.removeEventListener('visibilitychange', handleVisibility);
      globalThis.removeEventListener('pagehide', handleLeave);
      globalThis.removeEventListener('pageshow', handleReturn);
    };
  },
};

function isDocumentVisible(): boolean {
  return globalThis.document.visibilityState === 'visible';
}
