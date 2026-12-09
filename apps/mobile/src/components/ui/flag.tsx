import * as React from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import WorldFlag from 'react-world-flags';
import { Buffer } from 'buffer';
import { cn } from '@/lib/utils';

const cache = new Map<string, string | null>();

/**
 * react-world-flags renders a web <img> with an SVG data URI. Its component is a pure
 * function (no hooks), so we call it to get that URI and draw the SVG with react-native-svg,
 * which works on iOS, Android and web alike.
 */
function flagXml(code: string): string | null {
  const key = code.toUpperCase();
  if (cache.has(key)) return cache.get(key)!;
  let xml: string | null = null;
  try {
    const el = (WorldFlag as unknown as (p: { code: string }) => { props?: { src?: string } } | null)({ code: key });
    const src = el?.props?.src;
    if (src?.startsWith('data:image/svg+xml;base64,')) xml = Buffer.from(src.slice(26), 'base64').toString('utf8');
    else if (src?.startsWith('data:image/svg+xml,')) xml = decodeURIComponent(src.slice(19));
  } catch {
    xml = null;
  }
  cache.set(key, xml);
  return xml;
}

type FlagProps = { code: string; size?: number; shape?: 'circle' | 'rect'; className?: string };

/** Country flag by ISO 3166-1 alpha-2 code. Circle by default, to sit beside text and avatars. */
export function Flag({ code, size = 28, shape = 'circle', className }: FlagProps) {
  const xml = flagXml(code);
  const w = shape === 'circle' ? size : Math.round(size * 1.4);
  return (
    <View
      className={cn('items-center justify-center overflow-hidden border border-border bg-muted', shape === 'circle' ? 'rounded-full' : 'rounded-[4px]', className)}
      style={{ width: w, height: size }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {xml ? <SvgXml xml={xml} width={shape === 'circle' ? size * 1.5 : w} height={size} preserveAspectRatio="xMidYMid slice" /> : null}
    </View>
  );
}
