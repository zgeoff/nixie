// The viewer receives keydown on the canvas. Stop the period before it gets there.
// Moving focus out of the desktop releases the modifiers the viewer already received.
export function focusHandBack(event: KeyboardEvent, button: HTMLButtonElement | null): void {
  if (
    button === null ||
    button.disabled ||
    event.code !== 'Period' ||
    !event.ctrlKey ||
    !event.altKey ||
    event.shiftKey ||
    event.metaKey ||
    event.getModifierState('AltGraph') ||
    event.isComposing
  ) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  button.focus();
}
