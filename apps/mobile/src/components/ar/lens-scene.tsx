/**
 * The Viro AR scene for the lens. Loaded only when the app build includes Viro's native code
 * (see ar-lens-screen.tsx), so importing @reactvision/react-viro here is safe.
 *
 * Viro renders scenes from its own navigator, so the screen hands data over through a small store
 * the scene subscribes to, rather than through props.
 */
import * as React from 'react';
import { ViroAmbientLight, ViroARScene, ViroText, ViroTrackingStateConstants } from '@reactvision/react-viro';
import { arPosition } from '@/services/ar-geo';

export type LensKind = 'merchant' | 'quest' | 'tag' | 'friend';

export interface LensItem {
  id: string;
  kind: LensKind;
  title: string;
  distanceM: number;
  bearing: number;
  row: number;
}

interface LensState {
  items: LensItem[];
  /** Compass heading when the AR session started; 0 when the scene is aligned to north (iOS). */
  heading: number;
  onSelect: (id: string) => void;
  onTracking: (normal: boolean) => void;
}

const listeners = new Set<() => void>();
let state: LensState = { items: [], heading: 0, onSelect: () => {}, onTracking: () => {} };

export const lensStore = {
  set(next: Partial<LensState>) {
    state = { ...state, ...next };
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  get: () => state,
};

const COLOR: Record<LensKind, string> = { merchant: '#FFB020', quest: '#7C5CFF', tag: '#22C55E', friend: '#38BDF8' };

function label(item: LensItem) {
  const d = item.distanceM < 1000 ? `${Math.round(item.distanceM)} m` : `${(item.distanceM / 1000).toFixed(1)} km`;
  return `${item.title}\n${d}`;
}

export function LensScene() {
  const s = React.useSyncExternalStore(lensStore.subscribe, lensStore.get);
  return (
    <ViroARScene onTrackingUpdated={(tracking) => s.onTracking(tracking === ViroTrackingStateConstants.TRACKING_NORMAL)}>
      <ViroAmbientLight color="#ffffff" />
      {s.items.map((item) => (
        <ViroText
          key={item.id}
          text={label(item)}
          position={arPosition(item.bearing, item.distanceM, s.heading, item.row)}
          width={3}
          height={1}
          scale={[1.2, 1.2, 1.2]}
          transformBehaviors={['billboard']}
          style={{ fontSize: 22, color: COLOR[item.kind], textAlign: 'center', textAlignVertical: 'center' }}
          outerStroke={{ type: 'DropShadow', width: 2, color: '#000000' }}
          onClick={() => s.onSelect(item.id)}
        />
      ))}
    </ViroARScene>
  );
}
