import type { WiredRead } from '@heynixie/kernel';
import type { SandboxesOptions } from '@heynixie/sandboxes';
import type { z } from 'zod';
import type { nixieEnvSchema } from './config/nixie-env-schema.ts';

export type NixieEnv = Readonly<Record<string, string | undefined>>;

// The one runtime that nixie's sandboxes run on, or a late one while its host is down.
export type NixieRuntime = SandboxesOptions['runtime'];

export type NixieEnvSettings = z.output<typeof nixieEnvSchema>;

// The thread that a call's own thread belongs to, and the inbox there of the agent on the call, or
// null for a thread that is no call's.
export type ReadCallParent = (
  wired: WiredRead,
  threadID: string,
) => Promise<{ readonly threadID: string; readonly agentInboxID: string } | null>;
