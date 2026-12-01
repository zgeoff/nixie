import { buildFeatureFiles } from './build-feature-files';

// The features that sign in, send a message and approve what the assistant proposes, which the
// registry lists first.
export const startFeatures = [
  {
    name: 'sign-in-enrol',
    summary: 'Enrol a browser',
    ...buildFeatureFiles('sign-in-enrol'),
  },
  {
    name: 'chat-turn',
    summary: 'Send a message and see the reply',
    ...buildFeatureFiles('chat-turn'),
  },
  {
    name: 'memory-approval',
    summary: 'Approve a proposed memory',
    ...buildFeatureFiles('memory-approval'),
  },
  {
    name: 'policy-proposal',
    summary: 'Approve a call an ask rule held',
    ...buildFeatureFiles('policy-proposal'),
  },
  {
    name: 'rule-condition',
    summary: 'Approve a conditional rule',
    ...buildFeatureFiles('rule-condition'),
  },
];
