// Closing an inline menu can move the next button between press and release.
// Let the click reach that button. Keyboard focus still dismisses a menu on its own. With a trigger,
// Escape dismisses it too, and the trigger takes the focus.
export function subscribeToDismissal(
  panel: HTMLElement | null,
  dismiss: () => void,
  trigger?: HTMLElement | null,
): () => void {
  const outside = (event: Event): void => {
    if (
      event.target instanceof Node &&
      panel?.contains(event.target) === false &&
      trigger?.contains(event.target) !== true
    ) {
      dismiss();
    }
  };

  let isPressing = false;

  const startPress = (): void => {
    isPressing = true;
  };

  const endPress = (): void => {
    isPressing = false;
  };

  const focus = (event: FocusEvent): void => {
    if (!isPressing) {
      outside(event);
    }
  };

  const escape = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) {
      dismiss();
      trigger?.focus({ preventScroll: true });
    }
  };

  const document = panel?.ownerDocument;

  document?.addEventListener('pointerdown', startPress, true);
  document?.addEventListener('pointerup', endPress, true);
  document?.addEventListener('pointercancel', endPress, true);
  document?.addEventListener('click', outside, true);
  document?.addEventListener('focusin', focus, true);

  if (trigger !== undefined && trigger !== null) {
    document?.addEventListener('keydown', escape);
  }

  return () => {
    document?.removeEventListener('pointerdown', startPress, true);
    document?.removeEventListener('pointerup', endPress, true);
    document?.removeEventListener('pointercancel', endPress, true);
    document?.removeEventListener('click', outside, true);
    document?.removeEventListener('focusin', focus, true);
    document?.removeEventListener('keydown', escape);
  };
}
