import * as React from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Activity01Icon,
  Ticket01Icon,
  Alert02Icon,
  ArrowRight01Icon,
  CrownIcon,
  Globe02Icon,
  Location01Icon,
  LockIcon,
  Passport01Icon,
  Settings02Icon,
  Shield01Icon,
  UserGroupIcon,
} from "@hugeicons/core-free-icons";
import { Avatar } from "@/components/ui/avatar";
import { IconButton } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Flag } from "@/components/ui/flag";
import { Icon } from "@/components/ui/icon";
import { Separator } from "@/components/ui/misc";
import { Progress } from "@/components/ui/progress";
import { Text } from "@/components/ui/text";
import { AddressQrPopover, WalletSection } from "@/components/wallet/wallet";
import { PressableScale } from "@/components/ui/pressable-scale";
import { useEmergencyContacts } from "@/hooks/use-safety";
import { Section, SectionHeader } from "@/components/shared/section";
import { useTabBarSpace } from "@/components/navigation/tab-bar";
import { useAppStore } from "@/hooks/use-app-store";
import { cn, formatNumber } from "@/lib/utils";
import { collectibles, memoryPlaces } from "@/services/mock-data";
import { useServerProfile } from "@/hooks/use-server-profile";
import { useExperience } from "@/hooks/use-experience";
import { useFriends } from "@/hooks/use-social";
import { shadow } from "@/theme/tokens";


/** Opens Friends; the dot counts requests waiting for an answer (LIVE). */
function FriendsButton() {
  const friends = useFriends();
  const waiting = friends.data?.incoming.length ?? 0;
  return (
    <View>
      <IconButton icon={UserGroupIcon} label={waiting ? `Friends, ${waiting} requests` : "Friends"} onPress={() => router.push("/friends")} />
      {waiting ? (
        <View pointerEvents="none" className="absolute -right-0.5 -top-0.5 h-5 min-w-5 items-center justify-center rounded-full border-2 border-primary bg-destructive px-1">
          <Text variant="meta" className="font-sans-bold text-white">
            {waiting}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** Shows whether the profile is backed by the SideQuest API or still local demo data. */
function ServerSyncChip() {
  const server = useServerProfile();
  const view = {
    'signed-out': { dot: 'bg-warning', label: 'Demo data · SIMULATED' },
    loading: { dot: 'bg-muted-foreground', label: 'Connecting to SideQuest…' },
    synced: { dot: 'bg-success', label: 'Synced with SideQuest' },
    error: { dot: 'bg-destructive', label: 'SideQuest server unreachable' },
  }[server.status];
  return (
    <View className="mt-1 flex-row items-center gap-1.5" accessibilityLabel={view.label}>
      <View className={cn("h-1.5 w-1.5 rounded-full", view.dot)} />
      <Text variant="meta" tone="muted">
        {view.label}
      </Text>
    </View>
  );
}

export function MeScreen() {
  const tabSpace = useTabBarSpace();
  const { width } = useWindowDimensions();
  const { state } = useAppStore();
  const { me } = state;
  // Level and title come from the experience judge (walking LIVE, quests SIMULATED).
  const { verdict } = useExperience();
  const completed = state.quests.filter((q) => q.status === "completed");
  const half = (Math.min(width, 520) - 40 - 12) / 2;
  const contacts = useEmergencyContacts();
  const saved = contacts.data;
  const contactsValue = saved ? [saved.contact ? 1 : 0, saved.friend ? 1 : 0].reduce((a, b) => a + b, 0) + " of 2 set" : "Add 2";

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-primary">
      <ScrollView
        contentContainerStyle={{
          paddingTop: 8,
          paddingBottom: tabSpace,
        }}
        showsVerticalScrollIndicator={false}
      >
        {/* Identity */}
        <View className="flex-row items-center justify-between px-5">
          <Text variant="h1" accessibilityRole="header">
            Me
          </Text>
          <View className="flex-row gap-2">
            <FriendsButton />
            <AddressQrPopover />
            <IconButton icon={Settings02Icon} label="Settings" onPress={() => router.push("/settings")} />
          </View>
        </View>
        <PressableScale
          onPress={() => router.push("/profile/experience")}
          accessibilityRole="button"
          accessibilityLabel={`Level ${verdict.level} ${verdict.title}. Open your experience level`}
          className="mx-5 mt-4 flex-row items-center gap-4 rounded-card bg-card p-4"
          style={shadow.sm}
        >
          <View>
            <Avatar uri={me.avatar} name={me.name} size={76} />
            <View className="absolute -bottom-1 -right-1 h-8 min-w-8 items-center justify-center rounded-full border-[3px] border-card bg-primary px-1">
              <Text
                variant="label"
                className="font-lato-black text-primary-foreground"
              >
                {verdict.level}
              </Text>
            </View>
          </View>
          <View className="flex-1">
            <View className="flex-row items-center gap-2">
              <Text variant="h2" numberOfLines={1} className="shrink">
                {me.name}
              </Text>
              {me.country ? <Flag code={me.country} size={20} /> : null}
            </View>
            <Text variant="caption" tone="muted">
              @{me.username} · Level {verdict.level} {verdict.title}
            </Text>
            <ServerSyncChip />
            <View className="mt-2.5">
              <Progress value={(verdict.xpIntoLevel / verdict.xpForNext) * 100} />
              <Text variant="meta" tone="muted" className="mt-1">
                {formatNumber(verdict.xpIntoLevel)} / {formatNumber(verdict.xpForNext)} XP to level{" "}
                {verdict.level + 1}
              </Text>
            </View>
          </View>
          <Icon icon={ArrowRight01Icon} size="small" color="mutedForeground" />
        </PressableScale>

        {/* Wallet */}
        <Section className="mt-6">
          <WalletSection />
        </Section>

        {/* Pages: each opens its own screen */}
        <View className="mt-6 flex-row flex-wrap gap-3 px-5">
          {[
            { icon: CrownIcon, label: "Collection", sub: `${collectibles.length} collectibles`, href: "/profile/collection" as const },
            { icon: Passport01Icon, label: "Passport", sub: `${me.passportStamps} of 47 counties`, href: "/profile/passport" as const },
            { icon: Location01Icon, label: "Memories", sub: `${memoryPlaces.length} places`, href: "/profile/memories" as const },
            { icon: Activity01Icon, label: "Activity", sub: `${completed.length} rewards`, href: "/profile/activity" as const },
            { icon: Ticket01Icon, label: "Vouchers", sub: "From sponsored quests", href: "/vouchers" as const },
          ].map((b) => (
            <PressableScale
              key={b.label}
              onPress={() => router.push(b.href)}
              accessibilityRole="button"
              accessibilityLabel={`${b.label}, ${b.sub}`}
              className="flex-row items-center gap-3 rounded-card bg-card p-4"
              style={[{ width: half }, shadow.sm]}
            >
              <View className="h-10 w-10 items-center justify-center rounded-full bg-primary/15">
                <Icon icon={b.icon} color="foreground" />
              </View>
              <View className="flex-1">
                <Text variant="bodyStrong" numberOfLines={1}>{b.label}</Text>
                <Text variant="meta" tone="muted" numberOfLines={1}>{b.sub}</Text>
              </View>
            </PressableScale>
          ))}
        </View>

        <Section>
          <SectionHeader title="Safety & privacy" />
          <Card className="mx-5 px-4 py-1">
            {[
              {
                icon: Shield01Icon,
                label: "Emergency contacts",
                value: contactsValue,
                href: "/settings/emergency-contacts" as const,
              },
              {
                icon: Globe02Icon,
                label: "Location sharing",
                value: "Friends only",
                href: "/friends" as const,
              },
              { icon: LockIcon, label: "Health data", value: "Steps only", href: "/settings/steps" as const },
            ].map((r, i) => (
              <React.Fragment key={r.label}>
                {i ? <Separator /> : null}
                <Pressable
                  className="min-h-14 flex-row items-center gap-3 active:opacity-70"
                  accessibilityRole="button"
                  onPress={() => router.push(r.href)}
                >
                  <Icon icon={r.icon} />
                  <Text variant="bodyStrong" className="flex-1">
                    {r.label}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {r.value}
                  </Text>
                  <Icon
                    icon={ArrowRight01Icon}
                    size="small"
                    color="mutedForeground"
                  />
                </Pressable>
              </React.Fragment>
            ))}
          </Card>
        </Section>

        {/* SOS — always the last thing on the profile, never buried in a menu */}
        <Section>
          <Pressable
            onPress={() => router.push("/sos")}
            accessibilityRole="button"
            accessibilityLabel="Emergency SOS"
            accessibilityHint="Opens the SOS screen to alert your trusted contacts"
            className="mx-5 min-h-16 flex-row items-center gap-3 rounded-card bg-destructive px-4 py-3 active:opacity-90"
            style={shadow.md}
          >
            <View className="h-11 w-11 items-center justify-center rounded-full bg-white/20">
              <Icon
                icon={Alert02Icon}
                size="standard"
                color="white"
                strokeWidth={2}
              />
            </View>
            <View className="flex-1">
              <Text variant="h3" className="text-white">
                Emergency SOS
              </Text>
              <Text variant="caption" className="text-white/80">
                Alert your trusted contacts with your live location
              </Text>
            </View>
            <Icon icon={ArrowRight01Icon} size="small" color="white" />
          </Pressable>
        </Section>
      </ScrollView>

    </SafeAreaView>
  );
}
