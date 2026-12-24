import { createContext } from 'react';
import type { FinishSignIn } from './types.ts';

export const SignInFinishContext = createContext<FinishSignIn | null>(null);
