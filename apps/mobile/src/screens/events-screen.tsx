import * as React from 'react';
import { Pressable, ScrollView, View, Share } from 'react-native';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Add01Icon, Calendar03Icon, CheckmarkCircle02Icon, Location01Icon, SparklesIcon, Ticket01Icon, UserAdd01Icon, UserGroupIcon } from '@hugeicons/core-free-icons';
import { AvatarGroup } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { Tabs, TabsList } from '@/components/ui/tabs';
import { Text } from '@/components/ui/text';
import { EventCard, EventRow, FeaturedEventCard } from '@/components/events/event-cards';
import { EpicQuestCard } from '@/components/quests/quest-cards';
import { PaymentConfirmDialog } from '@/components/wallet/wallet';
import { EmptyState, MetaItem, Rail, Section, SectionHeader } from '@/components/shared/section';
import { useTabBarSpace } from '@/components/navigation/tab-bar';
import { eventCategories } from '@/constants/categories';
import { useAppStore } from '@/hooks/use-app-store';
import { cn } from '@/lib/utils';
import { events } from '@/services/mock-data';
import type { EventCategory, SideEvent } from '@/services/types';
import { shadow } from '@/theme/tokens';

type Cat = 'all' | EventCategory;
const cats: Cat[] = ['all', 'football', 'basketball', 'chess', 'concert', 'festival', 'hiking', 'cycling', 'camping'];

export function EventsScreen() {
  const tabSpace = useTabBarSpace();
  const { state, dispatch } = useAppStore();
  const [tab, setTab] = React.useState('discover');
  const [cat, setCat] = React.useState<Cat>('all');
  const [selected, setSelected] = React.useState<SideEvent | null>(null);
  const [paying, setPaying] = React.useState(false);
  const [going, setGoing] = React.useState<string[]>(['ev-sauti']);

  const epic = state.quests.find((q) => q.isEpic)!;
  const list = events.filter((e) => cat === 'all' || e.category === cat);
  const sports = events.filter((e) => ['football', 'basketball', 'chess'].includes(e.category));
  const culture = events.filter((e) => ['concert', 'festival'].includes(e.category));
  const community = events.filter((e) => e.communityOrganized);

  const join = (e: SideEvent) => {
    if (e.priceUsdc > 0) setPaying(true);
    else {
      setGoing((g) => [...g, e.id]);
      setSelected(null);
    }
  };

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-background">
      <ScrollView contentContainerStyle={{ paddingTop: 8, paddingBottom: tabSpace }} showsVerticalScrollIndicator={false} stickyHeaderIndices={[1]}>
        <View className="flex-row items-center justify-between px-5 pb-4">
          <View>
            <Text variant="h1" accessibilityRole="header">
              Events
            </Text>
            <Text variant="caption" tone="muted">
              What’s happening around Nairobi
            </Text>
          </View>
          <IconButton icon={Add01Icon} label="Create a quest or event" variant="secondary" onPress={() => router.push('/quest/create')} />
        </View>

        <View className="bg-background px-5 pb-3">
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList
              value={tab}
              tabs={[
                { value: 'discover', label: 'Discover' },
                { value: 'going', label: `Going · ${going.length}` },
              ]}
            />
          </Tabs>
        </View>

        {tab === 'going' ? (
          <View className="gap-3 px-5 pt-2">
            {going.length ? (
              events
                .filter((e) => going.includes(e.id))
                .map((e) => <EventRow key={e.id} event={e} onPress={() => setSelected(e)} onJoin={() => setSelected(e)} />)
            ) : (
              <EmptyState icon={Ticket01Icon} title="No plans yet" body="Join an event and your tickets show up here." />
            )}
          </View>
        ) : (
          <>
            <FeaturedEventCard event={events[0]} onPress={() => setSelected(events[0])} />

            <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-6" contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
              {cats.map((c) => {
                const active = c === cat;
                const meta = c === 'all' ? { label: 'All', icon: Calendar03Icon } : eventCategories[c];
                return (
                  <Pressable
                    key={c}
                    onPress={() => setCat(c)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    className={cn('h-10 flex-row items-center gap-1.5 rounded-full border px-3.5', active ? 'border-secondary bg-secondary' : 'border-border bg-card')}
                  >
                    <Icon icon={meta.icon} size="small" color={active ? 'primary' : 'foreground'} />
                    <Text variant="label" className={active ? 'text-white' : 'text-foreground'}>
                      {meta.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {cat !== 'all' ? (
              <Section className="mt-5">
                <View className="gap-3 px-5">
                  {list.length ? list.map((e) => <EventRow key={e.id} event={e} onPress={() => setSelected(e)} onJoin={() => setSelected(e)} />) : <EmptyState icon={Calendar03Icon} title="Nothing scheduled" body="Check back soon, or create one yourself." />}
                </View>
              </Section>
            ) : (
              <>
                <Section>
                  <SectionHeader title="Upcoming this month" />
                  <Rail snap={248}>
                    {events.map((e) => (
                      <EventCard key={e.id} event={e} onPress={() => setSelected(e)} />
                    ))}
                  </Rail>
                </Section>

                <Section>
                  <SectionHeader title="Epic Quests" subtitle="Hundreds of explorers, one shared goal" />
                  <EpicQuestCard quest={epic} onPress={() => router.push({ pathname: '/quest/[id]', params: { id: epic.id } })} />
                </Section>

                <Section>
                  <SectionHeader title="Sports & games" />
                  <Rail snap={220}>
                    {sports.map((e) => (
                      <EventCard key={e.id} event={e} width={220} onPress={() => setSelected(e)} />
                    ))}
                  </Rail>
                </Section>

                <Section>
                  <SectionHeader title="Concerts & festivals" />
                  <Rail snap={220}>
                    {culture.map((e) => (
                      <EventCard key={e.id} event={e} width={220} onPress={() => setSelected(e)} />
                    ))}
                  </Rail>
                </Section>

                <Section>
                  <SectionHeader title="Organised by the community" />
                  <View className="gap-3 px-5">
                    {community.map((e) => (
                      <EventRow key={e.id} event={e} onPress={() => setSelected(e)} onJoin={() => setSelected(e)} />
                    ))}
                  </View>
                </Section>
              </>
            )}
          </>
        )}
      </ScrollView>

      <Sheet open={!!selected} onOpenChange={(o) => !o && setSelected(null)} snapPoints={[0.72]}>
        {selected ? (
          <ScrollView contentContainerClassName="px-5 pb-4">
            <Image source={{ uri: selected.cover }} style={{ width: '100%', height: 170, borderRadius: 20 }} contentFit="cover" />
            <View className="mt-4 flex-row gap-2">
              <Badge label={eventCategories[selected.category].label} icon={eventCategories[selected.category].icon} />
              {selected.nftSouvenir ? <Badge label="NFT souvenir" icon={SparklesIcon} variant="epic" /> : null}
            </View>
            <Text variant="h1" className="mt-2">
              {selected.title}
            </Text>
            <View className="mt-2 gap-1.5">
              <MetaItem icon={Calendar03Icon} label={new Date(selected.startsAt).toLocaleString('en-US', { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} />
              <MetaItem icon={Location01Icon} label={`${selected.venue}, ${selected.area}`} />
              <MetaItem icon={UserGroupIcon} label={`Organised by ${selected.organizer}`} />
            </View>
            <View className="mt-4 flex-row items-center justify-between rounded-input bg-muted p-3">
              <View className="flex-row items-center gap-2">
                <AvatarGroup people={selected.attendees} total={selected.attendeeCount} size={28} />
                <Text variant="caption" tone="muted">
                  going
                </Text>
              </View>
              <Text variant="h3">{selected.priceUsdc ? `${selected.priceUsdc} USDC` : 'Free'}</Text>
            </View>
            <View className="mt-5 flex-row gap-3" style={shadow.none}>
              <Button label="Invite" variant="outline" leftIcon={UserAdd01Icon} className="flex-1" onPress={() => Share.share({ message: `Join me at ${selected.title} (${selected.venue}, ${selected.area}) on SideQuest.` }).catch(() => {})} />
              {going.includes(selected.id) ? (
                <Button label="You’re going" variant="secondary" leftIcon={CheckmarkCircle02Icon} className="flex-[1.5]" disabled />
              ) : (
                <Button label={selected.priceUsdc ? 'Get ticket' : 'Join event'} leftIcon={Ticket01Icon} className="flex-[1.5]" onPress={() => join(selected)} />
              )}
            </View>
          </ScrollView>
        ) : null}
      </Sheet>

      {selected ? (
        <PaymentConfirmDialog
          open={paying}
          onOpenChange={setPaying}
          title="Buy ticket"
          recipient={selected.organizer}
          amount={selected.priceUsdc}
          balance={state.me.balanceUsdc}
          onConfirm={async () => {
            await new Promise((r) => setTimeout(r, 900));
            dispatch({ type: 'wallet/debit', amount: selected.priceUsdc, tx: { id: `tk-${Date.now()}`, kind: 'ticket', counterparty: selected.title, amountUsdc: -selected.priceUsdc, at: new Date().toISOString(), status: 'confirmed' } });
            setGoing((g) => [...g, selected.id]);
            setPaying(false);
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}
