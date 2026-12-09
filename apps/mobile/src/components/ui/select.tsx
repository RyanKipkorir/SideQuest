import * as React from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { ArrowDown01Icon, Tick02Icon } from '@hugeicons/core-free-icons';
import { cn } from '@/lib/utils';
import { Icon, type IconSvgElement } from './icon';
import { Sheet } from './sheet';
import { Text } from './text';

export type SelectOption<T extends string> = { value: T; label: string; icon?: IconSvgElement; description?: string };

/**
 * Select rendered as a field that opens an option sheet — the mobile-native pattern
 * (a floating web-style dropdown is hard to hit with a thumb).
 */
export function Select<T extends string>({
  label,
  value,
  onValueChange,
  options,
  placeholder = 'Select…',
  className,
}: {
  label?: string;
  value?: T;
  onValueChange: (v: T) => void;
  options: SelectOption<T>[];
  placeholder?: string;
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const selected = options.find((o) => o.value === value);
  return (
    <View className={cn('gap-1.5', className)}>
      {label ? <Text variant="label">{label}</Text> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label ?? placeholder}
        onPress={() => setOpen(true)}
        className="h-12 flex-row items-center gap-2 rounded-input border border-input bg-card px-4"
      >
        {selected?.icon ? <Icon icon={selected.icon} color="foreground" /> : null}
        <Text className={cn('flex-1', !selected && 'text-muted-foreground')}>{selected?.label ?? placeholder}</Text>
        <Icon icon={ArrowDown01Icon} size="small" color="mutedForeground" />
      </Pressable>
      <Sheet open={open} onOpenChange={setOpen} title={label ?? 'Choose one'} snapPoints={[Math.min(560, 120 + options.length * 60)]}>
        <ScrollView contentContainerClassName="px-5 pb-4">
          {options.map((o) => {
            const active = o.value === value;
            return (
              <Pressable
                key={o.value}
                onPress={() => {
                  onValueChange(o.value);
                  setOpen(false);
                }}
                className={cn('min-h-14 flex-row items-center gap-3 rounded-input px-3', active && 'bg-muted')}
              >
                {o.icon ? (
                  <View className="h-9 w-9 items-center justify-center rounded-control bg-muted">
                    <Icon icon={o.icon} />
                  </View>
                ) : null}
                <View className="flex-1">
                  <Text variant="bodyStrong">{o.label}</Text>
                  {o.description ? (
                    <Text variant="caption" tone="muted">
                      {o.description}
                    </Text>
                  ) : null}
                </View>
                {active ? <Icon icon={Tick02Icon} color="foreground" strokeWidth={2.4} /> : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </Sheet>
    </View>
  );
}
