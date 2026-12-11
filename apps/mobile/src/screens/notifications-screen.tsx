import * as React from 'react';
import { Linking, View } from 'react-native';
import { router } from 'expo-router';
import { Alert02Icon, Notification03Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { EmptyState } from '@/components/shared/section';
import { Page } from '@/components/shared/page';
import { useMarkNotificationsRead, useNotifications } from '@/hooks/use-safety';
import { useAuthToken } from '@/hooks/use-server-profile';
import { cn } from '@/lib/utils';

/** LIVE: the player's notifications from the API (SOS from friends, orders, friend requests). */
export function NotificationsScreen() {
  const token = useAuthToken();
  const list = useNotifications();
  const read = useMarkNotificationsRead();
  const unread = list.data?.filter((n) => !n.readAt).length ?? 0;

  if (!token) {
    return (
      <Page title="Notifications">
        <EmptyState icon={Notification03Icon} title="Sign in for notifications" body="Friend requests, SOS alerts and order updates show up here." action={<Button label="Sign in" onPress={() => router.push('/onboarding')} />} />
      </Page>
    );
  }

  return (
    <Page title="Notifications" right={unread ? <Button label="Mark read" size="sm" variant="soft" loading={read.isPending} onPress={() => read.mutate()} /> : undefined}>
      {list.isLoading ? <Text tone="muted">Loading…</Text> : null}
      {list.data && !list.data.length ? <EmptyState icon={Notification03Icon} title="All quiet" body="Nothing new yet." /> : null}
      {list.data?.map((n) => {
        const sos = n.kind === 'sos';
        const lat = typeof n.data.lat === 'number' ? n.data.lat : null;
        const lng = typeof n.data.lng === 'number' ? n.data.lng : null;
        return (
          <Card key={n.id} className={cn('gap-2 p-4', sos && 'border-2 border-destructive', !n.readAt && !sos && 'border-l-4 border-primary')}>
            <View className="flex-row items-center gap-2">
              <Icon icon={sos ? Alert02Icon : Notification03Icon} color={sos ? 'destructive' : 'foreground'} />
              <Text variant="bodyStrong" className="flex-1">
                {n.title}
              </Text>
              <Text variant="meta" tone="muted">
                {new Date(n.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
              </Text>
            </View>
            {n.body ? <Text tone="muted">{n.body}</Text> : null}
            {sos && lat != null && lng != null ? (
              <Button label="Open their location" variant="destructive" className="rounded-full" onPress={() => Linking.openURL(`https://maps.google.com/?q=${lat},${lng}`)} />
            ) : null}
            {n.kind.startsWith('friend') ? <Button label="Open friends" variant="outline" className="rounded-full" onPress={() => router.push('/friends')} /> : null}
            {n.kind.startsWith('order') ? <Button label="Open orders" variant="outline" className="rounded-full" onPress={() => router.push('/orders')} /> : null}
          </Card>
        );
      })}
    </Page>
  );
}
