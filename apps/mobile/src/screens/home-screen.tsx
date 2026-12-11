import * as React from "react";
import { Pressable, ScrollView, View } from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Add01Icon, Notification03Icon } from "@hugeicons/core-free-icons";
import { Avatar, AvatarGroup } from "@/components/ui/avatar";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import {
  ActiveQuestCard,
  CompactQuestCard,
  FeaturedQuestCard,
  QuestCardSkeleton,
} from "@/components/quests/quest-cards";
import {
  RandomQuestCard,
  RandomQuestSheet,
} from "@/components/quests/random-quest";
import { EventRow } from "@/components/events/event-cards";
import { StepHero } from "@/components/profile/activity";
import { ChainQuestsRail } from "@/components/quests/chain-quests";
import { WalletPill } from "@/components/wallet/wallet";
import { useArcWallet } from "@/hooks/use-arc-wallet";
import { Rail, Section, SectionHeader, SimulatedTag } from "@/components/shared/section";
import { useTabBarSpace } from "@/components/navigation/tab-bar";
import { useAppStore, useSimulatedLoad } from "@/hooks/use-app-store";
import { useQuestsForAge } from "@/hooks/use-age";
import { useNotifications } from "@/hooks/use-safety";
import { dailyActivity, events, friendsExploring } from "@/services/mock-data";
import { shadow } from "@/theme/tokens";

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export function HomeScreen() {
  const bottomSpace = useTabBarSpace();
  const { state } = useAppStore();
  const wallet = useArcWallet();
  const loading = useSimulatedLoad();
  const [randomOpen, setRandomOpen] = React.useState(false);
  const notifications = useNotifications();
  const unread = notifications.data?.filter((n) => !n.readAt).length ?? 0;

  // Only quests that suit the player's age, best match first.
  const { quests: forAge } = useQuestsForAge(state.quests);
  const featured = forAge.find((q) => q.id === "q-ngong") ?? forAge.find((q) => q.status === "published" && !q.isEpic) ?? state.quests[0];
  const active = state.quests.find((q) => q.status === "active");
  const nearby = forAge.filter(
    (q) => q.status === "published" && !q.isEpic && q.id !== featured.id,
  );
  const open = (id: string) =>
    router.push({ pathname: "/quest/[id]", params: { id } });

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-background">
      <ScrollView
        contentContainerStyle={{
          paddingTop: 8,
          paddingBottom: bottomSpace,
        }}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View className="flex-row items-center gap-3 px-5 pb-4">
          <Pressable
            onPress={() => router.push("/me")}
            accessibilityLabel="Your profile"
          >
            <Avatar uri={state.me.avatar} name={state.me.name} size={44} />
          </Pressable>
          <View className="flex-1">
            <Text variant="caption" tone="muted">
              {greeting()},
            </Text>
            <Text variant="h2" numberOfLines={1}>
              {state.me.name.split(" ")[0]}
            </Text>
          </View>
          <WalletPill
            balance={
              wallet.status === "ready" ? (wallet.balance ?? 0) : undefined
            }
            onPress={() =>
              router.push(wallet.status === "ready" ? "/me" : "/onboarding")
            }
          />
          <Pressable
            onPress={() => router.push("/notifications")}
            accessibilityRole="button"
            accessibilityLabel={unread ? `Notifications, ${unread} unread` : "Notifications"}
            className="h-10 w-10 items-center justify-center rounded-full bg-card active:opacity-70"
            style={shadow.sm}
          >
            <Icon icon={Notification03Icon} size="standard" />
            {unread ? <View className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full border border-card bg-destructive" /> : null}
          </Pressable>
        </View>

        {/* Steps first: the day starts with how far you've walked */}
        <StepHero activity={dailyActivity} onPress={() => router.push("/settings/steps")} />

        <Section className="mt-6">
          <SectionHeader title="Today’s pick" action="All quests" onAction={() => router.push("/explore")} />
        </Section>
        <FeaturedQuestCard quest={featured} onPress={() => open(featured.id)} />

        <Section className="mt-5">
          <RandomQuestCard onPress={() => setRandomOpen(true)} />
        </Section>

        <ChainQuestsRail />

        {active ? (
          <Section>
            <SectionHeader title="Continue exploring" />
            <ActiveQuestCard quest={active} onPress={() => open(active.id)} />
          </Section>
        ) : null}

        <Section>
          <SectionHeader
            title="Nearby adventures"
            action="Map"
            onAction={() => router.push("/explore")}
          />
          <Rail snap={224}>
            {loading
              ? [0, 1, 2].map((i) => <QuestCardSkeleton key={i} />)
              : nearby.map((q) => (
                  <CompactQuestCard
                    key={q.id}
                    quest={q}
                    onPress={() => open(q.id)}
                  />
                ))}
            <Pressable
              onPress={() => router.push("/quest/create")}
              accessibilityLabel="Create a quest"
              className="w-[150px] items-center justify-center rounded-card border-2 border-dashed border-border"
            >
              <View className="h-12 w-12 items-center justify-center rounded-full bg-secondary">
                <Icon icon={Add01Icon} color="primary" strokeWidth={2.2} />
              </View>
              <Text variant="label" className="mt-2">
                Create a quest
              </Text>
            </Pressable>
          </Rail>
        </Section>

        <Section>
          <SectionHeader
            title="Upcoming events"
            action="All events"
            onAction={() => router.push("/events")}
          />
          <View className="gap-3 px-5">
            {events.slice(0, 3).map((e) => (
              <EventRow key={e.id} event={e} onPress={() => router.push("/events")} onJoin={() => router.push("/events")} />
            ))}
          </View>
        </Section>

        <Section>
          <SectionHeader title="Friends exploring" subtitle="Live now" />
          <SimulatedTag className="mx-5 mb-2" />
          <View
            className="mx-5 rounded-card bg-card px-4 py-1"
            style={shadow.sm}
          >
            {friendsExploring.map((f, i) => (
              <View
                key={f.person.id}
                className={`flex-row items-center gap-3 py-3 ${i ? "border-t border-border" : ""}`}
              >
                <View>
                  <Avatar
                    uri={f.person.avatar}
                    name={f.person.name}
                    size={40}
                  />
                  <View className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-card bg-success" />
                </View>
                <View className="flex-1">
                  <Text variant="bodyStrong">
                    {f.person.name.split(" ")[0]}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {f.activity} · {f.where}
                  </Text>
                </View>
                <Text variant="meta" tone="muted">
                  {f.minutesAgo}m
                </Text>
              </View>
            ))}
          </View>
          <View className="mt-3 flex-row items-center gap-2 px-5">
            <AvatarGroup
              people={friendsExploring.map((f) => f.person)}
              total={14}
              size={22}
            />
            <Text variant="caption" tone="muted">
              14 friends are out exploring today
            </Text>
          </View>
        </Section>
      </ScrollView>

      <RandomQuestSheet
        open={randomOpen}
        onOpenChange={setRandomOpen}
        onView={open}
      />
    </SafeAreaView>
  );
}
