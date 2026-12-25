import { createContext } from 'react';
import { browserMicrophone } from './browser-microphone.ts';
import type { Microphone } from './types.ts';

export const MicrophoneContext = createContext<Microphone>(browserMicrophone);
