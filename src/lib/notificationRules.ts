import type { Device } from './installRules';

// Gerüst zu Issue #117; der Inhalt folgt nach den Tests.
export type DeviceState = Device & { supported: boolean; permission: NotificationPermission; registered: boolean };
export type NotificationStep = 'not-apple' | 'not-installed' | 'too-old' | 'denied' | 'off' | 'on';
export const NOTIFICATION_MESSAGES: Partial<Record<NotificationStep, string>> = {};

/** Gerüst. */
export function notificationStep(state: DeviceState): NotificationStep | null {
  return state && null;
}
