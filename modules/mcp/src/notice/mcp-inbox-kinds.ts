import type { InboxKind } from '@heynixie/tasks/inbox';
import { renderToolChangeNote } from './render-tool-change-note';

// The inbox record of a changed, dropped or returned tool, which the server adds when the mcp
// section is set. A change applies at once, so its note waits for the next step of each task that
// holds the tool and wakes nothing.
export const mcpInboxKinds: readonly InboxKind[] = [
  { kind: 'tool_changed', wakes: () => false, render: renderToolChangeNote },
];
