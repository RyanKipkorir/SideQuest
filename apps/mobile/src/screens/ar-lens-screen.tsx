import * as React from 'react';
import { Linking, NativeModules, Platform, Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useCameraPermissions } from 'expo-camera';
import * as Location from 'expo-location';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AugmentedRealityArIcon,
  Cancel01Icon,
  Location01Icon,
  Navigation03Icon,
  Store01Icon,
  Tag01Icon,
  Target01Icon,
  UserGroupIcon,
} from '@hugeicons/core-free-icons';
import { Button, IconButton } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { SimulatedTag } from '@/components/shared/section';
import { useAppStore } from '@/hooks/use-app-store';
import { useQuestsForAge } from '@/hooks/use-age';
import { useFriendLocations } from '@/hooks/use-live-location';
import { AR_TAG_KINDS, useArTags, type ArTagKind } from '@/hooks/use-ar-tags';
import { useLocationAccess } from '@/hooks/use-location';
import { useMapPins, type Bbox } from '@/hooks/use-map';
import { bearingDeg, labelRows } from '@/services/ar-geo';
import { haversineKm } from '@/services/random-quest';
import { cn, formatDistance } from '@/lib/utils';
import type { LensItem, LensKind } from '@/components/ar/lens-scene';

/** Viro's native code is only in builds made after it was added. Older dev builds get the list view. */
const VIRO_READY = !!NativeModules.VRTARSceneNavigatorModule;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const viro = VIRO_READY ? (require('@reactvision/react-viro') as typeof import('@reactvision/react-viro')) : null;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const lens = VIRO_READY ? (require('@/components/ar/lens-scene') as typeof import('@/components/ar/lens-scene')) : null;

const RANGE_KM = 2;
const MAX_LABELS = 25;

type Layer = 'merchant' | 'quest' | 'tag' | 'friends';
const LAYERS: { value: Layer; label: string; icon: typeof Store01Icon }[] = [
  { value: 'merchant', label: 'Businesses', icon: Store01Icon },
  { value: 'quest', label: 'Quests', icon: Target01Icon },
  { value: 'tag', label: 'My tags', icon: Tag01Icon },
  { value: 'friends', label: 'Friends', icon: UserGroupIcon },
];

type Item = LensItem & { latitude: number; longitude: number; live: boolean; detail?: string };

/**
 * AR lens (ReactVision Viro). Point the phone around to see what is nearby, floating where it is:
 *  - businesses: LIVE, approved merchants from the map API
 *  - quests: SIMULATED demo quests until the quest API exists
 *  - your tags: SIMULATED, saved on this phone only
 *  - friends: LIVE, friends sharing their live location with you
 * Tapping a label shows it below with directions. "Tag this spot" drops a tag where you stand.
 */
export function ArLensScreen() {
  const insets = useSafeAreaInsets();
  const { state } = useAppStore();
  const { quests: questsForMe } = useQuestsForAge(state.quests);
  const friendSpots = useFriendLocations();
  const location = useLocationAccess({ watch: true });
  const [camera, requestCamera] = useCameraPermissions();
  const { tags, add, remove } = useArTags();
  const [layers, setLayers] = React.useState<Record<Layer, boolean>>({ merchant: true, quest: true, tag: true, friends: true });
  const [selected, setSelected] = React.useState<string>();
  const [tagging, setTagging] = React.useState(false);
  const [tagKind, setTagKind] = React.useState<ArTagKind>('quest');
  const [tagNote, setTagNote] = React.useState('');
  const [heading, setHeading] = React.useState<number>();
  const [tracking, setTracking] = React.useState(false);

  React.useEffect(() => {
    if (location.access === 'unknown') location.request();
  }, [location]);

  const here = location.position;
  const bbox: Bbox | undefined = here
    ? [here.longitude - 0.02, here.latitude - 0.02, here.longitude + 0.02, here.latitude + 0.02]
    : undefined;
  const pins = useMapPins(layers.merchant ? bbox : undefined, []);

  const items: Item[] = React.useMemo(() => {
    if (!here) return [];
    const raw: Omit<Item, 'row'>[] = [];
    const push = (id: string, kind: LensKind, title: string, at: { latitude: number; longitude: number }, live: boolean, detail?: string) => {
      const km = haversineKm(here, at);
      if (km > RANGE_KM) return;
      raw.push({ id, kind, title, distanceM: km * 1000, bearing: bearingDeg(here, at), latitude: at.latitude, longitude: at.longitude, live, detail });
    };
    if (layers.merchant) for (const p of pins.data?.pins ?? []) push(`place:${p.id}`, 'merchant', p.merchantName, p, true, p.name);
    if (layers.quest) for (const q of questsForMe) if (q.status !== 'completed') push(`quest:${q.id}`, 'quest', q.title, q.location, false, q.area);
    if (layers.friends)
      for (const f of friendSpots.data ?? []) push(`friend:${f.user.id}`, 'friend', `@${f.user.username}`, { latitude: f.lat, longitude: f.lng }, true, 'Live location');
    if (layers.tag) for (const t of tags) push(`tag:${t.id}`, 'tag', AR_TAG_KINDS[t.kind].label, t, false, t.note || undefined);
    const nearest = raw.sort((a, b) => a.distanceM - b.distanceM).slice(0, MAX_LABELS);
    const rows = labelRows(nearest.map((i) => i.bearing));
    return nearest.map((i, k) => ({ ...i, row: rows[k] }));
  }, [here, layers, pins.data, questsForMe, tags, friendSpots.data]);

  // iOS aligns the AR scene to north; elsewhere, read the compass once tracking starts.
  const northAligned = Platform.OS === 'ios';
  React.useEffect(() => {
    if (northAligned || !tracking || heading !== undefined) return;
    Location.getHeadingAsync()
      .then((h) => setHeading(h.trueHeading >= 0 ? h.trueHeading : h.magHeading))
      .catch(() => setHeading(0));
  }, [northAligned, tracking, heading]);

  React.useEffect(() => {
    lens?.lensStore.set({
      items,
      heading: northAligned ? 0 : heading ?? 0,
      onSelect: setSelected,
      onTracking: setTracking,
    });
  }, [items, heading, northAligned]);

  const picked = items.find((i) => i.id === selected);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/explore'));
  const directions = (i: Item) =>
    Linking.openURL(
      Platform.OS === 'ios' ? `maps://?daddr=${i.latitude},${i.longitude}&dirflg=w` : `google.navigation:q=${i.latitude},${i.longitude}&mode=w`,
    ).catch(() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${i.latitude},${i.longitude}&travelmode=walking`));

  const saveTag = () => {
    if (!here) return;
    add({ kind: tagKind, note: tagNote.trim().slice(0, 140), latitude: here.latitude, longitude: here.longitude });
    setTagNote('');
    setTagging(false);
  };

  const needsCamera = VIRO_READY && !camera?.granted;
  const arOn = VIRO_READY && camera?.granted && !!here;

  return (
    <SafeAreaView edges={['left', 'right']} className="flex-1 bg-secondary">
      {arOn && viro && lens ? (
        <viro.ViroARSceneNavigator
          style={{ flex: 1 }}
          autofocus
          worldAlignment={northAligned ? 'GravityAndHeading' : 'Gravity'}
          initialScene={{ scene: lens.LensScene }}
        />
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ paddingTop: insets.top + 72, paddingBottom: 260, paddingHorizontal: 20, gap: 10 }}>
          {!VIRO_READY ? (
            <View className="rounded-card bg-card p-4">
              <View className="flex-row items-center gap-2">
                <Icon icon={AugmentedRealityArIcon} size="small" />
                <Text variant="bodyStrong">AR needs the new app build</Text>
              </View>
              <Text variant="caption" tone="muted" className="mt-1">
                This build was made before the AR camera was added. Install the next build to see these places floating in the camera view. Until then, here is the same list.
              </Text>
            </View>
          ) : null}
          {needsCamera ? (
            <View className="rounded-card bg-card p-4">
              <Text variant="bodyStrong">Allow the camera for AR</Text>
              <Text variant="caption" tone="muted" className="mt-1">The camera view stays on your phone. Nothing is recorded or uploaded.</Text>
              <Button className="mt-3" label={camera && !camera.canAskAgain ? 'Open settings' : 'Allow camera'} onPress={() => (camera && !camera.canAskAgain ? Linking.openSettings() : requestCamera())} />
            </View>
          ) : null}
          {!here ? (
            <View className="rounded-card bg-card p-4">
              <Text variant="bodyStrong">{location.access === 'granted' ? 'Finding you…' : 'Location is off'}</Text>
              <Text variant="caption" tone="muted" className="mt-1">The lens places things by where you stand and which way you face.</Text>
              {location.access !== 'granted' ? <Button className="mt-3" label="Turn on location" onPress={() => location.request()} /> : null}
            </View>
          ) : null}
          {items.map((i) => (
            <Pressable key={i.id} onPress={() => setSelected(i.id)} className={cn('flex-row items-center gap-3 rounded-card bg-card p-3', selected === i.id && 'border-2 border-primary')}>
              <Icon icon={i.kind === 'merchant' ? Store01Icon : i.kind === 'quest' ? Target01Icon : i.kind === 'friend' ? UserGroupIcon : Tag01Icon} size="small" />
              <View className="flex-1">
                <Text variant="bodyStrong" numberOfLines={1}>{i.title}</Text>
                <Text variant="meta" tone="muted">{formatDistance(i.distanceM / 1000)} · {Math.round(i.bearing)}°</Text>
              </View>
              {!i.live ? <SimulatedTag /> : null}
            </Pressable>
          ))}
          {here && items.length === 0 ? <Text variant="caption" tone="muted">Nothing within {RANGE_KM} km on the layers you picked.</Text> : null}
        </ScrollView>
      )}

      {/* Top bar */}
      <View pointerEvents="box-none" className="absolute inset-x-0 top-0 px-4" style={{ paddingTop: insets.top + 8 }}>
        <View className="flex-row items-center gap-2">
          <IconButton icon={Cancel01Icon} label="Close AR lens" variant="secondary" onPress={close} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {LAYERS.map((l) => {
              const on = layers[l.value];
              const disabled = false;
              return (
                <Pressable
                  key={l.value}
                  disabled={disabled}
                  onPress={() => setLayers((s) => ({ ...s, [l.value]: !s[l.value] }))}
                  accessibilityState={{ selected: on, disabled }}
                  className={cn('h-10 flex-row items-center gap-1.5 rounded-full px-3', on ? 'bg-primary' : 'bg-card', disabled && 'opacity-50')}
                >
                  <Icon icon={l.icon} size="small" />
                  <Text variant="label">{l.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
        {arOn && !tracking ? (
          <View className="mt-3 self-center rounded-full bg-black/60 px-3 py-1.5">
            <Text variant="meta" tone="inverse">Move your phone slowly to start AR</Text>
          </View>
        ) : null}
      </View>

      {/* Bottom: selected item, tagging */}
      <View className="absolute inset-x-0 bottom-0 gap-3 px-4" style={{ paddingBottom: insets.bottom + 16 }}>
        {picked ? (
          <View className="rounded-card bg-card p-4">
            <View className="flex-row items-start justify-between gap-2">
              <View className="flex-1">
                <Text variant="bodyStrong">{picked.title}</Text>
                {picked.detail ? <Text variant="caption" tone="muted">{picked.detail}</Text> : null}
                <Text variant="meta" tone="muted" className="mt-1">{formatDistance(picked.distanceM / 1000)} away</Text>
              </View>
              {!picked.live ? <SimulatedTag /> : null}
            </View>
            <View className="mt-3 flex-row gap-2">
              <Button label="Directions" leftIcon={Navigation03Icon} className="flex-1" onPress={() => directions(picked)} />
              {picked.kind === 'tag' ? <Button variant="outline" label="Delete tag" onPress={() => { remove(picked.id.slice(4)); setSelected(undefined); }} /> : null}
              <IconButton icon={Cancel01Icon} label="Close" onPress={() => setSelected(undefined)} />
            </View>
          </View>
        ) : null}

        {tagging ? (
          <View className="rounded-card bg-card p-4">
            <View className="flex-row items-center justify-between">
              <Text variant="bodyStrong">Tag this spot</Text>
              <SimulatedTag />
            </View>
            <Text variant="meta" tone="muted">Saved on this phone only for now. Nobody else sees it yet.</Text>
            <View className="mt-3 gap-2">
              {(Object.keys(AR_TAG_KINDS) as ArTagKind[]).map((k) => (
                <Pressable key={k} onPress={() => setTagKind(k)} className={cn('rounded-control border p-3', tagKind === k ? 'border-primary bg-primary/10' : 'border-border')}>
                  <Text variant="label">{AR_TAG_KINDS[k].label}</Text>
                  <Text variant="meta" tone="muted">{AR_TAG_KINDS[k].hint}</Text>
                </Pressable>
              ))}
            </View>
            <Input className="mt-3" placeholder="Note (optional)" value={tagNote} onChangeText={setTagNote} maxLength={140} />
            <View className="mt-3 flex-row gap-2">
              <Button label="Save tag" leftIcon={Location01Icon} className="flex-1" disabled={!here} onPress={saveTag} />
              <Button variant="outline" label="Cancel" onPress={() => setTagging(false)} />
            </View>
          </View>
        ) : !picked ? (
          <Button label="Tag this spot" leftIcon={Tag01Icon} disabled={!here} onPress={() => setTagging(true)} />
        ) : null}
      </View>
    </SafeAreaView>
  );
}
