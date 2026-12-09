import * as React from 'react';
import { ScrollView, View, Share } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowLeft01Icon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  Coins01Icon,
  FavouriteIcon,
  Flag01Icon,
  Location01Icon,
  Navigation03Icon,
  Route01Icon,
  Search01Icon,
  Share08Icon,
  SparklesIcon,
  Tick02Icon,
  ZapIcon,
} from '@hugeicons/core-free-icons';
import { Avatar, AvatarGroup } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Icon } from '@/components/ui/icon';
import { Separator } from '@/components/ui/misc';
import { Progress } from '@/components/ui/progress';
import { Sheet } from '@/components/ui/sheet';
import { Tabs, TabsList } from '@/components/ui/tabs';
import { Text } from '@/components/ui/text';
import { CheckpointTimeline } from '@/components/quests/checkpoint-timeline';
import { RoutePreview } from '@/components/maps/route-preview';
import { PaymentConfirmDialog } from '@/components/wallet/wallet';
import { Celebration } from '@/components/shared/celebration';
import { EmptyState, SimulatedTag } from '@/components/shared/section';
import { difficultyMeta, questCategories } from '@/constants/categories';
import { useAppStore, useQuest } from '@/hooks/use-app-store';
import { toAgeInput, usePlayerAge } from '@/hooks/use-age';
import { questAgeFit } from '@sidequest/shared';
import { cn, formatDistance, formatDuration, formatNumber } from '@/lib/utils';
import { primaryAction, questProgress } from '@/services/quest-engine';
import { shadow } from '@/theme/tokens';

export function QuestDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const quest = useQuest(id);
  const insets = useSafeAreaInsets();
  const { state, dispatch } = useAppStore();
  const [tab, setTab] = React.useState('overview');
  const [paying, setPaying] = React.useState(false);
  const [saved, setSaved] = React.useState(false);
  const [joinedOpen, setJoinedOpen] = React.useState(false);
  const [checkinOpen, setCheckinOpen] = React.useState(false);
  const [celebrate, setCelebrate] = React.useState(false);
  const [checking, setChecking] = React.useState(false);
  const { age } = usePlayerAge();

  if (!quest) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <EmptyState icon={Search01Icon} title="Quest not found" body="It may have ended or been removed." action={<Button label="Go back" onPress={() => router.back()} />} />
      </View>
    );
  }

  const ageFit = questAgeFit(toAgeInput(quest), age);
  const blockedForAge = !ageFit.allowed && quest.status === 'published';
  const cta = primaryAction(quest);
  const pct = questProgress(quest);
  const next = quest.checkpoints.find((c) => !c.reached);
  const claimed = state.claimed.includes(quest.id);
  const isLive = quest.status === 'active' || quest.status === 'joined';
  const cat = questCategories[quest.category];
  const diff = difficultyMeta[quest.difficulty];
  const rewardShare = quest.rewardPoolUsdc ? Math.round((quest.rewardPoolUsdc / Math.max(quest.participantCount, 1)) * 100) / 100 : 0;

  const doJoin = () => {
    dispatch({ type: 'quest/transition', id: quest.id, to: 'joined' });
    setJoinedOpen(true);
  };

  const onCta = () => {
    if (cta.action === 'join' && blockedForAge) return;
    if (cta.action === 'join') return cta.requiresPayment ? setPaying(true) : doJoin();
    if (cta.action === 'continue') return setCheckinOpen(true);
    if (cta.action === 'claim' && !claimed) setCelebrate(true);
  };

  const checkIn = () => {
    if (!next) return;
    setChecking(true);
    // SIMULATED GPS verification. Real check-ins are validated server-side (distance, speed, device attestation).
    setTimeout(() => {
      if (quest.status === 'joined') dispatch({ type: 'quest/transition', id: quest.id, to: 'active' });
      dispatch({ type: 'quest/checkpoint', id: quest.id, checkpointId: next.id });
      setChecking(false);
      const remaining = quest.checkpoints.filter((c) => !c.reached).length - 1;
      if (remaining <= 0) {
        setCheckinOpen(false);
        setCelebrate(true);
      }
    }, 900);
  };

  return (
    <SafeAreaView edges={['left', 'right']} className="flex-1 bg-background">
      <ScrollView contentContainerStyle={{ paddingBottom: 140 + insets.bottom }} showsVerticalScrollIndicator={false}>
        {/* Hero image */}
        <View style={{ height: 340 }}>
          <Image source={{ uri: quest.cover }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={250} />
          <LinearGradient colors={['rgba(25,33,38,0.45)', 'rgba(25,33,38,0)', 'rgba(25,33,38,0.35)']} locations={[0, 0.4, 1]} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
          <View className="absolute inset-x-0 flex-row justify-between px-4" style={{ top: insets.top + 8 }}>
            <IconButton icon={ArrowLeft01Icon} label="Back" variant="glass" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
            <View className="flex-row gap-2">
              <IconButton icon={Share08Icon} label="Share quest" variant="glass" onPress={() => Share.share({ message: `${quest.title} on SideQuest: sidequest://quest/${quest.id}` }).catch(() => {})} />
              <IconButton icon={FavouriteIcon} label={saved ? 'Saved' : 'Save quest'} variant={saved ? 'primary' : 'glass'} onPress={() => setSaved((v) => !v)} />
            </View>
          </View>
        </View>

        <View className="-mt-6 rounded-t-sheet bg-background px-5 pt-6">
          <View className="flex-row flex-wrap gap-2">
            <Badge label={cat.label} icon={cat.icon} />
            <Badge label={diff.label} variant={diff.badge} dot />
            {quest.status === 'completed' ? <Badge label="Completed" variant="success" icon={CheckmarkCircle02Icon} /> : null}
            {isLive ? <Badge label="In progress" variant="dark" dot /> : null}
          </View>
          <Text variant="h1" className="mt-3">
            {quest.title}
          </Text>
          <View className="mt-1 flex-row items-center gap-1">
            <Icon icon={Location01Icon} size="small" color="mutedForeground" />
            <Text variant="body" tone="muted">
              {quest.area}
            </Text>
          </View>

          {/* Key stats */}
          <View className="mt-5 flex-row rounded-card bg-card py-4" style={shadow.sm}>
            {[
              { icon: Route01Icon, v: formatDistance(quest.distanceKm), l: 'Distance' },
              { icon: Clock01Icon, v: formatDuration(quest.durationMin), l: 'Duration' },
              { icon: ZapIcon, v: formatNumber(quest.xp), l: 'XP' },
              { icon: Coins01Icon, v: quest.entryFeeUsdc ? `${quest.entryFeeUsdc}` : 'Free', l: quest.entryFeeUsdc ? 'USDC entry' : 'Entry' },
            ].map((s, i) => (
              <View key={s.l} className={cn('flex-1 items-center', i && 'border-l border-border')}>
                <Icon icon={s.icon} size="small" color="mutedForeground" />
                <Text variant="h3" className="mt-1.5 font-lato-black">
                  {s.v}
                </Text>
                <Text variant="meta" tone="muted">
                  {s.l}
                </Text>
              </View>
            ))}
          </View>

          {isLive ? (
            <Card tone="dark" className="mt-4 p-4">
              <View className="flex-row justify-between">
                <Text variant="label" className="text-primary">
                  YOUR PROGRESS
                </Text>
                <Text variant="label" tone="inverse">
                  {pct}%
                </Text>
              </View>
              <Progress value={pct} track="dark" className="mt-2" />
              <Text variant="caption" className="mt-2 text-slate-foreground">
                Next checkpoint: {next?.name ?? 'Finish line'}
              </Text>
            </Card>
          ) : null}

          {/* Creator + participants */}
          <View className="mt-5 flex-row items-center justify-between">
            <View className="flex-row items-center gap-2.5">
              <Avatar uri={quest.creator.avatar} name={quest.creator.name} size={40} />
              <View>
                <Text variant="caption" tone="muted">
                  Created by
                </Text>
                <Text variant="bodyStrong">{quest.creator.name}</Text>
              </View>
            </View>
            <View className="items-end">
              <AvatarGroup people={quest.participants} total={quest.participantCount} size={28} />
              <Text variant="meta" tone="muted" className="mt-1">
                {quest.participantCount}
                {quest.participantLimit ? ` / ${quest.participantLimit}` : ''} explorers
              </Text>
            </View>
          </View>

          <View className="mt-6">
            <Tabs value={tab} onValueChange={setTab}>
              <TabsList
                value={tab}
                tabs={[
                  { value: 'overview', label: 'Overview' },
                  { value: 'route', label: 'Route' },
                  { value: 'rewards', label: 'Rewards' },
                ]}
              />
            </Tabs>
          </View>

          {tab === 'overview' ? (
            <View className="mt-5">
              <Text variant="body" className="leading-[22px]">
                {quest.description}
              </Text>
              <Text variant="h3" className="mb-3 mt-6">
                Objectives
              </Text>
              <View className="gap-2.5">
                {quest.objectives.map((o) => (
                  <View key={o.id} className="flex-row items-center gap-3">
                    <View className={cn('h-6 w-6 items-center justify-center rounded-control', o.done ? 'bg-secondary' : 'border border-input bg-card')}>
                      {o.done ? <Icon icon={Tick02Icon} size="inline" color="primary" strokeWidth={2.6} /> : null}
                    </View>
                    <Text variant="body" className={cn('flex-1', o.done && 'text-muted-foreground line-through')}>
                      {o.title}
                    </Text>
                  </View>
                ))}
              </View>
              {quest.requirements.length ? (
                <>
                  <Text variant="h3" className="mb-3 mt-6">
                    What you’ll need
                  </Text>
                  <View className="flex-row flex-wrap gap-2">
                    {quest.requirements.map((r) => (
                      <View key={r} className="rounded-control bg-muted px-3 py-2">
                        <Text variant="caption">{r}</Text>
                      </View>
                    ))}
                  </View>
                </>
              ) : null}
              <Text variant="h3" className="mb-3 mt-6">
                Cost
              </Text>
              <Card className="px-4 py-1">
                {[
                  { k: 'Entry fee', v: quest.entryFeeUsdc ? `${quest.entryFeeUsdc} USDC` : 'Free' },
                  { k: 'Paid to', v: quest.entryFeeUsdc ? 'Quest reward vault' : '—' },
                  { k: 'Refund if cancelled', v: quest.entryFeeUsdc ? 'Yes, automatic' : '—' },
                ].map((r, i) => (
                  <React.Fragment key={r.k}>
                    {i ? <Separator /> : null}
                    <View className="flex-row justify-between py-3">
                      <Text variant="body" tone="muted">
                        {r.k}
                      </Text>
                      <Text variant="bodyStrong">{r.v}</Text>
                    </View>
                  </React.Fragment>
                ))}
              </Card>
            </View>
          ) : null}

          {tab === 'route' ? (
            <View className="mt-5">
              <RoutePreview checkpoints={quest.checkpoints} height={180} />
              <Button label="Open in Explore" variant="outline" leftIcon={Navigation03Icon} className="mb-6 mt-3" onPress={() => router.push('/explore')} />
              <CheckpointTimeline checkpoints={quest.checkpoints} />
            </View>
          ) : null}

          {tab === 'rewards' ? (
            <View className="mt-5 gap-3">
              <Card tone="lime" elevation="none" className="flex-row items-center gap-4 p-4">
                <View className="h-12 w-12 items-center justify-center rounded-full bg-secondary">
                  <Icon icon={ZapIcon} color="primary" />
                </View>
                <View className="flex-1">
                  <Text variant="h2" className="text-primary-foreground">
                    {formatNumber(quest.xp)} XP
                  </Text>
                  <Text variant="caption" className="text-primary-foreground/70">
                    Awarded on completion
                  </Text>
                </View>
              </Card>
              {quest.rewardPoolUsdc ? (
                <Card className="flex-row items-center gap-4 p-4">
                  <View className="h-12 w-12 items-center justify-center rounded-full bg-muted">
                    <Icon icon={Coins01Icon} />
                  </View>
                  <View className="flex-1">
                    <Text variant="h2">{formatNumber(quest.rewardPoolUsdc)} USDC pool</Text>
                    <Text variant="caption" tone="muted">
                      Split between finishers · about {rewardShare} USDC each today
                    </Text>
                  </View>
                </Card>
              ) : null}
              {quest.nftReward ? (
                <Card tone="dark" className="flex-row items-center gap-4 p-4">
                  <View className="h-12 w-12 items-center justify-center rounded-full bg-epic">
                    <Icon icon={SparklesIcon} color="white" />
                  </View>
                  <View className="flex-1">
                    <Text variant="h3" tone="inverse">
                      {quest.nftReward}
                    </Text>
                    <Text variant="caption" className="text-slate-foreground">
                      Collectible minted to your wallet on Arc
                    </Text>
                  </View>
                </Card>
              ) : null}
            </View>
          ) : null}
        </View>
      </ScrollView>

      {/* Sticky CTA */}
      <View className="absolute inset-x-0 bottom-0 flex-row items-center gap-3 border-t border-border bg-card px-5 pt-3" style={[{ paddingBottom: Math.max(insets.bottom, 16) }, shadow.lg]}>
        <View className="flex-1">
          <Text variant="caption" tone="muted">
            {quest.status === 'completed' ? (claimed ? 'Reward claimed' : 'Reward ready') : 'Entry'}
          </Text>
          <Text variant="h2">{quest.status === 'completed' ? `+${quest.xp} XP` : quest.entryFeeUsdc ? `${quest.entryFeeUsdc} USDC` : 'Free'}</Text>
          {ageFit.reasons[0] ? (
            <Text variant="caption" tone={blockedForAge ? 'destructive' : 'muted'} numberOfLines={2}>
              {ageFit.reasons[0]}
            </Text>
          ) : null}
        </View>
        <Button
          label={quest.status === 'completed' && claimed ? 'Claimed' : blockedForAge ? 'Not for your age' : cta.label}
          leftIcon={cta.action === 'continue' ? Flag01Icon : cta.action === 'claim' ? SparklesIcon : undefined}
          size="lg"
          className="flex-[1.6]"
          variant={quest.status === 'completed' && claimed ? 'soft' : 'primary'}
          disabled={cta.action === 'none' || (quest.status === 'completed' && claimed) || (cta.action === 'join' && blockedForAge)}
          onPress={onCta}
        />
      </View>

      <PaymentConfirmDialog
        open={paying}
        onOpenChange={setPaying}
        title="Join paid quest"
        recipient={`${quest.title} · reward vault`}
        amount={quest.entryFeeUsdc}
        balance={state.me.balanceUsdc}
        onConfirm={async () => {
          await new Promise((r) => setTimeout(r, 900));
          dispatch({ type: 'wallet/debit', amount: quest.entryFeeUsdc, tx: { id: `qf-${Date.now()}`, kind: 'sent', counterparty: quest.title, amountUsdc: -quest.entryFeeUsdc, at: new Date().toISOString(), status: 'confirmed' } });
          setPaying(false);
          doJoin();
        }}
      />

      <Dialog
        open={joinedOpen}
        onOpenChange={setJoinedOpen}
        title="You’re in!"
        description={`Head to ${quest.checkpoints[0]?.name ?? 'the start'} to check in and start the clock.`}
        icon={
          <View className="h-14 w-14 items-center justify-center rounded-full bg-primary">
            <Icon icon={Flag01Icon} size="action" color="primaryForeground" />
          </View>
        }
        footer={<Button label="Let’s go" size="lg" fullWidth onPress={() => setJoinedOpen(false)} />}
      />

      <Sheet open={checkinOpen} onOpenChange={setCheckinOpen} snapPoints={[500]} title="Check in" scrollable>
        {next ? (
          <View className="px-5">
            <View className="items-center">
              <View className="h-20 w-20 items-center justify-center rounded-full bg-primary/30">
                <View className="h-12 w-12 items-center justify-center rounded-full bg-primary">
                  <Icon icon={Location01Icon} size="action" color="primaryForeground" />
                </View>
              </View>
              <Text variant="h2" className="mt-3">
                {next.name}
              </Text>
              <Text variant="caption" tone="muted" className="mt-1">
                You’re within {next.radiusM} m · verification: {next.verification.toUpperCase()}
              </Text>
              <SimulatedTag className="mt-2 self-center" />
            </View>
            <Button label="Verify & check in" size="lg" fullWidth className="mt-6" loading={checking} onPress={checkIn} />
            <Button label="Navigate there" variant="ghost" leftIcon={Navigation03Icon} fullWidth className="mt-2" onPress={() => router.push('/explore')} />
          </View>
        ) : null}
      </Sheet>

      <Celebration
        open={celebrate}
        title={quest.title}
        xp={quest.xp}
        usdc={rewardShare || undefined}
        nft={quest.nftReward}
        onDone={() => {
          dispatch({ type: 'reward/claim', id: quest.id, xp: quest.xp, usdc: rewardShare });
          setCelebrate(false);
        }}
      />
    </SafeAreaView>
  );
}
