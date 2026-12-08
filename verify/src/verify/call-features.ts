import { buildFeatureFiles } from './build-feature-files';

// The features that run a call on the fake speech layer, which the registry lists after the coding
// session.
export const callFeatures = [
  {
    name: 'call-hand-off',
    summary: 'Hand a question off in a call',
    ...buildFeatureFiles('call-hand-off'),
  },
  {
    name: 'call-screen',
    summary: 'Start a call and hang up',
    ...buildFeatureFiles('call-screen'),
  },
  {
    name: 'call-device-show',
    summary: "Show an answer on the call's device",
    ...buildFeatureFiles('call-device-show'),
  },
];

// what the call-step action does with each step
export const callStepSummary =
  'Play one step of a call on the fake speech layer: --step start starts a call and connects it, --step prepare queues the replies that the conversation wakes on the call take, for a call that the browser starts, --step hand-off has the speech layer hand off one question, whose model reply waits, --step hold moves the clock past the hold time and waits for the holding line, --step release lets the reply go, --step propose has the speech layer hand off one request to the call that the browser started, whose model reply proposes a memory item that waits for approval, and waits for the answer, --step show has the speech layer hand off one request, whose model reply lists the devices, puts a week of plans on the device the list marks as the call device and says it has done so, --step ring stores a browser subscription on the push service of the test build, has the turn of the conversation ring through call.ring, and waits for the one push of the ring, whose link names the ringing call, --step hang-up hangs the call up, and --step read changes nothing. Each step returns the call ID, which is null for a call that the browser started, and every call that nixie made on the speech layer';
