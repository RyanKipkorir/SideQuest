import { View } from 'react-native';
import { Camera01Icon, CheckmarkCircle02Icon, Location01Icon, QrCodeIcon, SparklesIcon, UserGroupIcon } from '@hugeicons/core-free-icons';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { cn } from '@/lib/utils';
import type { Checkpoint, VerificationMethod } from '@/services/types';

const verifyMeta: Record<VerificationMethod, { label: string; icon: typeof Location01Icon }> = {
  gps: { label: 'GPS check-in', icon: Location01Icon },
  qr: { label: 'Scan QR', icon: QrCodeIcon },
  photo: { label: 'Photo proof', icon: Camera01Icon },
  ar: { label: 'AR find', icon: SparklesIcon },
  organizer: { label: 'Organizer confirms', icon: UserGroupIcon },
};

export function CheckpointTimeline({ checkpoints }: { checkpoints: Checkpoint[] }) {
  const nextIndex = checkpoints.findIndex((c) => !c.reached);
  return (
    <View>
      {checkpoints.map((c, i) => {
        const isNext = i === nextIndex;
        const last = i === checkpoints.length - 1;
        const v = verifyMeta[c.verification];
        return (
          <View key={c.id} className="flex-row gap-3">
            <View className="items-center">
              <View
                className={cn(
                  'h-8 w-8 items-center justify-center rounded-full',
                  c.reached ? 'bg-secondary' : isNext ? 'border-2 border-secondary bg-primary' : 'border border-border bg-card',
                )}
              >
                {c.reached ? (
                  <Icon icon={CheckmarkCircle02Icon} size="small" color="primary" strokeWidth={2} />
                ) : (
                  <Text variant="label" className={isNext ? 'text-primary-foreground' : 'text-muted-foreground'}>
                    {i + 1}
                  </Text>
                )}
              </View>
              {!last ? <View className={cn('w-0.5 flex-1', c.reached ? 'bg-secondary' : 'bg-border')} style={{ minHeight: 28 }} /> : null}
            </View>
            <View className={cn('flex-1', !last && 'pb-5')}>
              <Text variant="bodyStrong" className={cn(!c.reached && !isNext && 'text-muted-foreground')}>
                {c.name}
              </Text>
              <View className="mt-0.5 flex-row items-center gap-1">
                <Icon icon={v.icon} size="inline" color="mutedForeground" />
                <Text variant="caption" tone="muted">
                  {c.reached ? 'Verified' : v.label}
                  {isNext ? ' · up next' : ''}
                </Text>
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}
