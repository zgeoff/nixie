import type { ReactNode } from 'react';
import { ComputerPage } from './computer-page.tsx';
import { startScreenViewer } from './start-screen-viewer.ts';

// Keep the viewer out of the initial client bundle.
export function LiveComputer(): ReactNode {
  return <ComputerPage startViewer={startScreenViewer} />;
}
