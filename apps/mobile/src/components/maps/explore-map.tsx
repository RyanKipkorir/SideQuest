import * as React from 'react';
import { View } from 'react-native';
import Mapbox from '@rnmapbox/maps';
import type { LatLng } from '@/services/types';
import { MapPin, type MapMarkerData } from './map-marker';

export type ExploreMapProps = {
  markers: MapMarkerData[];
  selectedId?: string;
  onSelect: (id: string | undefined) => void;
  center: LatLng;
  user?: LatLng;
  recenterKey?: number;
  /** Called when the map settles, with the visible area as [west, south, east, north]. */
  onViewportChange?: (bbox: [number, number, number, number]) => void;
};

const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN;
if (token) Mapbox.setAccessToken(token);

/**
 * Native map (iOS/Android dev build). Light Mapbox style to match the app's light theme.
 * Web uses explore-map.web.tsx.
 */
export function ExploreMap({ markers, selectedId, onSelect, center, user, recenterKey, onViewportChange }: ExploreMapProps) {
  const camera = React.useRef<Mapbox.Camera>(null);
  React.useEffect(() => {
    if (recenterKey && user) camera.current?.setCamera({ centerCoordinate: [user.longitude, user.latitude], zoomLevel: 13, animationDuration: 600 });
  }, [recenterKey, user]);

  return (
    <View style={{ flex: 1 }}>
      <Mapbox.MapView
        style={{ flex: 1 }}
        styleURL={Mapbox.StyleURL.Light}
        logoEnabled={false}
        attributionPosition={{ top: 8, left: 8 }}
        scaleBarEnabled={false}
        compassEnabled={false}
        onPress={() => onSelect(undefined)}
        onMapIdle={(state) => {
          const { ne, sw } = state.properties.bounds;
          onViewportChange?.([Math.min(sw[0], ne[0]), Math.min(sw[1], ne[1]), Math.max(sw[0], ne[0]), Math.max(sw[1], ne[1])]);
        }}
      >
        <Mapbox.Camera ref={camera} defaultSettings={{ centerCoordinate: [center.longitude, center.latitude], zoomLevel: 11.5 }} />
        <Mapbox.LocationPuck puckBearingEnabled pulsing={{ isEnabled: true }} />
        {markers.map((m) => (
          <Mapbox.MarkerView key={m.id} coordinate={[m.location.longitude, m.location.latitude]} anchor={{ x: 0.5, y: 1 }} allowOverlap>
            <MapPin marker={m} selected={m.id === selectedId} onPress={() => onSelect(m.id)} />
          </Mapbox.MarkerView>
        ))}
      </Mapbox.MapView>
    </View>
  );
}
