/**
 * Bar chart in the shadcn/ui chart style (rounded bars, dashed reference line, tooltip on the active bar),
 * drawn with react-native-svg since shadcn's Recharts charts are web-only.
 */
import * as React from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';
import { Text } from '@/components/ui/text';
import { formatNumber } from '@/lib/utils';
import { fonts } from '@/theme/tokens';

export type BarDatum = { label: string; value: number; hint?: string };

type Props = {
  data: BarDatum[];
  goal?: number;
  height?: number;
  /** Bars at or over the goal, and the active bar. */
  barColor: string;
  /** Bars under the goal. */
  mutedBarColor: string;
  goalColor: string;
  labelColor: string;
  activeLabelColor: string;
  /** Index highlighted by default (today). */
  defaultActive?: number;
};

const TOP = 28; // room for the tooltip
const BOTTOM = 22; // room for the day labels

export function StepsBarChart({ data, goal, height = 180, barColor, mutedBarColor, goalColor, labelColor, activeLabelColor, defaultActive }: Props) {
  const [width, setWidth] = React.useState(0);
  const [active, setActive] = React.useState<number | undefined>(defaultActive);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  const max = Math.max(goal ?? 0, ...data.map((d) => d.value), 1) * 1.08;
  const plotH = height - TOP - BOTTOM;
  const slot = data.length ? width / data.length : 0;
  const barW = Math.min(34, slot * 0.62);
  const y = (v: number) => TOP + plotH - (v / max) * plotH;
  const shown = active != null ? data[active] : undefined;

  return (
    <View onLayout={onLayout} style={{ height }} accessibilityRole="image" accessibilityLabel={data.map((d) => `${d.hint ?? d.label}: ${d.value} steps`).join(', ')}>
      {width > 0 ? (
        <Svg width={width} height={height}>
          {data.map((d, i) => {
            const h = Math.max(d.value > 0 ? 6 : 3, (d.value / max) * plotH);
            const x = i * slot + (slot - barW) / 2;
            const on = i === active || (goal != null && d.value >= goal);
            return (
              <Rect
                key={i}
                x={x}
                y={TOP + plotH - h}
                width={barW}
                height={h}
                rx={Math.min(10, barW / 2)}
                fill={on ? barColor : mutedBarColor}
                opacity={active == null || i === active ? 1 : 0.9}
              />
            );
          })}
          {goal != null ? (
            <>
              <Line x1={0} x2={width} y1={y(goal)} y2={y(goal)} stroke={goalColor} strokeWidth={1.5} strokeDasharray="5 5" />
              <SvgText x={0} y={y(goal) - 6} fill={goalColor} fontSize={11} fontFamily={fonts.sansMedium}>
                {`Goal ${goal >= 1000 ? `${+(goal / 1000).toFixed(1)}k` : goal}`}
              </SvgText>
            </>
          ) : null}
          {data.map((d, i) => (
            <SvgText
              key={`l${i}`}
              x={i * slot + slot / 2}
              y={height - 4}
              fill={i === active ? activeLabelColor : labelColor}
              fontSize={12}
              fontWeight={i === active ? '700' : '500'}
              textAnchor="middle"
            >
              {d.label}
            </SvgText>
          ))}
        </Svg>
      ) : null}
      {/* Tap targets over each bar. */}
      <View className="absolute inset-0 flex-row">
        {data.map((d, i) => (
          <Pressable key={i} className="flex-1" onPress={() => setActive(i)} accessibilityRole="button" accessibilityLabel={`${d.hint ?? d.label}: ${formatNumber(d.value)} steps`} />
        ))}
      </View>
      {shown && active != null && width > 0 ? (
        <View
          pointerEvents="none"
          className="absolute items-center rounded-full bg-card px-2.5 py-1"
          style={{ top: 0, left: Math.min(width - 96, Math.max(0, active * slot + slot / 2 - 48)), width: 96 }}
        >
          <Text variant="meta" numberOfLines={1}>
            {formatNumber(shown.value)} steps
          </Text>
        </View>
      ) : null}
    </View>
  );
}
