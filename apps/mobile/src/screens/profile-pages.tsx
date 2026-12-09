/** The four pages behind the buttons on Me: Collection, Passport, Memories, Activity. */
import * as React from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import Animated, { FlipInEasyY } from 'react-native-reanimated';
import { Award01Icon, CheckmarkCircle02Icon, CrownIcon, LockIcon, Passport01Icon, ViewIcon } from '@hugeicons/core-free-icons';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/controls';
import { Dialog } from '@/components/ui/dialog';
import { Icon } from '@/components/ui/icon';
import { Separator } from '@/components/ui/misc';
import { Progress } from '@/components/ui/progress';
import { Text } from '@/components/ui/text';
import { CompletedQuestCard } from '@/components/quests/quest-cards';
import { TransactionRow } from '@/components/wallet/wallet';
import { SimulatedTag } from '@/components/shared/section';
import { Page } from '@/components/shared/page';
import { useAppStore } from '@/hooks/use-app-store';
import { cn } from '@/lib/utils';
import { collectibles, memoryPlaces } from '@/services/mock-data';
import type { Collectible } from '@/services/types';
import { shadow } from '@/theme/tokens';

const rarityBadge = { common: 'default', rare: 'primary', legendary: 'epic' } as const;
const rarityLabel = { common: 'Common', rare: 'Rare', legendary: 'Legendary' } as const;

export function CollectionScreen() {
  const { width } = useWindowDimensions();
  const [reveal, setReveal] = React.useState<Collectible | null>(null);
  const tile = (Math.min(width, 520) - 40 - 12) / 2;
  return (
    <Page title="Collection" right={<SimulatedTag />}>
      <View className="flex-row flex-wrap gap-3">
        {collectibles.map((c) => (
          <Pressable key={c.id} onPress={() => setReveal(c)} accessibilityLabel={`${c.name}, ${c.rarity}`} className="overflow-hidden rounded-card bg-card" style={[{ width: tile }, shadow.sm]}>
            <Image source={{ uri: c.image }} style={{ width: '100%', height: tile }} contentFit="cover" transition={200} />
            <View className="absolute left-2 top-2">
              <Badge label={rarityLabel[c.rarity]} variant={rarityBadge[c.rarity]} icon={c.rarity === 'legendary' ? CrownIcon : undefined} />
            </View>
            <View className="p-3">
              <Text variant="bodyStrong" numberOfLines={1}>
                {c.name}
              </Text>
              <Text variant="meta" tone="muted">
                {new Date(c.earnedAt).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}
              </Text>
            </View>
          </Pressable>
        ))}
      </View>
      <Dialog
        open={!!reveal}
        onOpenChange={(o) => !o && setReveal(null)}
        title={reveal?.name ?? ''}
        description={reveal ? `Earned ${new Date(reveal.earnedAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}` : undefined}
      >
        {reveal ? (
          <Animated.View entering={FlipInEasyY.duration(600)} className="items-center">
            <View className="overflow-hidden rounded-promo border-4 border-primary" style={shadow.lg}>
              <Image source={{ uri: reveal.image }} style={{ width: 220, height: 220 }} contentFit="cover" />
            </View>
            <View className="mt-4 flex-row gap-2">
              <Badge label={reveal.rarity.toUpperCase()} variant={rarityBadge[reveal.rarity]} />
              <Badge label="Arc Testnet" icon={CheckmarkCircle02Icon} variant="outline" />
            </View>
          </Animated.View>
        ) : null}
      </Dialog>
    </Page>
  );
}

const COUNTIES = ['Nairobi', 'Kajiado', 'Nakuru', 'Kwale', 'Lamu', 'Narok', 'Nyeri', 'Kilifi', '?', '?', '?', '?'];

export function PassportScreen() {
  const { state } = useAppStore();
  const stamps = state.me.passportStamps;
  return (
    <Page title="Passport" right={<SimulatedTag />}>
      <View className="rounded-promo bg-secondary p-5" style={shadow.md}>
        <View className="flex-row items-center justify-between">
          <View>
            <Text variant="label" className="text-primary">
              EXPLORER PASSPORT
            </Text>
            <Text variant="h2" tone="inverse" className="mt-1">
              {stamps} of 47 counties
            </Text>
          </View>
          <Icon icon={Passport01Icon} size={34} color="primary" strokeWidth={1.4} />
        </View>
        <Progress value={(stamps / 47) * 100} track="dark" className="mt-3" />
        <View className="mt-5 flex-row flex-wrap justify-between gap-y-4">
          {COUNTIES.map((n, i) => {
            const locked = n === '?';
            return (
              <View key={i} className="w-[23%] items-center">
                <View className={cn('h-14 w-14 items-center justify-center rounded-full border-2 border-dashed', locked ? 'border-slate' : 'border-primary bg-primary/10')}>
                  <Icon icon={locked ? LockIcon : Award01Icon} size="standard" color={locked ? 'slateForeground' : 'primary'} />
                </View>
                <Text variant="meta" className={cn('mt-1.5', locked ? 'text-slate-foreground' : 'text-white')}>
                  {locked ? 'Locked' : n}
                </Text>
              </View>
            );
          })}
        </View>
      </View>
    </Page>
  );
}

export function MemoriesScreen() {
  const [publicMem, setPublicMem] = React.useState<Record<string, boolean>>(Object.fromEntries(memoryPlaces.map((m) => [m.id, m.public])));
  return (
    <Page title="Memories" right={<SimulatedTag />}>
      <Text variant="caption" tone="muted">
        Choose which places appear on your public Memory Map.
      </Text>
      {memoryPlaces.map((m) => (
        <Card key={m.id} className="flex-row items-center gap-3 p-3">
          <Image source={{ uri: m.image }} style={{ width: 56, height: 56, borderRadius: 12 }} contentFit="cover" />
          <View className="flex-1">
            <Text variant="bodyStrong">{m.name}</Text>
            <View className="mt-0.5 flex-row items-center gap-1">
              <Icon icon={publicMem[m.id] ? ViewIcon : LockIcon} size="inline" color="mutedForeground" />
              <Text variant="caption" tone="muted">
                {new Date(m.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} · {publicMem[m.id] ? 'Public' : 'Only you'}
              </Text>
            </View>
          </View>
          <Switch checked={publicMem[m.id]} onCheckedChange={(v) => setPublicMem((p) => ({ ...p, [m.id]: v }))} label={`Show ${m.name} publicly`} />
        </Card>
      ))}
    </Page>
  );
}

export function ActivityScreen() {
  const { state } = useAppStore();
  const completed = state.quests.filter((q) => q.status === 'completed');
  const open = (id: string) => router.push({ pathname: '/quest/[id]', params: { id } });
  return (
    <Page title="Activity">
      <Text variant="label" tone="muted">
        REWARDS TO CLAIM
      </Text>
      {completed.map((q) => (
        <CompletedQuestCard key={q.id} quest={q} claimed={state.claimed.includes(q.id)} onPress={() => open(q.id)} onClaim={() => open(q.id)} />
      ))}
      <View className="mt-4 flex-row items-center justify-between">
        <Text variant="label" tone="muted">
          TRANSACTIONS
        </Text>
        <SimulatedTag />
      </View>
      <Card className="px-4 py-1">
        {state.transactions.map((t, i) => (
          <React.Fragment key={t.id}>
            {i ? <Separator /> : null}
            <TransactionRow tx={t} />
          </React.Fragment>
        ))}
      </Card>
    </Page>
  );
}
