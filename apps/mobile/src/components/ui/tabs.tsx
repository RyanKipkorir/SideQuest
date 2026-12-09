import * as React from 'react';
import * as TabsPrimitive from '@rn-primitives/tabs';
import { cn } from '@/lib/utils';
import { Text } from './text';

export const Tabs = TabsPrimitive.Root;
export const TabsContent = TabsPrimitive.Content;

/** Segmented tab list: muted track, white selected pill. */
export function TabsList({ tabs, value, className, dark }: { tabs: { value: string; label: string }[]; value: string; className?: string; dark?: boolean }) {
  return (
    <TabsPrimitive.List className={cn('flex-row rounded-input p-1', dark ? 'bg-slate' : 'bg-muted', className)}>
      {tabs.map((t) => {
        const active = t.value === value;
        return (
          <TabsPrimitive.Trigger
            key={t.value}
            value={t.value}
            className={cn('h-9 flex-1 items-center justify-center rounded-control', active && (dark ? 'bg-primary' : 'bg-card'))}
            style={active && !dark ? { boxShadow: '0px 1px 4px rgba(25,33,38,0.08)' } : undefined}
          >
            <Text variant="label" className={cn(active ? (dark ? 'text-primary-foreground' : 'text-foreground') : dark ? 'text-slate-foreground' : 'text-muted-foreground')}>
              {t.label}
            </Text>
          </TabsPrimitive.Trigger>
        );
      })}
    </TabsPrimitive.List>
  );
}
