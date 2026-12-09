import { Location06Icon, StopCircleIcon } from '@hugeicons/core-free-icons';
import { SHARE_DURATIONS_MIN, shareTimeLeft, type ShareDuration } from '@sidequest/shared';
import * as React from 'react';
import { View } from 'react-native';
import { Button } from '@/components/ui/button';
import { Checkbox, ChipGroup } from '@/components/ui/controls';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { useLocationAccess } from '@/hooks/use-location';
import { useMyLocationShares, useStartLocationShare, useStopLocationShare } from '@/hooks/use-live-location';
import { apiErrorMessage } from '@/hooks/use-social';

const DURATION_LABEL: Record<ShareDuration, string> = { 15: '15 min', 60: '1 hour', 240: '4 hours', 480: '8 hours' };

type Friend = { id: string; username: string; displayName?: string | null };

/**
 * LIVE: share your location with friends. Off until you start it; every share ends on its own and can
 * be stopped at any time. Positions are sent only while SideQuest is open.
 */
export function LiveLocationCard({ friends }: { friends: Friend[] }) {
  const shares = useMyLocationShares();
  const stop = useStopLocationShare();
  const [open, setOpen] = React.useState(false);
  const [now, setNow] = React.useState(() => new Date());
  React.useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  const list = shares.data ?? [];
  const latestEnd = list.reduce<Date | null>((m, s) => (!m || new Date(s.endsAt) > m ? new Date(s.endsAt) : m), null);

  return (
    <View className="rounded-card border border-border bg-card p-4">
      <View className="flex-row items-center gap-3">
        <View className={list.length ? 'h-10 w-10 items-center justify-center rounded-full bg-primary' : 'h-10 w-10 items-center justify-center rounded-full bg-muted'}>
          <Icon icon={Location06Icon} size="standard" color={list.length ? 'primaryForeground' : 'mutedForeground'} />
        </View>
        <View className="flex-1">
          <Text variant="bodyStrong">Live location</Text>
          <Text variant="caption" tone="muted" numberOfLines={2}>
            {list.length
              ? `Sharing with ${list.length === 1 ? `@${list[0].viewer.username}` : `${list.length} friends`} · ${latestEnd ? shareTimeLeft(latestEnd, now) : ''}`
              : 'Off. Friends you pick see where you are until the time runs out.'}
          </Text>
        </View>
      </View>
      <View className="mt-3 flex-row gap-2">
        {list.length ? (
          <Button
            className="flex-1"
            variant="outline"
            leftIcon={StopCircleIcon}
            label="Stop sharing"
            loading={stop.isPending}
            onPress={() => stop.mutate(undefined)}
          />
        ) : null}
        <Button className="flex-1" label={list.length ? 'Change' : 'Share live location'} disabled={!friends.length} onPress={() => setOpen(true)} />
      </View>
      {!friends.length ? (
        <Text variant="caption" tone="muted" className="mt-2">
          Add a friend first.
        </Text>
      ) : null}
      {open ? <ShareSheet friends={friends} current={list.map((s) => s.viewer.id)} onClose={() => setOpen(false)} /> : null}
    </View>
  );
}

function ShareSheet({ friends, current, onClose }: { friends: Friend[]; current: string[]; onClose: () => void }) {
  const start = useStartLocationShare();
  const location = useLocationAccess();
  const [minutes, setMinutes] = React.useState<ShareDuration>(60);
  const [all, setAll] = React.useState(current.length === 0 || current.length === friends.length);
  const [picked, setPicked] = React.useState<Set<string>>(() => new Set(current));
  const [error, setError] = React.useState<string>();

  const submit = async () => {
    setError(undefined);
    if (location.access !== 'granted' && !(await location.request())) return setError('Allow location so friends can see you.');
    try {
      await start.mutateAsync(all ? { allFriends: true, minutes } : { friendIds: [...picked], minutes });
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err));
    }
  };

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title="Share live location" snapPoints={[0.75]} scrollable>
      <View className="gap-4 px-5 pb-6">
        <Text variant="caption" tone="muted">
          Friends see your position on their map while SideQuest is open on your phone. It stops on its own; you can stop it any time.
        </Text>
        <View>
          <Text variant="label" className="mb-2">
            For how long
          </Text>
          <ChipGroup
            value={String(minutes)}
            onChange={(v) => setMinutes(Number(v) as ShareDuration)}
            options={SHARE_DURATIONS_MIN.map((m) => ({ value: String(m), label: DURATION_LABEL[m] }))}
          />
        </View>
        <View className="gap-1">
          <Text variant="label" className="mb-1">
            With
          </Text>
          <Checkbox label="All my friends" description={`${friends.length} friend${friends.length === 1 ? '' : 's'}`} checked={all} onCheckedChange={setAll} />
          {!all
            ? friends.map((f) => (
                <Checkbox
                  key={f.id}
                  label={`@${f.username}`}
                  description={f.displayName ?? undefined}
                  checked={picked.has(f.id)}
                  onCheckedChange={(v) =>
                    setPicked((s) => {
                      const n = new Set(s);
                      if (v) n.add(f.id);
                      else n.delete(f.id);
                      return n;
                    })
                  }
                />
              ))
            : null}
        </View>
        {error ? (
          <Text variant="caption" tone="destructive">
            {error}
          </Text>
        ) : null}
        <Button size="lg" label="Start sharing" loading={start.isPending} disabled={!all && picked.size === 0} onPress={submit} />
      </View>
    </Sheet>
  );
}
