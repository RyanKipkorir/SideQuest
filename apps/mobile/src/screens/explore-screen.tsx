import * as React from 'react';
import { Linking, Platform, Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Cancel01Icon,
  Clock01Icon,
  FilterHorizontalIcon,
  Gps01Icon,
  ListViewIcon,
  Location01Icon,
  MapsIcon,
  Navigation03Icon,
  Route01Icon,
  Camera01Icon,
  Search01Icon,
  StarIcon,
  ZapIcon,
} from '@hugeicons/core-free-icons';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/controls';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { ExploreMap } from '@/components/maps/explore-map';
import type { MapMarkerData } from '@/components/maps/map-marker';
import { HorizontalQuestCard } from '@/components/quests/quest-cards';
import { EmptyState, MetaItem, SimulatedTag } from '@/components/shared/section';
import { useTabBarSpace } from '@/components/navigation/tab-bar';
import { eventCategories, merchantCategories, questCategories } from '@/constants/categories';
import { useAppStore } from '@/hooks/use-app-store';
import { useQuestsForAge } from '@/hooks/use-age';
import { useFriendLocations } from '@/hooks/use-live-location';
import { CheckoutSheet, type CheckoutListing } from '@/components/orders/checkout-sheet';
import { useLocationAccess } from '@/hooks/use-location';
import { useMapPins, useMapPlace, type Bbox, type MapPin } from '@/hooks/use-map';
import { fromMinorUnits, shareTimeLeft, type Currency } from '@sidequest/shared';
import { cn, formatDistance, formatDuration } from '@/lib/utils';
import { DEMO_USER_LOCATION, events, merchants, NAIROBI } from '@/services/mock-data';
import { haversineKm } from '@/services/random-quest';
import type { LatLng, MerchantCategory } from '@/services/types';
import { shadow } from '@/theme/tokens';

type Filter = 'all' | 'exploration' | 'adventure' | 'sports' | 'food' | 'tourism' | 'events';
const filters: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'exploration', label: 'Exploration' },
  { value: 'adventure', label: 'Adventure' },
  { value: 'sports', label: 'Sports' },
  { value: 'food', label: 'Food' },
  { value: 'tourism', label: 'Tourism' },
  { value: 'events', label: 'Events' },
];

/** A live pin's category for the icon: stays and rentals have their own, food and water share one. */
const pinCategory = (p: MapPin): MerchantCategory => (p.types.includes('stay') ? 'stays' : p.types.includes('rental') ? 'rentals' : 'food');
const PLACE_PREFIX = 'place:';
const FRIEND_PREFIX = 'friend:';

function openDirections(to: LatLng, label: string) {
  const q = `${to.latitude},${to.longitude}`;
  const url = Platform.OS === 'ios' ? `http://maps.apple.com/?daddr=${q}` : `geo:${q}?q=${q}(${encodeURIComponent(label)})`;
  Linking.openURL(url).catch(() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${q}`));
}

export function ExploreScreen() {
  const insets = useSafeAreaInsets();
  const tabSpace = useTabBarSpace();
  const { state } = useAppStore();
  const [filter, setFilter] = React.useState<Filter>('all');
  const [query, setQuery] = React.useState('');
  const [selectedId, setSelectedId] = React.useState<string>();
  const [snap, setSnap] = React.useState(0);
  const [view, setView] = React.useState<'map' | 'list'>('map');
  const [layersOpen, setLayersOpen] = React.useState(false);
  const [layers, setLayers] = React.useState({ quests: true, events: true, merchants: true, friends: true });
  // LIVE: friends sharing their location with you right now.
  const friendSpots = useFriendLocations(layers.friends);
  const [checkout, setCheckout] = React.useState<{ listing: CheckoutListing; merchantName: string }>();
  const [recenter, setRecenter] = React.useState(0);
  // Visible map area; starts around Nairobi until the map reports its real bounds.
  const [bbox, setBbox] = React.useState<Bbox>([NAIROBI.longitude - 0.15, NAIROBI.latitude - 0.1, NAIROBI.longitude + 0.15, NAIROBI.latitude + 0.1]);
  const location = useLocationAccess({ watch: true });
  // Quests are seeded around Nairobi. Far from there, keep the demo position so the map still has content.
  const inDemoArea = !!location.position && haversineKm(location.position, NAIROBI) < 60;
  const user: LatLng = inDemoArea && location.position ? location.position : DEMO_USER_LOCATION;

  const locate = async () => {
    if (location.access !== 'granted') {
      const ok = await location.request();
      if (!ok) return;
    } else {
      await location.refresh();
    }
    setRecenter((n) => n + 1);
  };

  const locationChip =
    location.access === 'granted'
      ? inDemoArea
        ? { tone: 'live' as const, label: 'Using your location' }
        : { tone: 'demo' as const, label: location.position ? 'Outside demo area · showing Nairobi' : 'Finding you…' }
      : { tone: 'off' as const, label: location.access === 'blocked' ? 'Location blocked · tap to fix' : 'Location off · tap to enable' };

  const q = query.trim().toLowerCase();
  const { quests: forAge, hidden: hiddenForAge } = useQuestsForAge(state.quests);
  const quests = forAge.filter(
    (x) =>
      x.status !== 'completed' &&
      !x.isEpic &&
      (filter === 'all' || x.category === filter || (filter === 'tourism' && x.category === 'urban')) &&
      (!q || x.title.toLowerCase().includes(q) || x.area.toLowerCase().includes(q)),
  );
  const showEvents = layers.events && (filter === 'all' || filter === 'events' || filter === 'sports');
  const showMerchants = layers.merchants && (filter === 'all' || filter === 'food');
  // LIVE: approved merchants from the API. Demo merchants (SIMULATED) only if the API is unreachable.
  const pinsQuery = useMapPins(showMerchants ? bbox : undefined, filter === 'food' ? ['food', 'water'] : []);
  const livePins = (pinsQuery.data?.pins ?? []).filter((p) => !q || p.merchantName.toLowerCase().includes(q) || p.name.toLowerCase().includes(q));
  const merchantsDemo = pinsQuery.isError;
  const merchantCount = merchantsDemo ? merchants.length : livePins.length;

  const markers: MapMarkerData[] = [
    ...(layers.quests && filter !== 'events' && filter !== 'food' ? quests.map((x) => ({ id: x.id, kind: 'quest' as const, title: x.title, location: x.location, icon: questCategories[x.category].icon })) : []),
    ...(showEvents ? events.filter((e) => filter !== 'sports' || ['football', 'basketball', 'chess'].includes(e.category)).map((e) => ({ id: e.id, kind: 'event' as const, title: e.title, location: e.location, icon: eventCategories[e.category].icon })) : []),
    ...(showMerchants && merchantsDemo ? merchants.map((m) => ({ id: m.id, kind: 'merchant' as const, title: m.name, location: m.location, icon: merchantCategories[m.category].icon })) : []),
    ...(showMerchants && !merchantsDemo
      ? livePins.map((p) => ({ id: PLACE_PREFIX + p.id, kind: 'merchant' as const, title: p.merchantName, location: { latitude: p.latitude, longitude: p.longitude }, icon: merchantCategories[pinCategory(p)].icon }))
      : []),
    ...(layers.friends
      ? (friendSpots.data ?? []).map((f) => ({ id: FRIEND_PREFIX + f.user.id, kind: 'friend' as const, title: `@${f.user.username}`, location: { latitude: f.lat, longitude: f.lng } }))
      : []),
  ];

  const selFriend = selectedId?.startsWith(FRIEND_PREFIX) ? friendSpots.data?.find((f) => FRIEND_PREFIX + f.user.id === selectedId) : undefined;
  const selQuest = state.quests.find((x) => x.id === selectedId);
  const selEvent = events.find((x) => x.id === selectedId);
  const selMerchant = merchantsDemo ? merchants.find((x) => x.id === selectedId) : undefined;
  const selPin = selectedId?.startsWith(PLACE_PREFIX) ? livePins.find((p) => PLACE_PREFIX + p.id === selectedId) : undefined;
  const place = useMapPlace(selPin?.id);

  const select = (id?: string) => {
    setSelectedId(id);
    setSnap(id ? 1 : 0);
  };

  return (
    <SafeAreaView edges={['left', 'right']} className="flex-1 bg-background">
      {view === 'map' ? (
        <ExploreMap markers={markers} selectedId={selectedId} onSelect={select} center={NAIROBI} user={user} recenterKey={recenter} onViewportChange={setBbox} />
      ) : (
        <ScrollView contentContainerStyle={{ paddingTop: insets.top + 132, paddingBottom: tabSpace, paddingHorizontal: 20, gap: 12 }}>
          {quests.length ? (
            quests.map((x) => <HorizontalQuestCard key={x.id} quest={x} onPress={() => router.push({ pathname: '/quest/[id]', params: { id: x.id } })} />)
          ) : (
            <EmptyState icon={Search01Icon} title="No quests match" body="Try another filter or search term." />
          )}
        </ScrollView>
      )}

      {/* Floating search + filters */}
      <View pointerEvents="box-none" className="absolute inset-x-0 top-0 px-4" style={{ paddingTop: insets.top + 8 }}>
        <View className="flex-row gap-2">
          <View className="flex-1 rounded-input" style={shadow.md}>
            <Input
              placeholder="Search places, quests, events"
              value={query}
              onChangeText={setQuery}
              leftIcon={Search01Icon}
              className="border-0"
              returnKeyType="search"
              right={
                query ? (
                  <Pressable onPress={() => setQuery('')} accessibilityLabel="Clear search" hitSlop={8}>
                    <Icon icon={Cancel01Icon} size="small" color="mutedForeground" />
                  </Pressable>
                ) : null
              }
            />
          </View>
          <IconButton icon={Camera01Icon} label="AR lens: see and tag places around you" variant="outline" className="h-12 w-12 border-0" style={shadow.md} onPress={() => router.push('/ar')} />
          <IconButton icon={FilterHorizontalIcon} label="Map layers" variant={layersOpen ? 'secondary' : 'outline'} className="h-12 w-12 border-0" style={shadow.md} onPress={() => setLayersOpen((o) => !o)} />
        </View>

        {layersOpen ? (
          <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(120)} className="absolute right-4 z-10 w-64 rounded-card bg-card p-4" style={[{ top: insets.top + 64 }, shadow.lg]}>
            <Text variant="label" tone="muted" className="mb-1">
              SHOW ON MAP
            </Text>
            <Checkbox label="Quests" checked={layers.quests} onCheckedChange={(v) => setLayers((l) => ({ ...l, quests: v }))} />
            <Checkbox label="Events" checked={layers.events} onCheckedChange={(v) => setLayers((l) => ({ ...l, events: v }))} />
            <Checkbox label="Merchants" description="Quest Market partners" checked={layers.merchants} onCheckedChange={(v) => setLayers((l) => ({ ...l, merchants: v }))} />
            <Checkbox label="Friends" description="Sharing their live location" checked={layers.friends} onCheckedChange={(v) => setLayers((l) => ({ ...l, friends: v }))} />
          </Animated.View>
        ) : null}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} className="-mx-4 mt-3" contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}>
          {filters.map((f) => {
            const active = f.value === filter;
            return (
              <Pressable
                key={f.value}
                onPress={() => setFilter(f.value)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                className={cn('h-9 justify-center rounded-full px-4', active ? 'bg-secondary' : 'bg-card')}
                style={shadow.sm}
              >
                <Text variant="label" className={active ? 'text-white' : 'text-foreground'}>
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Location status */}
      {view === 'map' ? (
        <Pressable
          onPress={locationChip.tone === 'off' ? () => location.request() : locate}
          accessibilityRole="button"
          accessibilityLabel={locationChip.label}
          className="absolute left-4 h-9 flex-row items-center gap-2 rounded-full bg-card px-3 active:opacity-80"
          style={[{ top: insets.top + 124 }, shadow.md]}
        >
          <View
            className={cn('h-2.5 w-2.5 rounded-full', locationChip.tone === 'live' ? 'bg-success' : locationChip.tone === 'demo' ? 'bg-warning' : 'bg-destructive')}
          />
          <Icon icon={Location01Icon} size="small" color={locationChip.tone === 'off' ? 'mutedForeground' : 'foreground'} />
          <Text variant="label" numberOfLines={1}>
            {locationChip.label}
          </Text>
        </Pressable>
      ) : null}

      {/* Map controls */}
      <View pointerEvents="box-none" className="absolute right-4 gap-2" style={{ top: insets.top + 124 }}>
        <IconButton icon={view === 'map' ? ListViewIcon : MapsIcon} label={view === 'map' ? 'List view' : 'Map view'} className="border-0" style={shadow.md} onPress={() => setView((v) => (v === 'map' ? 'list' : 'map'))} />
        {view === 'map' ? <IconButton icon={Gps01Icon} label="Go to my location" className="border-0" style={shadow.md} onPress={locate} /> : null}
      </View>

      {/* Bottom sheet: collapsed / half / expanded */}
      {view === 'map' ? (
        <Sheet modal={false} snapPoints={[150, 380, 0.82]} index={snap} onIndexChange={setSnap} bottomOffset={tabSpace - 28} className="pb-0">
          <ScrollView contentContainerClassName="px-5 pb-6" scrollEnabled={snap === 2}>
            {selFriend ? (
              <View>
                <Badge label="Live location" icon={Location01Icon} variant="outline" className="self-start" />
                <Text variant="h3" className="mt-1.5">
                  @{selFriend.user.username}
                </Text>
                <MetaItem icon={Navigation03Icon} label={`${haversineKm(user, { latitude: selFriend.lat, longitude: selFriend.lng }).toFixed(1)} km away · updated ${Math.max(0, Math.round((friendSpots.dataUpdatedAt - Date.parse(selFriend.recordedAt)) / 60_000))} min ago`} />
                <Text variant="caption" tone="muted" className="mt-1">
                  {shareTimeLeft(new Date(selFriend.endsAt), new Date(friendSpots.dataUpdatedAt))} on their share
                </Text>
                <View className="mt-4 flex-row gap-3">
                  <Button label="Directions" variant="outline" leftIcon={Navigation03Icon} className="flex-1" onPress={() => openDirections({ latitude: selFriend.lat, longitude: selFriend.lng }, `@${selFriend.user.username}`)} />
                  <Button label="Profile" className="flex-1" onPress={() => router.push({ pathname: '/u/[username]', params: { username: selFriend.user.username } })} />
                </View>
              </View>
            ) : selQuest ? (
              <View>
                <View className="flex-row gap-3">
                  <Image source={{ uri: selQuest.cover }} style={{ width: 96, height: 96, borderRadius: 16 }} contentFit="cover" />
                  <View className="flex-1">
                    <Badge label={questCategories[selQuest.category].label} icon={questCategories[selQuest.category].icon} />
                    <Text variant="h3" className="mt-1.5" numberOfLines={2}>
                      {selQuest.title}
                    </Text>
                    <MetaItem icon={Location01Icon} label={selQuest.area} />
                  </View>
                </View>
                <View className="mt-4 flex-row gap-2">
                  {[
                    { icon: Navigation03Icon, label: `${haversineKm(user, selQuest.location).toFixed(1)} km away` },
                    { icon: Route01Icon, label: formatDistance(selQuest.distanceKm) },
                    { icon: Clock01Icon, label: formatDuration(selQuest.durationMin) },
                    { icon: ZapIcon, label: `${selQuest.xp} XP` },
                  ].map((m) => (
                    <View key={m.label} className="flex-1 items-center rounded-input bg-muted py-2.5">
                      <Icon icon={m.icon} size="small" />
                      <Text variant="meta" className="mt-1 text-center font-sans-semibold">
                        {m.label}
                      </Text>
                    </View>
                  ))}
                </View>
                <Text variant="body" tone="muted" className="mt-4" numberOfLines={snap === 2 ? undefined : 2}>
                  {selQuest.description}
                </Text>
                <View className="mt-4 flex-row gap-3">
                  <Button label="Directions" variant="outline" leftIcon={Navigation03Icon} className="flex-1" onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${selQuest.location.latitude},${selQuest.location.longitude}`)} />
                  <Button label="View quest" className="flex-1" onPress={() => router.push({ pathname: '/quest/[id]', params: { id: selQuest.id } })} />
                </View>
              </View>
            ) : selEvent ? (
              <View>
                <Image source={{ uri: selEvent.cover }} style={{ width: '100%', height: 140, borderRadius: 16 }} contentFit="cover" />
                <Badge label={eventCategories[selEvent.category].label} icon={eventCategories[selEvent.category].icon} className="mt-3" />
                <Text variant="h2" className="mt-1.5">
                  {selEvent.title}
                </Text>
                <Text variant="caption" tone="muted" className="mt-0.5">
                  {new Date(selEvent.startsAt).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · {selEvent.venue}
                </Text>
                <Button label={selEvent.priceUsdc ? `Get ticket · ${selEvent.priceUsdc} USDC` : 'Join event'} className="mt-4" fullWidth onPress={() => router.push('/events')} />
              </View>
            ) : selPin ? (
              <View>
                <View className="flex-row flex-wrap items-center gap-2">
                  <Badge label={merchantCategories[pinCategory(selPin)].label} icon={merchantCategories[pinCategory(selPin)].icon} variant="outline" />
                  <Badge label={selPin.openNow ? 'Open now' : 'Closed'} variant={selPin.openNow ? 'easy' : 'outline'} />
                </View>
                <Text variant="h3" className="mt-1.5">
                  {selPin.merchantName}
                </Text>
                <MetaItem icon={Location01Icon} label={place.data?.address ?? selPin.name} />
                <MetaItem icon={Navigation03Icon} label={`${haversineKm(user, { latitude: selPin.latitude, longitude: selPin.longitude }).toFixed(1)} km away`} />
                <View className="mt-3 gap-2">
                  {place.isLoading ? <Text variant="caption" tone="muted">Loading menu…</Text> : null}
                  {place.error ? <Text variant="caption" tone="muted">{(place.error as Error).message}</Text> : null}
                  {(place.data?.listings ?? []).slice(0, snap === 2 ? undefined : 3).map((l) => (
                    <View key={l.id} className="flex-row items-center gap-2 rounded-input bg-muted py-1.5 pl-3 pr-1.5">
                      <Text variant="label" className="flex-1" numberOfLines={1}>{l.name}</Text>
                      <Text variant="label">{fromMinorUnits(l.priceMinor, l.currency as Currency)} {l.currency}</Text>
                      <Button
                        size="sm"
                        label={l.type === 'stay' || l.type === 'rental' ? 'Book' : 'Order'}
                        disabled={!selPin.openNow && !(l.type === 'stay' || l.type === 'rental')}
                        onPress={() => setCheckout({ listing: l, merchantName: selPin.merchantName })}
                      />
                    </View>
                  ))}
                </View>
                <View className="mt-4 flex-row gap-3">
                  <Button label="Directions" variant="outline" leftIcon={Navigation03Icon} className="flex-1" onPress={() => openDirections({ latitude: selPin.latitude, longitude: selPin.longitude }, selPin.merchantName)} />
                  <Button label="My orders" className="flex-1" onPress={() => router.push('/orders')} />
                </View>
              </View>
            ) : selMerchant ? (
              <View>
                <SimulatedTag className="mb-2 self-start" />
                <View className="flex-row gap-3">
                  <Image source={{ uri: selMerchant.cover }} style={{ width: 96, height: 96, borderRadius: 16 }} contentFit="cover" />
                  <View className="flex-1">
                    <Badge label={merchantCategories[selMerchant.category].label} icon={merchantCategories[selMerchant.category].icon} variant="outline" />
                    <Text variant="h3" className="mt-1.5">
                      {selMerchant.name}
                    </Text>
                    <View className="mt-1 flex-row items-center gap-1">
                      <Icon icon={StarIcon} size="inline" color="warning" />
                      <Text variant="label">{selMerchant.rating}</Text>
                      <Text variant="caption" tone="muted">
                        · {selMerchant.priceHint}
                      </Text>
                    </View>
                  </View>
                </View>
                <Button label="Directions" leftIcon={Navigation03Icon} className="mt-4" fullWidth onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${selMerchant.location.latitude},${selMerchant.location.longitude}`)} />
              </View>
            ) : (
              <View>
                <View className="flex-row items-center justify-between">
                  <View>
                    <Text variant="h3">{markers.length} places near you</Text>
                    <Text variant="caption" tone="muted">
                      {quests.length} quests · {showEvents ? events.length : 0} events · {showMerchants ? merchantCount : 0} merchants{showMerchants && merchantsDemo ? ' (demo)' : ''}{hiddenForAge ? ` · ${hiddenForAge} hidden for your age` : ''}
                    </Text>
                  </View>
                  <Button label={snap === 2 ? 'Less' : 'See all'} variant="soft" size="sm" onPress={() => setSnap(snap === 2 ? 0 : 2)} />
                </View>
                <View className="mt-4 gap-3">
                  {quests.map((x) => (
                    <HorizontalQuestCard key={x.id} quest={x} onPress={() => select(x.id)} />
                  ))}
                </View>
              </View>
            )}
          </ScrollView>
        </Sheet>
      ) : null}
      {checkout ? <CheckoutSheet listing={checkout.listing} merchantName={checkout.merchantName} onClose={() => setCheckout(undefined)} /> : null}
    </SafeAreaView>
  );
}
