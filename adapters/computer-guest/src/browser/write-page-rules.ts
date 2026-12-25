import { join } from 'node:path';
import type { TerminalAccount } from '../shell/terminal-account.ts';
import { writeProfileFile } from './write-profile-file.ts';

const RULES_FILE = 'rules.json';

const MANIFEST = {
  manifest_version: 3,
  name: 'nixie page rules',
  version: '1',
  permissions: ['declarativeNetRequestWithHostAccess'],
  host_permissions: ['<all_urls>'],
  declarative_net_request: {
    rule_resources: [{ id: 'pages', enabled: true, path: RULES_FILE }],
  },
};

// Every address stays open, because the gate holds each request. It can't hold a WebRTC call, which
// sends a relay of the page's choosing any text as a username. Each blank frame or tab and each
// document that a page writes takes over the page's rule.
const PAGE_RULES = [
  {
    id: 1,
    action: {
      type: 'modifyHeaders',
      responseHeaders: [
        {
          header: 'Connection-Allowlist',
          operation: 'set',
          value: '("*://*:*/*");redirects=allow;webrtc=block',
        },
      ],
    },
    condition: { resourceTypes: ['main_frame', 'sub_frame', 'object'] },
  },
];

// Writes the browser extension that gives every page the rule against calls, and answers with its
// folder. Chromium reads the rule before a debugger can change the headers of a page, so only an
// extension or the site itself can set it.
export async function writePageRules(profile: string, account: TerminalAccount): Promise<string> {
  const folder = join(profile, 'nixie-page-rules');

  await writeProfileFile(join(folder, 'manifest.json'), JSON.stringify(MANIFEST), account);
  await writeProfileFile(join(folder, RULES_FILE), JSON.stringify(PAGE_RULES), account);

  return folder;
}
