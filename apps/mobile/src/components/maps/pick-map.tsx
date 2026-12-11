import * as React from 'react';
import { View } from 'react-native';
import Mapbox from '@rnmapbox/maps';
import { Flag01Icon } from '@hugeicons/core-free-icons';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { colors } from '@/theme/tokens';

const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN;
if (token) Mapbox.setAccessToken(token);

export type PickPoint = { lat: number; lng: number };

export type PickMapProps = {
  /** Where the map opens: the creator's position when known. */
  center: PickPoint;
  finish: PickPoint | null;
  checkpoints: (PickPoint & { name: string })[];
  /** A tap on the map, in map coordinates. */
  onPick: (p: PickPoint) => void;
};

/** Native map for pinning a quest: tap to drop the finish or a checkpoint. A dashed line joins them in order. */
export function PickMap({ center, finish, checkpoints, onPick }: PickMapProps) {
  const route = [...checkpoints, ...(finish ? [finish] : [])];
  return (
    <View style={{ flex: 1, overflow: 'hidden', borderRadius: 20 }}>
      <Mapbox.MapView
        style={{ flex: 1 }}
        styleURL={Mapbox.StyleURL.Light}
        logoEnabled={false}
        scaleBarEnabled={false}
        compassEnabled={false}
        attributionPosition={{ bottom: 8, left: 8 }}
        onPress={(f) => {
          const [lng, lat] = f.geometry.coordinates;
          onPick({ lat, lng });
        }}
      >
        <Mapbox.Camera defaultSettings={{ centerCoordinate: [center.lng, center.lat], zoomLevel: 14 }} />
        <Mapbox.LocationPuck pulsing={{ isEnabled: true }} />
        {route.length > 1 ? (
          <Mapbox.ShapeSource id="quest-route" shape={{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: route.map((p) => [p.lng, p.lat]) } }}>
            <Mapbox.LineLayer id="quest-route-line" style={{ lineColor: colors.secondary, lineWidth: 3, lineDasharray: [2, 1.5] }} />
          </Mapbox.ShapeSource>
        ) : null}
        {checkpoints.map((c, i) => (
          <Mapbox.MarkerView key={`cp-${i}`} coordinate={[c.lng, c.lat]} anchor={{ x: 0.5, y: 0.5 }} allowOverlap>
            <View className="h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-secondary">
              <Text variant="label" className="text-primary">{i + 1}</Text>
            </View>
          </Mapbox.MarkerView>
        ))}
        {finish ? (
          <Mapbox.MarkerView coordinate={[finish.lng, finish.lat]} anchor={{ x: 0.5, y: 1 }} allowOverlap>
            <View className="items-center">
              <View className="h-11 w-11 items-center justify-center rounded-full border-2 border-white bg-primary">
                <Icon icon={Flag01Icon} color="primaryForeground" />
              </View>
              <View className="h-2 w-0.5 bg-secondary" />
            </View>
          </Mapbox.MarkerView>
        ) : null}
      </Mapbox.MapView>
    </View>
  );
}
