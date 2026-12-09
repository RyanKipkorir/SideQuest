import * as React from 'react';
import { Pressable, View } from 'react-native';
import * as SwitchPrimitive from '@rn-primitives/switch';
import * as CheckboxPrimitive from '@rn-primitives/checkbox';
import * as RadioGroupPrimitive from '@rn-primitives/radio-group';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { Tick02Icon } from '@hugeicons/core-free-icons';
import { cn } from '@/lib/utils';
import { motion } from '@/theme/tokens';
import { Icon } from './icon';
import { Text } from './text';

export function Switch({ checked, onCheckedChange, label, disabled }: { checked: boolean; onCheckedChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: withTiming(checked ? 20 : 0, { duration: motion.fast }) }] }));
  return (
    <SwitchPrimitive.Root
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      accessibilityLabel={label}
      className={cn('h-7 w-12 justify-center rounded-full px-0.5', checked ? 'bg-secondary' : 'bg-muted', disabled && 'opacity-50')}
    >
      <Animated.View style={thumb}>
        <SwitchPrimitive.Thumb className={cn('h-6 w-6 rounded-full', checked ? 'bg-primary' : 'bg-card')} />
      </Animated.View>
    </SwitchPrimitive.Root>
  );
}

export function Checkbox({ checked, onCheckedChange, label, description }: { checked: boolean; onCheckedChange: (v: boolean) => void; label: string; description?: string }) {
  return (
    <Pressable onPress={() => onCheckedChange(!checked)} className="min-h-11 flex-row items-center gap-3" accessibilityRole="checkbox" accessibilityState={{ checked }}>
      <CheckboxPrimitive.Root
        checked={checked}
        onCheckedChange={onCheckedChange}
        className={cn('h-6 w-6 items-center justify-center rounded-control border', checked ? 'border-secondary bg-secondary' : 'border-input bg-card')}
      >
        <CheckboxPrimitive.Indicator>
          <Icon icon={Tick02Icon} size="small" color="primary" strokeWidth={2.6} />
        </CheckboxPrimitive.Indicator>
      </CheckboxPrimitive.Root>
      <View className="flex-1">
        <Text variant="bodyStrong">{label}</Text>
        {description ? (
          <Text variant="caption" tone="muted">
            {description}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export function RadioGroup<T extends string>({ value, onValueChange, options }: { value: T; onValueChange: (v: T) => void; options: { value: T; label: string; description?: string }[] }) {
  return (
    <RadioGroupPrimitive.Root value={value} onValueChange={(v) => onValueChange(v as T)} className="gap-2">
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onValueChange(o.value)}
            className={cn('flex-row items-center gap-3 rounded-input border p-3', selected ? 'border-secondary bg-card' : 'border-border bg-card')}
          >
            <RadioGroupPrimitive.Item value={o.value} aria-labelledby={o.label} className={cn('h-5 w-5 items-center justify-center rounded-full border-2', selected ? 'border-secondary' : 'border-input')}>
              <RadioGroupPrimitive.Indicator className="h-2.5 w-2.5 rounded-full bg-secondary" />
            </RadioGroupPrimitive.Item>
            <View className="flex-1">
              <Text variant="bodyStrong">{o.label}</Text>
              {o.description ? (
                <Text variant="caption" tone="muted">
                  {o.description}
                </Text>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </RadioGroupPrimitive.Root>
  );
}

/** Horizontal filter chips — a lightweight alternative to Select for 2–8 visible options. */
export function ChipGroup<T extends string>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; className?: string }) {
  return (
    <View className={cn('flex-row flex-wrap gap-2', className)}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            className={cn('h-9 justify-center rounded-full border px-4', selected ? 'border-secondary bg-secondary' : 'border-border bg-card')}
          >
            <Text variant="label" className={selected ? 'text-white' : 'text-foreground'}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
