import * as React from 'react';
import { TextInput, View, type TextInputProps } from 'react-native';
import { cn } from '@/lib/utils';
import { colors, fonts } from '@/theme/tokens';
import { Icon, type IconSvgElement } from './icon';
import { Text } from './text';

type InputProps = TextInputProps & {
  className?: string;
  leftIcon?: IconSvgElement;
  right?: React.ReactNode;
  error?: string;
  label?: string;
  hint?: string;
  /** `dark`: translucent field for photos and dark surfaces. */
  appearance?: 'default' | 'dark';
};

export function Input({ className, leftIcon, right, error, label, hint, multiline, editable = true, appearance = 'default', ...props }: InputProps) {
  const [focused, setFocused] = React.useState(false);
  const dark = appearance === 'dark';
  return (
    <View className="gap-1.5">
      {label ? (
        <Text variant="label" className={dark ? 'text-white' : undefined}>
          {label}
        </Text>
      ) : null}
      <View
        className={cn(
          'flex-row items-center gap-2 rounded-input border px-4',
          dark ? 'bg-white/10' : 'bg-card',
          multiline ? 'min-h-[112px] items-start py-3' : 'h-12',
          error ? 'border-destructive' : focused ? (dark ? 'border-primary' : 'border-ring') : dark ? 'border-white/20' : 'border-input',
          !editable && 'opacity-60',
          className,
        )}
      >
        {leftIcon ? <Icon icon={leftIcon} size="standard" color={dark ? 'slateForeground' : 'mutedForeground'} /> : null}
        <TextInput
          placeholderTextColor={dark ? 'rgba(255,255,255,0.5)' : colors.mutedForeground}
          selectionColor={dark ? colors.primary : colors.ring}
          editable={editable}
          multiline={multiline}
          textAlignVertical={multiline ? 'top' : 'center'}
          onFocus={(e) => {
            setFocused(true);
            props.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            props.onBlur?.(e);
          }}
          style={{ flex: 1, fontFamily: fonts.sans, fontSize: 14, color: dark ? colors.white : colors.foreground, minHeight: multiline ? 88 : undefined, outlineStyle: 'none' } as object}
          {...props}
        />
        {right}
      </View>
      {error ? (
        <Text variant="caption" tone="destructive">
          {error}
        </Text>
      ) : hint ? (
        <Text variant="caption" tone="muted" className={dark ? 'text-slate-foreground' : undefined}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

export function Textarea(props: InputProps) {
  return <Input multiline numberOfLines={5} {...props} />;
}
