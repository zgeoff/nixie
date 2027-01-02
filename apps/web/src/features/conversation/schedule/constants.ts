export const SCHEDULED_THREADS_PATH = '/threads/scheduled';
export const SCHEDULED_THREADS_MODULE = 'scheduled-threads';

export const FREQUENCIES = [
  { value: 'minutely', label: 'By the minute', unit: 'Minutes' },
  { value: 'hourly', label: 'Hourly', unit: 'Hours' },
  { value: 'daily', label: 'Daily', unit: 'Days' },
  { value: 'weekly', label: 'Weekly', unit: 'Weeks' },
  { value: 'monthly', label: 'Monthly', unit: 'Months' },
  { value: 'yearly', label: 'Yearly', unit: 'Years' },
] as const;

export const WEEKDAYS = [
  { value: 'mon', label: 'Monday' },
  { value: 'tue', label: 'Tuesday' },
  { value: 'wed', label: 'Wednesday' },
  { value: 'thu', label: 'Thursday' },
  { value: 'fri', label: 'Friday' },
  { value: 'sat', label: 'Saturday' },
  { value: 'sun', label: 'Sunday' },
] as const;
