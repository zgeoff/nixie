import type { WakeMailSource } from '@heynixie/triggers/wake';
import { createSlot } from '../feature/create-slot';

export const mailSource = createSlot<WakeMailSource>();
