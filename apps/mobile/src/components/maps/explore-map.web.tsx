import * as React from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, G, Path, Rect, Text as SvgText } from 'react-native-svg';
import { colors, fonts } from '@/theme/tokens';
import type { ExploreMapProps } from './explore-map';
import { MapPin, UserDot } from './map-marker';

/**
 * WEB PREVIEW FALLBACK — not a real map.
 * @rnmapbox/maps is native-only, so the browser preview draws a stylised Nairobi
 * (Karura, Nairobi NP, Ngong Road) and projects markers onto it. Native builds use Mapbox.
 */
const BOUNDS = { north: -1.215, south: -1.42, west: 36.62, east: 36.92 };

export function ExploreMap({ markers, selectedId, onSelect, user }: ExploreMapProps) {
  const { width, height } = useWindowDimensions();
  const project = (lat: number, lng: number) => ({
    x: ((lng - BOUNDS.west) / (BOUNDS.east - BOUNDS.west)) * width,
    y: ((BOUNDS.north - lat) / (BOUNDS.north - BOUNDS.south)) * height,
  });
  const W = width;
  const H = height;
  const p = (lat: number, lng: number) => {
    const { x, y } = project(lat, lng);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  };

  return (
    <View style={{ flex: 1, overflow: 'hidden', backgroundColor: colors.mapLand }}>
      <Pressable style={{ position: 'absolute', inset: 0 } as object} onPress={() => onSelect(undefined)} accessibilityLabel="Map" />
      <Svg width={W} height={H} pointerEvents="none" style={{ position: 'absolute' }}>
        <Rect width={W} height={H} fill={colors.mapLand} />
        {/* Karura Forest */}
        <Path d={`M${p(-1.222, 36.818)} L${p(-1.224, 36.85)} L${p(-1.252, 36.852)} L${p(-1.256, 36.826)} Z`} fill={colors.mapPark} />
        {/* Nairobi National Park */}
        <Path d={`M${p(-1.33, 36.76)} L${p(-1.32, 36.87)} L${p(-1.41, 36.9)} L${p(-1.42, 36.78)} Z`} fill={colors.mapPark} />
        {/* Ngong forest */}
        <Path d={`M${p(-1.37, 36.62)} L${p(-1.36, 36.68)} L${p(-1.42, 36.69)} L${p(-1.42, 36.62)} Z`} fill={colors.mapPark} />
        {/* Nairobi River */}
        <Path d={`M${p(-1.26, 36.62)} C${p(-1.27, 36.72)} ${p(-1.29, 36.78)} ${p(-1.282, 36.83)} S${p(-1.27, 36.9)} ${p(-1.26, 36.92)}`} stroke={colors.mapWater} strokeWidth={7} fill="none" />
        {/* Arterials */}
        <G stroke={colors.mapRoad} strokeLinecap="round" fill="none">
          <Path d={`M${p(-1.29, 36.82)} L${p(-1.31, 36.75)} L${p(-1.36, 36.66)}`} strokeWidth={9} />
          <Path d={`M${p(-1.29, 36.82)} L${p(-1.215, 36.84)}`} strokeWidth={9} />
          <Path d={`M${p(-1.29, 36.82)} L${p(-1.33, 36.92)}`} strokeWidth={9} />
          <Path d={`M${p(-1.29, 36.82)} L${p(-1.26, 36.92)}`} strokeWidth={6} />
          <Path d={`M${p(-1.29, 36.82)} L${p(-1.25, 36.7)} L${p(-1.215, 36.66)}`} strokeWidth={6} />
          <Path d={`M${p(-1.31, 36.75)} L${p(-1.25, 36.77)} L${p(-1.23, 36.82)}`} strokeWidth={4} />
          <Path d={`M${p(-1.36, 36.72)} L${p(-1.34, 36.82)} L${p(-1.31, 36.88)}`} strokeWidth={4} />
        </G>
        {/* District labels */}
        <G fill={colors.mutedForeground} fontFamily={fonts.sansSemiBold} fontSize={11} opacity={0.75}>
          {[
            ['CBD', -1.292, 36.826],
            ['Westlands', -1.262, 36.8],
            ['Kilimani', -1.302, 36.785],
            ['Karen', -1.33, 36.71],
            ['Eastlands', -1.285, 36.885],
            ['Ngong Hills', -1.395, 36.655],
            ['Karura', -1.238, 36.84],
          ].map(([n, la, ln]) => {
            const { x, y } = project(la as number, ln as number);
            return (
              <SvgText key={n as string} x={x} y={y} textAnchor="middle">
                {n as string}
              </SvgText>
            );
          })}
        </G>
        <Circle cx={W - 14} cy={H - 14} r={0} />
      </Svg>

      {user
        ? (() => {
            const { x, y } = project(user.latitude, user.longitude);
            return (
              <View pointerEvents="none" style={{ position: 'absolute', left: x - 24, top: y - 24 }}>
                <UserDot />
              </View>
            );
          })()
        : null}

      {markers.map((m) => {
        const { x, y } = project(m.location.latitude, m.location.longitude);
        if (x < -20 || x > W + 20 || y < -20 || y > H + 20) return null;
        return (
          <View key={m.id} style={{ position: 'absolute', left: x - 20, top: y - 50, zIndex: m.id === selectedId ? 10 : 1 }}>
            <MapPin marker={m} selected={m.id === selectedId} onPress={() => onSelect(m.id)} />
          </View>
        );
      })}
    </View>
  );
}
