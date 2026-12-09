/**
 * LIVE (Android only): today's steps from Health Connect, the phone's shared health store. Unlike the
 * pedometer, it keeps counting while SideQuest is closed, as long as some app records steps into it
 * (Google Fit, Samsung Health, Fitbit, or the phone itself on newer Android versions).
 *
 * Only builds made after react-native-health-connect was added have the native module; older dev
 * builds report 'unsupported' and the app keeps using the pedometer.
 */
import { Platform, TurboModuleRegistry } from 'react-native';

export type HealthConnectStatus = 'unsupported' | 'not-installed' | 'needs-permission' | 'connected';

type HC = typeof import('react-native-health-connect');
let mod: HC | null | undefined;

function load(): HC | null {
  if (mod !== undefined) return mod;
  if (Platform.OS !== 'android' || !TurboModuleRegistry.get('HealthConnect')) return (mod = null);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  mod = require('react-native-health-connect') as HC;
  return mod;
}

const STEPS_READ = { accessType: 'read', recordType: 'Steps' } as const;
let initialized = false;

async function ready(hc: HC): Promise<boolean> {
  const status = await hc.getSdkStatus();
  if (status !== hc.SdkAvailabilityStatus.SDK_AVAILABLE) return false;
  if (!initialized) initialized = await hc.initialize();
  return initialized;
}

export async function healthConnectStatus(): Promise<HealthConnectStatus> {
  const hc = load();
  if (!hc) return 'unsupported';
  try {
    if (!(await ready(hc))) return 'not-installed';
    const granted = await hc.getGrantedPermissions();
    return granted.some((p) => 'recordType' in p && p.recordType === 'Steps' && p.accessType === 'read') ? 'connected' : 'needs-permission';
  } catch {
    return 'unsupported';
  }
}

/** Shows the Health Connect permission screen for reading steps. Returns the new status. */
export async function connectHealthConnect(): Promise<HealthConnectStatus> {
  const hc = load();
  if (!hc) return 'unsupported';
  if (!(await ready(hc))) {
    hc.openHealthConnectSettings();
    return 'not-installed';
  }
  await hc.requestPermission([STEPS_READ]);
  return healthConnectStatus();
}

/** Steps recorded in Health Connect from local midnight until now, or null if it cannot be read. */
export async function healthConnectStepsToday(): Promise<number | null> {
  const hc = load();
  if (!hc) return null;
  try {
    if (!(await ready(hc))) return null;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const result = await hc.aggregateRecord({
      recordType: 'Steps',
      timeRangeFilter: { operator: 'between', startTime: start.toISOString(), endTime: new Date().toISOString() },
    });
    return Math.max(0, Math.round(result.COUNT_TOTAL ?? 0));
  } catch {
    return null;
  }
}
