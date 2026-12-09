import * as React from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft01Icon, ArrowRight01Icon } from '@hugeicons/core-free-icons';
import { IconButton } from '@/components/ui/button';
import { Icon, type IconSvgElement } from '@/components/ui/icon';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { shadow } from '@/theme/tokens';

/** A pushed page: back button + title, scrolling body, safe areas on top and bottom. */
export function Page({ title, right, children, scroll = true }: { title: string; right?: React.ReactNode; children: React.ReactNode; scroll?: boolean }) {
  return (
    <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-background">
      <View className="flex-row items-center gap-2 px-4 pb-2 pt-2">
        <IconButton icon={ArrowLeft01Icon} label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        <Text variant="h2" accessibilityRole="header" className="flex-1" numberOfLines={1}>
          {title}
        </Text>
        {right}
      </View>
      {scroll ? (
        <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40, gap: 12 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {children}
        </ScrollView>
      ) : (
        children
      )}
    </SafeAreaView>
  );
}

/** A full-width row button that opens its own page. */
export function NavRow({ icon, label, value, onPress, tone }: { icon: IconSvgElement; label: string; value?: string; onPress: () => void; tone?: 'danger' }) {
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
      className="min-h-16 flex-row items-center gap-3 rounded-card bg-card px-4 py-3"
      style={shadow.sm}
    >
      <View className={tone === 'danger' ? 'h-10 w-10 items-center justify-center rounded-full bg-destructive/10' : 'h-10 w-10 items-center justify-center rounded-full bg-muted'}>
        <Icon icon={icon} color={tone === 'danger' ? 'destructive' : 'foreground'} />
      </View>
      <View className="flex-1">
        <Text variant="bodyStrong">{label}</Text>
        {value ? (
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {value}
          </Text>
        ) : null}
      </View>
      <Icon icon={ArrowRight01Icon} size="small" color="mutedForeground" />
    </PressableScale>
  );
}
