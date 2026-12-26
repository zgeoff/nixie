import type { ReactNode } from 'react';
import { ComputerPage } from './computer-page.tsx';
import { startScreenViewer } from './start-screen-viewer.ts';

// The computer's page with the real viewer, which is large and which no other page needs.
export function LiveComputer(): ReactNode {
  return <ComputerPage startViewer={startScreenViewer} />;
}
