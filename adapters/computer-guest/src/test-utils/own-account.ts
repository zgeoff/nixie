import type { TerminalAccount } from '../shell/terminal-account.ts';

// The account of a guest that runs outside its image: the guest's own user, with no limit of its own.
export const OWN_ACCOUNT: TerminalAccount = { wrap: (argv) => [...argv] };
