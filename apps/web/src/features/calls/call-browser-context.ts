import { createContext } from 'react';
import { openCallAudio } from './sound/open-call-audio.ts';
import { startCallTone } from './sound/start-call-tone.ts';
import type { CallBrowser } from './types.ts';

const browserCall: CallBrowser = {
  openAudio: openCallAudio,
  startTone: startCallTone,
};

export const CallBrowserContext = createContext<CallBrowser>(browserCall);
