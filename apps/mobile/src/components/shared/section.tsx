import * as React from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { ArrowRight01Icon } from '@hugeicons/core-free-icons';
import { cn } from '@/lib/utils';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';

export function SectionHeader({ title, subtitle, action, onAction, className }: { title: string; subtitle?: string; action?: string; onAction?: () => void; className?: string }) {
  return (
    <View className={cn('mb-3 flex-row items-end justify-between px-5', className)}>
      <View className="flex-1">
        <Text variant="h2" accessibilityRole="header">
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" tone="muted" className="mt-0.5">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {action ? (
        <Pressable onPress={onAction} hitSlop={10} className="flex-row items-center gap-0.5" accessibilityRole="link">
          <Text variant="label" tone="muted">
            {action}
          </Text>
          <Icon icon={ArrowRight01Icon} size="small" color="mutedForeground" />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Horizontal rail with screen-edge padding and snapping. */
export function Rail({ children, gap = 12, snap }: { children: React.ReactNode; gap?: number; snap?: number }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: 20, gap }}
      decelerationRate="fast"
      snapToInterval={snap ? snap + gap : undefined}
      snapToAlignment="start"
    >
      {children}
    </ScrollView>
  );
}

export function Section({ children, className }: { children: React.ReactNode; className?: string }) {
  return <View className={cn('mt-8', className)}>{children}</View>;
}

export function EmptyState({ icon, title, body, action }: { icon: React.ComponentProps<typeof Icon>['icon']; title: string; body: string; action?: React.ReactNode }) {
  return (
    <View className="items-center px-8 py-10">
      <View className="mb-4 h-14 w-14 items-center justify-center rounded-full bg-muted">
        <Icon icon={icon} size="action" color="mutedForeground" />
      </View>
      <Text variant="h3" className="text-center">
        {title}
      </Text>
      <Text variant="body" tone="muted" className="mt-1 text-center">
        {body}
      </Text>
      {action ? <View className="mt-5">{action}</View> : null}
    </View>
  );
}

export function MetaItem({ icon, label, inverse }: { icon: React.ComponentProps<typeof Icon>['icon']; label: string; inverse?: boolean }) {
  return (
    <View className="flex-row items-center gap-1">
      <Icon icon={icon} size="inline" color={inverse ? 'white' : 'mutedForeground'} />
      <Text variant="caption" className={inverse ? 'text-white/90' : 'text-muted-foreground'}>
        {label}
      </Text>
    </View>
  );
}

/** Marks UI that is backed by mock data / simulated chain calls. */
export function SimulatedTag({ className }: { className?: string }) {
  return (
    <View className={cn('self-start rounded-control border border-dashed border-moderate px-1.5 py-0.5', className)}>
      <Text variant="meta" className="font-sans-bold text-moderate">
        SIMULATED
      </Text>
    </View>
  );
}
