import * as React from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { Add01Icon, Coins01Icon } from '@hugeicons/core-free-icons';
import { Icon } from '@/components/ui/icon';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Text } from '@/components/ui/text';
import { Rail, Section, SectionHeader } from '@/components/shared/section';
import { useChainQuests, useQuestChainConfig } from '@/hooks/use-chain-quests';
import { shadow } from '@/theme/tokens';

/** LIVE: quests with USDC prizes on Arc, from the API's indexer. Hidden when on-chain quests are off. */
export function ChainQuestsRail() {
  const cfg = useQuestChainConfig();
  const list = useChainQuests('open');
  if (!cfg.data?.enabled) return null;
  return (
    <Section>
      <SectionHeader title="Prize quests" subtitle="LIVE on Arc · USDC held by the contract" action="Create" onAction={() => router.push('/quest/create-chain')} />
      <Rail snap={232}>
        {(list.data ?? []).map((q) => (
          <PressableScale
            key={q.id}
            onPress={() => router.push({ pathname: '/quest/chain/[id]', params: { id: q.id } })}
            accessibilityRole="button"
            accessibilityLabel={`${q.title}, ${q.prizePoolUsdc} USDC prize${q.sponsored ? `, sponsored by ${q.sponsorName}` : ''}`}
            className="w-[220px] rounded-card bg-card p-4"
            style={shadow.sm}
          >
            <View className="flex-row items-center gap-1.5">
              <Icon icon={Coins01Icon} size="small" color="primary" />
              <Text variant="label" className="flex-1">{q.prizePoolUsdc} USDC</Text>
              {q.sponsored ? <Text variant="caption" className="rounded-full bg-primary/15 px-2 py-0.5">Sponsored</Text> : null}
            </View>
            <Text variant="bodyStrong" numberOfLines={2} className="mt-2">
              {q.title}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {q.sponsored ? `${q.sponsorName} · ` : ''}{q.area || 'Pinned finish'} · {q.joinedCount} joined
            </Text>
          </PressableScale>
        ))}
        <PressableScale
          onPress={() => router.push('/quest/create-chain')}
          accessibilityRole="button"
          accessibilityLabel="Create a prize quest"
          className="w-[150px] items-center justify-center rounded-card border-2 border-dashed border-border p-4"
        >
          <Icon icon={Add01Icon} color="primary" />
          <Text variant="label" className="mt-2 text-center">
            {list.data?.length ? 'Create one' : 'Be the first'}
          </Text>
        </PressableScale>
      </Rail>
    </Section>
  );
}
