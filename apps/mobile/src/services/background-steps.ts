/**
 * LIVE (Android): keeps today's step count fresh while SideQuest is closed.
 *
 * Android does not deliver pedometer events to a closed app, so the phone's own step record in
 * Health Connect is the source while closed. This background task (expo-background-task, WorkManager)
 * runs about every 15 minutes when Android allows it, reads Health Connect's total for today, and saves
 * it on the phone. When the app opens, the step counter starts from that saved total and the pedometer
 * takes over live; the total is then sent to the SideQuest API as usual.
 *
 * Android may delay or skip runs (battery saver, vendor limits), and stops them if the user force-stops
 * the app; they resume the next time the app opens.
 */
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { healthConnectStatus, healthConnectStepsToday } from './health-connect';

export const STEPS_TASK = 'sidequest-background-steps';
export const STEP_STORAGE_PREFIX = 'sidequest.steps.';
const LAST_RUN_KEY = 'sidequest.steps.backgroundLastRun';

function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Saves Health Connect's total for today if it is higher than what the phone already has. */
export async function refreshStepsFromHealthConnect(): Promise<number | null> {
  if ((await healthConnectStatus()) !== 'connected') return null;
  const steps = await healthConnectStepsToday();
  if (steps == null) return null;
  const key = STEP_STORAGE_PREFIX + dayKey();
  const saved = Number((await AsyncStorage.getItem(key)) ?? 0) || 0;
  if (steps > saved) await AsyncStorage.setItem(key, String(steps));
  await AsyncStorage.setItem(LAST_RUN_KEY, new Date().toISOString());
  return Math.max(steps, saved);
}

// Must be defined at module scope (imported from the root layout) so it exists when Android wakes the app.
if (Platform.OS === 'android') {
  TaskManager.defineTask(STEPS_TASK, async () => {
    try {
      await refreshStepsFromHealthConnect();
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

export type BackgroundStepsState = { available: boolean; registered: boolean; lastRun: string | null };

/** Registers the task (idempotent). Called once when the app starts. */
export async function registerBackgroundSteps(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const status = await BackgroundTask.getStatusAsync();
  if (status !== BackgroundTask.BackgroundTaskStatus.Available) return;
  if (await TaskManager.isTaskRegisteredAsync(STEPS_TASK)) return;
  await BackgroundTask.registerTaskAsync(STEPS_TASK, { minimumInterval: 15 });
}

export async function backgroundStepsState(): Promise<BackgroundStepsState> {
  if (Platform.OS !== 'android') return { available: false, registered: false, lastRun: null };
  const status = await BackgroundTask.getStatusAsync().catch(() => BackgroundTask.BackgroundTaskStatus.Restricted);
  return {
    available: status === BackgroundTask.BackgroundTaskStatus.Available,
    registered: await TaskManager.isTaskRegisteredAsync(STEPS_TASK).catch(() => false),
    lastRun: await AsyncStorage.getItem(LAST_RUN_KEY).catch(() => null),
  };
}
