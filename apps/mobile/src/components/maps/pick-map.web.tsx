import * as React from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '@/components/ui/text';
import type { PickMapProps } from './pick-map';

/**
 * WEB PREVIEW FALLBACK — not a real map. Mapbox is native-only; here a tap maps the square onto about
 * 4 km around the centre so the stepper can be tried in a browser.
 */
export function PickMap({ center, finish, checkpoints, onPick }: PickMapProps) {
  const [size, setSize] = React.useState({ w: 1, h: 1 });
  const SPAN = 0.04;
  const toXY = (p: { lat: number; lng: number }) => ({
    left: ((p.lng - center.lng) / SPAN + 0.5) * size.w,
    top: (0.5 - (p.lat - center.lat) / SPAN) * size.h,
  });
  return (
    <Pressable
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      onPress={(e) => {
        const { locationX: x, locationY: y } = e.nativeEvent;
        onPick({ lat: center.lat + (0.5 - y / size.h) * SPAN, lng: center.lng + (x / size.w - 0.5) * SPAN });
      }}
      style={{ flex: 1, borderRadius: 20, overflow: 'hidden' }}
      className="bg-muted"
      accessibilityLabel="Map preview"
    >
      <Text variant="meta" tone="muted" className="absolute left-3 top-3">Map preview (web) · tap to pin</Text>
      {checkpoints.map((c, i) => (
        <View key={i} pointerEvents="none" className="absolute h-7 w-7 items-center justify-center rounded-full bg-secondary" style={{ ...toXY(c), marginLeft: -14, marginTop: -14 }}>
          <Text variant="label" className="text-primary">{i + 1}</Text>
        </View>
      ))}
      {finish ? (
        <View pointerEvents="none" className="absolute h-9 w-9 items-center justify-center rounded-full bg-primary" style={{ ...toXY(finish), marginLeft: -18, marginTop: -18 }}>
          <Text variant="label">F</Text>
        </View>
      ) : null}
    </Pressable>
  );
}
