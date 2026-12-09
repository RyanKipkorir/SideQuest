import { ArrowLeft01Icon, Tick02Icon, UserAdd01Icon, UserGroupIcon, UserRemove01Icon } from '@hugeicons/core-free-icons';
import { router, useLocalSearchParams } from 'expo-router';
import * as React from 'react';
import { ActivityIndicator, Alert, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EmptyState } from '@/components/shared/section';
import { displayName } from '@/components/social/player';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Flag } from '@/components/ui/flag';
import { Text } from '@/components/ui/text';
import { countries } from '@/constants/countries';
import { useServerProfile } from '@/hooks/use-server-profile';
import { apiErrorMessage, useFriendActions, usePublicProfile, type PublicUser } from '@/hooks/use-social';
import { colors } from '@/theme/tokens';

/** LIVE: another player's public profile (opened from search, the friends list or a scanned QR code). */
export function PlayerScreen() {
  const { username: raw } = useLocalSearchParams<{ username: string }>();
  const username = typeof raw === 'string' ? raw.toLowerCase() : undefined;
  const me = useServerProfile();
  const profile = usePublicProfile(username);

  let body: React.ReactNode;
  if (me.status === 'signed-out') {
    body = (
      <EmptyState
        icon={UserGroupIcon}
        title="Sign in to see players"
        body="Profiles and friends need a SideQuest account."
        action={<Button label="Sign in" onPress={() => router.push('/onboarding')} />}
      />
    );
  } else if (profile.isPending) {
    body = <ActivityIndicator color={colors.primary} className="mt-16" />;
  } else if (profile.isError) {
    body = <EmptyState icon={UserGroupIcon} title={`No player called @${username}`} body={apiErrorMessage(profile.error)} />;
  } else {
    body = <Profile user={profile.data} />;
  }

  return (
    <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-background">
      <View className="flex-row items-center px-5" style={{ paddingTop: 8 }}>
        <IconButton icon={ArrowLeft01Icon} label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }}>{body}</ScrollView>
    </SafeAreaView>
  );
}

function Profile({ user }: { user: PublicUser }) {
  const actions = useFriendActions();
  const [error, setError] = React.useState<string>();
  const run = (p: Promise<unknown>) => {
    setError(undefined);
    p.catch((err) => setError(apiErrorMessage(err)));
  };
  const name = displayName(user);
  const countryName = countries.find((c) => c.code === user.country)?.name;

  const confirmRemove = () =>
    Alert.alert(`Remove ${name}?`, 'You can add each other again later.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => run(actions.remove.mutateAsync(user.id)) },
    ]);

  let cta: React.ReactNode = null;
  switch (user.relationship) {
    case 'none':
      cta = <Button fullWidth label="Add friend" leftIcon={UserAdd01Icon} loading={actions.request.isPending} onPress={() => run(actions.request.mutateAsync(user.username))} />;
      break;
    case 'outgoing':
      cta = (
        <>
          <Badge label="Request sent" variant="outline" className="self-center" />
          <Button fullWidth variant="outline" label="Cancel request" className="mt-3" loading={actions.remove.isPending} onPress={() => run(actions.remove.mutateAsync(user.id))} />
        </>
      );
      break;
    case 'incoming':
      cta = (
        <>
          <Text variant="caption" tone="muted" className="mb-3 text-center">
            {name} wants to be friends.
          </Text>
          <View className="flex-row gap-3">
            <Button className="flex-1" variant="soft" label="Decline" loading={actions.decline.isPending} onPress={() => run(actions.decline.mutateAsync(user.friendshipId!))} />
            <Button className="flex-1" label="Accept" loading={actions.accept.isPending} onPress={() => run(actions.accept.mutateAsync(user.friendshipId!))} />
          </View>
        </>
      );
      break;
    case 'friends':
      cta = (
        <>
          <Badge label="Friends" icon={Tick02Icon} variant="primary" className="self-center" />
          <Button fullWidth variant="ghost" label="Remove friend" leftIcon={UserRemove01Icon} className="mt-3" onPress={confirmRemove} />
        </>
      );
      break;
    case 'self':
      cta = (
        <Text variant="caption" tone="muted" className="text-center">
          This is you.
        </Text>
      );
      break;
  }

  return (
    <View className="items-center pt-4">
      <Avatar name={name} size={104} ring />
      <View className="mt-4 flex-row items-center gap-2">
        <Text variant="h1" numberOfLines={1}>
          {name}
        </Text>
        {user.country ? <Flag code={user.country} size={22} /> : null}
      </View>
      <Text variant="body" tone="muted">
        @{user.username}
        {countryName ? ` · ${countryName}` : ''}
      </Text>

      <View className="mt-6 w-full flex-row gap-3">
        <Stat label="Level" value={user.level} />
        <Stat label="Peak level" value={user.peakLevel} />
      </View>

      <View className="mt-8 w-full">{cta}</View>
      {error ? (
        <Text variant="caption" tone="destructive" className="mt-3 text-center">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <View className="flex-1 items-center rounded-card border border-border bg-card py-4">
      <Text variant="stat">{value}</Text>
      <Text variant="meta" tone="muted" className="mt-0.5 uppercase tracking-widest">
        {label}
      </Text>
    </View>
  );
}
