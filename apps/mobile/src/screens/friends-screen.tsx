import { ArrowLeft01Icon, ScanIcon, Search01Icon, UserGroupIcon } from '@hugeicons/core-free-icons';
import { friendLink, parseFriendLink } from '@sidequest/shared';
import { router } from 'expo-router';
import * as React from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EmptyState, Section, SectionHeader } from '@/components/shared/section';
import { LiveLocationCard } from '@/components/social/live-location';
import { PlayerRow, RelationshipAction } from '@/components/social/player';
import { Button, IconButton } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { useServerProfile } from '@/hooks/use-server-profile';
import { apiErrorMessage, useFriendActions, useFriends, useUserSearch } from '@/hooks/use-social';
import { requestScan } from '@/services/scan';
import { colors } from '@/theme/tokens';

/**
 * LIVE friends: your friend QR, add by username or by scanning a friend's QR, answer requests.
 * Everything here comes from the SideQuest API; nothing is simulated.
 */
export function FriendsScreen() {
  const me = useServerProfile();
  const friends = useFriends();
  const actions = useFriendActions();
  const [q, setQ] = React.useState('');
  const search = useUserSearch(q);
  const [scanError, setScanError] = React.useState<string>();
  const [actionError, setActionError] = React.useState<string>();

  const scan = async () => {
    setScanError(undefined);
    const raw = await requestScan();
    if (!raw) return;
    const username = parseFriendLink(raw);
    if (!username) return setScanError("That QR code isn't a SideQuest friend code.");
    router.push({ pathname: '/u/[username]', params: { username } });
  };
  const run = (p: Promise<unknown>) => {
    setActionError(undefined);
    p.catch((err) => setActionError(apiErrorMessage(err)));
  };

  const header = (
    <View className="flex-row items-center justify-between px-5" style={{ paddingTop: 8 }}>
      <IconButton icon={ArrowLeft01Icon} label="Back" onPress={() => router.back()} />
      <Text variant="h2" accessibilityRole="header">
        Friends
      </Text>
      <IconButton icon={ScanIcon} label="Scan a friend's QR code" onPress={scan} disabled={!me.data?.username} />
    </View>
  );

  if (me.status === 'signed-out' || (me.status === 'synced' && !me.data?.username)) {
    const signedOut = me.status === 'signed-out';
    return (
      <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-background">
        {header}
        <View className="flex-1 justify-center px-5">
          <EmptyState
            icon={UserGroupIcon}
            title={signedOut ? 'Sign in to add friends' : 'Claim your username first'}
            body={signedOut ? 'Friends need a SideQuest account. Demo mode has no friends list.' : 'Friends find and add you by your username.'}
            action={<Button label={signedOut ? 'Sign in' : 'Claim a username'} onPress={() => router.push('/onboarding')} />}
          />
        </View>
      </SafeAreaView>
    );
  }

  const data = friends.data;
  const username = me.data?.username;
  const searching = q.trim().replace(/^@/, '').length >= 2;

  return (
    <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-background">
      {header}
      <ScrollView
        contentContainerStyle={{ paddingBottom: 32 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={friends.isRefetching} onRefresh={() => void friends.refetch()} tintColor={colors.primary} />}
      >
        {/* My friend code */}
        {username ? (
          <Section className="mt-4 px-5">
            <View className="flex-row items-center gap-4 rounded-promo bg-secondary p-4">
              <View className="rounded-card bg-white p-2" accessibilityRole="image" accessibilityLabel={`Friend QR code for @${username}`}>
                <QRCode value={friendLink(username)} size={104} color={colors.secondary} backgroundColor="#FFFFFF" ecl="M" />
              </View>
              <View className="flex-1">
                <Text variant="meta" className="uppercase tracking-widest text-primary">
                  Your friend code
                </Text>
                <Text variant="h3" tone="inverse" className="mt-1" numberOfLines={1}>
                  @{username}
                </Text>
                <Text variant="caption" className="mt-1 text-slate-foreground">
                  Friends scan this to find you. They still need you to accept.
                </Text>
              </View>
            </View>
          </Section>
        ) : null}

        {/* Add by username */}
        <Section className="mt-6 px-5">
          <Input
            leftIcon={Search01Icon}
            placeholder="Add by username"
            value={q}
            onChangeText={setQ}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Search players by username"
            right={search.isFetching ? <ActivityIndicator color={colors.mutedForeground} /> : undefined}
          />
          {scanError ? (
            <Text variant="caption" tone="destructive" className="mt-2">
              {scanError}
            </Text>
          ) : null}
          {searching ? (
            <View className="mt-2">
              {search.data?.length === 0 ? (
                <Text variant="caption" tone="muted" className="py-3">
                  No players match “{q.trim()}”.
                </Text>
              ) : null}
              {search.data?.map((u) => <PlayerRow key={u.id} user={u} right={<RelationshipAction user={u} />} />)}
              {search.isError ? (
                <Text variant="caption" tone="destructive" className="py-3">
                  {apiErrorMessage(search.error)}
                </Text>
              ) : null}
            </View>
          ) : null}
        </Section>

        {actionError ? (
          <Text variant="caption" tone="destructive" className="mx-5 mt-3">
            {actionError}
          </Text>
        ) : null}

        {friends.isPending ? (
          <View className="mt-10 items-center">
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : friends.isError ? (
          <Section className="mt-6 px-5">
            <EmptyState
              icon={UserGroupIcon}
              title="Couldn't load your friends"
              body={apiErrorMessage(friends.error)}
              action={<Button variant="outline" label="Try again" onPress={() => friends.refetch()} />}
            />
          </Section>
        ) : data ? (
          <>
            {data.incoming.length ? (
              <Section className="mt-6 px-5">
                <SectionHeader className="px-0" title="Requests" subtitle={`${data.incoming.length} waiting for you`} />
                {data.incoming.map((r) => (
                  <PlayerRow
                    key={r.id}
                    user={r.user}
                    right={
                      <View className="flex-row gap-2">
                        <Button size="sm" variant="soft" label="Decline" onPress={() => run(actions.decline.mutateAsync(r.id))} />
                        <Button size="sm" label="Accept" onPress={() => run(actions.accept.mutateAsync(r.id))} />
                      </View>
                    }
                  />
                ))}
              </Section>
            ) : null}

            <Section className="mt-6 px-5">
              <LiveLocationCard friends={data.friends} />
            </Section>

            <Section className="mt-6 px-5">
              <SectionHeader className="px-0" title="Your friends" subtitle={data.friends.length ? `${data.friends.length} on SideQuest` : undefined} />
              {data.friends.length ? (
                data.friends.map((u) => <PlayerRow key={u.id} user={u} />)
              ) : (
                <EmptyState icon={UserGroupIcon} title="No friends yet" body="Search for a username above, or scan a friend's QR code." />
              )}
            </Section>

            {data.outgoing.length ? (
              <Section className="mt-6 px-5">
                <SectionHeader className="px-0" title="Sent" subtitle="Waiting for an answer" />
                {data.outgoing.map((r) => (
                  <PlayerRow
                    key={r.id}
                    user={r.user}
                    right={<Button size="sm" variant="outline" label="Cancel" onPress={() => run(actions.remove.mutateAsync(r.user.id))} />}
                  />
                ))}
              </Section>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
