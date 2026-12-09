import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Location01Icon, SparklesIcon, Ticket01Icon, UserGroupIcon } from '@hugeicons/core-free-icons';
import { AvatarGroup } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Progress } from '@/components/ui/progress';
import { Text } from '@/components/ui/text';
import { MetaItem } from '@/components/shared/section';
import { eventCategories } from '@/constants/categories';
import { cn } from '@/lib/utils';
import type { SideEvent } from '@/services/types';
import { shadow } from '@/theme/tokens';

const d = (iso: string) => new Date(iso);
const month = (iso: string) => d(iso).toLocaleString('en-US', { month: 'short' }).toUpperCase();
const day = (iso: string) => d(iso).getDate();
const time = (iso: string) => d(iso).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const price = (e: SideEvent) => (e.priceUsdc ? `${e.priceUsdc} USDC` : 'Free');

function DateBlock({ iso, dark }: { iso: string; dark?: boolean }) {
  return (
    <View className={cn('h-14 w-12 items-center justify-center rounded-input', dark ? 'bg-primary' : 'bg-card')}>
      <Text variant="meta" className="font-sans-bold text-primary-foreground">
        {month(iso)}
      </Text>
      <Text variant="h2" className="-mt-0.5 font-lato-black text-primary-foreground">
        {day(iso)}
      </Text>
    </View>
  );
}

/** Editorial hero for the Events tab. */
export function FeaturedEventCard({ event, onPress }: { event: SideEvent; onPress?: () => void }) {
  const cat = eventCategories[event.category];
  const fill = event.capacity ? Math.round((event.attendeeCount / event.capacity) * 100) : undefined;
  return (
    <PressableScale onPress={onPress} accessibilityLabel={event.title} className="mx-5 overflow-hidden rounded-promo" style={[{ height: 300 }, shadow.md]}>
      <Image source={{ uri: event.cover }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} />
      <LinearGradient colors={['rgba(25,33,38,0.05)', 'rgba(25,33,38,0.9)']} locations={[0.3, 1]} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
      <View className="flex-row items-start justify-between p-4">
        <Badge label={cat.label} icon={cat.icon} variant="glass" />
        <DateBlock iso={event.startsAt} dark />
      </View>
      <View className="mt-auto p-5">
        <Text variant="h1" tone="inverse" numberOfLines={2}>
          {event.title}
        </Text>
        <View className="mt-2 flex-row flex-wrap gap-x-4 gap-y-1">
          <MetaItem icon={Location01Icon} label={`${event.venue}, ${event.area}`} inverse />
          <MetaItem icon={Ticket01Icon} label={price(event)} inverse />
        </View>
        {fill !== undefined ? (
          <View className="mt-3">
            <Progress value={fill} track="glass" className="h-1.5" />
            <Text variant="meta" className="mt-1 text-white/75">
              {event.attendeeCount} of {event.capacity} spots taken · by {event.organizer}
            </Text>
          </View>
        ) : null}
      </View>
    </PressableScale>
  );
}

/** Rail card used for upcoming / nearby events. */
export function EventCard({ event, onPress, width = 248 }: { event: SideEvent; onPress?: () => void; width?: number }) {
  return (
    <PressableScale onPress={onPress} accessibilityLabel={event.title} className="overflow-hidden rounded-card bg-card" style={[{ width }, shadow.sm]}>
      <View style={{ height: 128 }}>
        <Image source={{ uri: event.cover }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={200} />
        <View className="absolute left-3 top-3">
          <DateBlock iso={event.startsAt} dark />
        </View>
        {event.nftSouvenir ? (
          <View className="absolute right-3 top-3">
            <Badge label="NFT souvenir" icon={SparklesIcon} variant="glass" />
          </View>
        ) : null}
      </View>
      <View className="gap-1 p-3">
        <Text variant="h3" numberOfLines={1}>
          {event.title}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {time(event.startsAt)} · {event.venue}
        </Text>
        <View className="mt-2 flex-row items-center justify-between">
          <AvatarGroup people={event.attendees} total={event.attendeeCount} size={24} />
          <Text variant="label" className={event.priceUsdc ? 'text-foreground' : 'text-success'}>
            {price(event)}
          </Text>
        </View>
      </View>
    </PressableScale>
  );
}

/** Compact list row (Home: Upcoming Events). */
export function EventRow({ event, onPress, onJoin }: { event: SideEvent; onPress?: () => void; onJoin?: () => void }) {
  return (
    <PressableScale onPress={onPress} accessibilityLabel={event.title} className="flex-row items-center gap-3 rounded-card bg-card p-3" style={shadow.sm}>
      <View className="items-center justify-center rounded-input bg-muted" style={{ width: 52, height: 56 }}>
        <Text variant="meta" className="font-sans-bold text-muted-foreground">
          {month(event.startsAt)}
        </Text>
        <Text variant="h2" className="-mt-0.5 font-lato-black">
          {day(event.startsAt)}
        </Text>
      </View>
      <View className="flex-1">
        <Text variant="bodyStrong" numberOfLines={1}>
          {event.title}
        </Text>
        <View className="mt-0.5 flex-row items-center gap-3">
          <MetaItem icon={Location01Icon} label={event.area} />
          <MetaItem icon={UserGroupIcon} label={`${event.attendeeCount} going`} />
        </View>
      </View>
      <Button label={event.priceUsdc ? `${event.priceUsdc} USDC` : 'Join'} size="sm" variant={event.priceUsdc ? 'outline' : 'primary'} onPress={onJoin ?? onPress} />
    </PressableScale>
  );
}
