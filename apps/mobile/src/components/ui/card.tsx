import * as React from 'react';
import { View, type ViewProps } from 'react-native';
import { cn } from '@/lib/utils';
import { shadow } from '@/theme/tokens';
import { Text } from './text';

type CardProps = ViewProps & { className?: string; elevation?: keyof typeof shadow; tone?: 'default' | 'dark' | 'lime' | 'muted' };

const toneClass = {
  default: 'bg-card',
  dark: 'bg-secondary',
  lime: 'bg-primary',
  muted: 'bg-muted',
} as const;

export function Card({ className, style, elevation = 'sm', tone = 'default', ...props }: CardProps) {
  return <View className={cn('overflow-hidden rounded-card', toneClass[tone], className)} style={[shadow[elevation], style]} {...props} />;
}

export function CardHeader({ className, ...props }: ViewProps & { className?: string }) {
  return <View className={cn('gap-1 p-4', className)} {...props} />;
}

export function CardContent({ className, ...props }: ViewProps & { className?: string }) {
  return <View className={cn('px-4 pb-4', className)} {...props} />;
}

export function CardFooter({ className, ...props }: ViewProps & { className?: string }) {
  return <View className={cn('flex-row items-center px-4 pb-4', className)} {...props} />;
}

export function CardTitle({ className, ...props }: React.ComponentProps<typeof Text>) {
  return <Text variant="h3" numberOfLines={2} className={className} {...props} />;
}

export function CardDescription({ className, ...props }: React.ComponentProps<typeof Text>) {
  return <Text variant="caption" tone="muted" className={className} {...props} />;
}
