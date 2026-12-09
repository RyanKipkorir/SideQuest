import { View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { cn } from '@/lib/utils';
import type { Checkpoint } from '@/services/types';
import { colors } from '@/theme/tokens';

/**
 * Lightweight route thumbnail: projects checkpoints into a box and draws the path.
 * Used where a live Mapbox view would be too heavy (sheets, cards).
 */
export function RoutePreview({ checkpoints, height = 140, className }: { checkpoints: Checkpoint[]; height?: number; className?: string }) {
  const W = 320;
  const H = height;
  const pad = 28;
  const lats = checkpoints.map((c) => c.location.latitude);
  const lngs = checkpoints.map((c) => c.location.longitude);
  const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const sx = (lng: number) => pad + ((lng - minLng) / (maxLng - minLng || 1)) * (W - pad * 2);
  const sy = (lat: number) => H - pad - ((lat - minLat) / (maxLat - minLat || 1)) * (H - pad * 2);
  const pts = checkpoints.map((c) => [sx(c.location.longitude), sy(c.location.latitude)] as const);
  const d = pts.map(([x, y], i) => (i === 0 ? `M${x},${y}` : `Q${(pts[i - 1][0] + x) / 2 + 14},${(pts[i - 1][1] + y) / 2 - 10} ${x},${y}`)).join(' ');

  return (
    <View className={cn('overflow-hidden rounded-card', className)} style={{ height }}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice">
        <Rect x={0} y={0} width={W} height={H} fill={colors.mapLand} />
        <Path d={`M0,${H * 0.72} C${W * 0.3},${H * 0.6} ${W * 0.6},${H * 0.95} ${W},${H * 0.8} L${W},${H} L0,${H} Z`} fill={colors.mapPark} />
        <Path d={`M${W * 0.75},0 C${W * 0.7},${H * 0.3} ${W * 0.9},${H * 0.4} ${W * 0.85},${H}`} stroke={colors.mapWater} strokeWidth={10} fill="none" />
        <Path d={`M0,${H * 0.35} L${W},${H * 0.25}`} stroke={colors.mapRoad} strokeWidth={6} />
        <Path d={`M${W * 0.3},0 L${W * 0.4},${H}`} stroke={colors.mapRoad} strokeWidth={4} />
        <Path d={d} stroke={colors.secondary} strokeWidth={3} strokeDasharray="6 5" fill="none" strokeLinecap="round" />
        {pts.map(([x, y], i) => {
          const last = i === pts.length - 1;
          const reached = checkpoints[i].reached;
          return (
            <Circle key={i} cx={x} cy={y} r={last ? 9 : 6} fill={reached || last ? colors.primary : colors.white} stroke={colors.secondary} strokeWidth={2.5} />
          );
        })}
      </Svg>
    </View>
  );
}
