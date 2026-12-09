import { LogBox } from 'react-native';

/**
 * Dev-only warnings from libraries (not our code). Loaded from index.ts before anything else, because
 * several fire while modules load. Left visible, the LogBox bar overlaps bottom buttons and eats taps.
 */
LogBox.ignoreLogs([
  'ImageBackground is deprecated',
  '[Reanimated] Reduced motion setting is enabled',
  'initializeWaasClientsForEagerRecovery', // surfaced in the UI instead (Me → "Verify this device")
  'Require cycle:',
]);
