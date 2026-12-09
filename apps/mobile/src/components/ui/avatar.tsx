import { View } from 'react-native';
import { Image } from 'expo-image';
import { cn } from '@/lib/utils';
import { Text } from './text';

type AvatarProps = { uri?: string; name: string; size?: number; ring?: boolean; className?: string };

export function Avatar({ uri, name, size = 40, ring, className }: AvatarProps) {
  const initials = name
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <View
      accessibilityLabel={name}
      className={cn('items-center justify-center overflow-hidden rounded-full bg-muted', ring && 'border-2 border-card', className)}
      style={{ width: size, height: size }}
    >
      {uri ? (
        <Image source={{ uri }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={200} />
      ) : (
        <Text variant="label" style={{ fontSize: size * 0.36 }}>
          {initials}
        </Text>
      )}
    </View>
  );
}

type AvatarGroupProps = {
  people: { name: string; avatar?: string }[];
  max?: number;
  size?: number;
  total?: number;
  className?: string;
  dark?: boolean;
};

/** Overlapping avatars with a "+N" chip. */
export function AvatarGroup({ people, max = 3, size = 28, total, className, dark }: AvatarGroupProps) {
  const shown = people.slice(0, max);
  const rest = (total ?? people.length) - shown.length;
  return (
    <View className={cn('flex-row items-center', className)}>
      {shown.map((p, i) => (
        <View key={p.name + i} style={{ marginLeft: i === 0 ? 0 : -size * 0.32, zIndex: max - i }}>
          <Avatar uri={p.avatar} name={p.name} size={size} ring />
        </View>
      ))}
      {rest > 0 ? (
        <View
          className={cn('items-center justify-center rounded-full border-2 border-card', dark ? 'bg-primary' : 'bg-secondary')}
          style={{ width: size, height: size, marginLeft: -size * 0.32 }}
        >
          <Text variant="meta" className={cn('font-sans-bold', dark ? 'text-primary-foreground' : 'text-primary')}>
            +{rest > 99 ? '99' : rest}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
