import { onlineManager } from '@tanstack/react-query';
import { act } from '@testing-library/react';

// Takes the browser offline and back online, which reads again what the page shows.
export function reconnectBrowser(): void {
  act(() => {
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
  });
}
