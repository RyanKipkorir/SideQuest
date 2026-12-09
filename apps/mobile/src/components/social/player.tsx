import { Tick02Icon, UserAdd01Icon } from '@hugeicons/core-free-icons';
import { router } from 'expo-router';
import * as React from 'react';
import { Pressable, View } from 'react-native';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Flag } from '@/components/ui/flag';
import { Text } from '@/components/ui/text';
import { apiErrorMessage, useFriendActions, type PublicUser } from '@/hooks/use-social';

export const displayName = (u: Pick<PublicUser, 'displayName' | 'username'>) => u.displayName ?? u.username;

/** One player in a list: tap opens their profile, `right` holds the action. */
export function PlayerRow({ user, right }: { user: PublicUser; right?: React.ReactNode }) {
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/u/[username]', params: { username: user.username } })}
      accessibilityRole="button"
      accessibilityLabel={`${displayName(user)}, @${user.username}, level ${user.level}`}
      className="flex-row items-center gap-3 py-2.5 active:opacity-70"
    >
      <Avatar name={displayName(user)} size={44} />
      <View className="flex-1">
        <View className="flex-row items-center gap-1.5">
          <Text variant="bodyStrong" numberOfLines={1} className="shrink">
            {displayName(user)}
          </Text>
          {user.country ? <Flag code={user.country} size={14} /> : null}
        </View>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          @{user.username} · Level {user.level}
        </Text>
      </View>
      {right}
    </Pressable>
  );
}

/** The one action that fits how you relate to this player. Errors show inline. */
export function RelationshipAction({ user }: { user: PublicUser }) {
  const actions = useFriendActions();
  const [error, setError] = React.useState<string>();
  const run = (p: Promise<unknown>) => p.catch((err) => setError(apiErrorMessage(err)));
  let node: React.ReactNode = null;
  switch (user.relationship) {
    case 'none':
      node = (
        <Button size="sm" label="Add" leftIcon={UserAdd01Icon} loading={actions.request.isPending} onPress={() => run(actions.request.mutateAsync(user.username))} />
      );
      break;
    case 'outgoing':
      node = <Badge label="Requested" variant="outline" />;
      break;
    case 'incoming':
      node = (
        <Button size="sm" label="Accept" loading={actions.accept.isPending} onPress={() => run(actions.accept.mutateAsync(user.friendshipId!))} />
      );
      break;
    case 'friends':
      node = <Badge label="Friends" icon={Tick02Icon} variant="primary" />;
      break;
  }
  return (
    <View className="items-end">
      {node}
      {error ? (
        <Text variant="meta" tone="destructive" className="mt-1 max-w-40 text-right">
          {error}
        </Text>
      ) : null}
    </View>
  );
}
