export type HapticPattern = 'tap' | 'operator' | 'action' | 'success' | 'error';

const HAPTIC_DURATIONS: Record<HapticPattern, number | number[]> = {
  tap: 14,
  operator: 22,
  action: 28,
  success: [24, 35, 44],
  error: [40, 30, 40],
};

let globalHapticEnabled = true;

export function setGlobalHapticEnabled(enabled: boolean): void {
  globalHapticEnabled = enabled;
}

export function isGlobalHapticEnabled(): boolean {
  return globalHapticEnabled;
}

export function isVibrationSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

export function triggerHaptic(
  pattern: HapticPattern = 'tap',
  enabled: boolean = globalHapticEnabled
): void {
  if (!enabled || !isVibrationSupported()) return;
  try {
    navigator.vibrate(HAPTIC_DURATIONS[pattern]);
  } catch {
    // Ignore environments where vibrate is blocked before user gesture or unsupported
  }
}
