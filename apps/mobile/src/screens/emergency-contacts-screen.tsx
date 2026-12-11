import * as React from 'react';
import { Alert, Linking, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Call02Icon, CheckmarkCircle02Icon, Shield01Icon, UserGroupIcon, UserIcon } from '@hugeicons/core-free-icons';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { EmptyState } from '@/components/shared/section';
import { Page } from '@/components/shared/page';
import { useEmergencyContacts, useSaveEmergencyContacts, type EmergencyContacts } from '@/hooks/use-safety';
import { useAuthToken } from '@/hooks/use-server-profile';
import { apiErrorMessage, useFriends } from '@/hooks/use-social';
import { cn } from '@/lib/utils';

/**
 * LIVE: one emergency contact reached by phone and one SideQuest friend reached by push.
 * Pressing SOS notifies the friend and offers to call or text the contact.
 */
export function EmergencyContactsScreen() {
  const token = useAuthToken();
  const saved = useEmergencyContacts();
  const friends = useFriends();
  const save = useSaveEmergencyContacts();
  if (!token) {
    return (
      <Page title="Emergency contacts">
        <EmptyState
          icon={Shield01Icon}
          title="Sign in to save contacts"
          body="Emergency contacts are stored on your SideQuest account so SOS can reach them from any phone."
          action={<Button label="Sign in" onPress={() => router.push('/onboarding')} />}
        />
      </Page>
    );
  }

  if (!saved.data) {
    return (
      <Page title="Emergency contacts">
        <Text tone="muted">{saved.isError ? 'Could not load your contacts. Pull back and try again.' : 'Loading…'}</Text>
      </Page>
    );
  }
  return <ContactsForm initial={saved.data} friends={friends} save={save} />;
}

function ContactsForm({
  initial,
  friends,
  save,
}: {
  initial: EmergencyContacts;
  friends: ReturnType<typeof useFriends>;
  save: ReturnType<typeof useSaveEmergencyContacts>;
}) {
  const [name, setName] = React.useState(initial.contact?.name ?? '');
  const [phone, setPhone] = React.useState(initial.contact?.phone ?? '');
  const [relation, setRelation] = React.useState(initial.contact?.relation ?? '');
  const [friendId, setFriendId] = React.useState<string | null>(initial.friend?.id ?? null);
  const hasContact = name.trim() || phone.trim();
  const submit = () => {
    if (hasContact && (!name.trim() || !phone.trim())) {
      Alert.alert('Finish the contact', 'Add both a name and a phone number, or clear both.');
      return;
    }
    save.mutate(
      { contact: hasContact ? { name: name.trim(), phone: phone.trim(), relation: relation.trim() || undefined } : null, friendUserId: friendId },
      {
        onSuccess: () => Alert.alert('Saved', 'Your emergency contacts are up to date.'),
        onError: (e) => Alert.alert('Could not save', apiErrorMessage(e)),
      },
    );
  };

  const list = friends.data?.friends ?? [];
  return (
    <Page title="Emergency contacts">
      <Text variant="body" tone="muted">
        When you press SOS, your trusted friend gets a push alert with your location, and you can call or text your contact in one tap.
      </Text>

      <Text variant="label" tone="muted" className="mt-4">
        1 · CONTACT
      </Text>
      <Card className="gap-3 p-4">
        <Input label="Name" value={name} onChangeText={setName} placeholder="e.g. Mum" leftIcon={UserIcon} maxLength={80} autoComplete="name" />
        <Input label="Phone" value={phone} onChangeText={setPhone} placeholder="+254 712 345 678" leftIcon={Call02Icon} keyboardType="phone-pad" maxLength={20} autoComplete="tel" />
        <Input label="Relation (optional)" value={relation} onChangeText={setRelation} placeholder="Parent, partner, roommate…" maxLength={40} />
        {initial.contact ? (
          <Button label={`Call ${initial.contact.name}`} variant="outline" leftIcon={Call02Icon} onPress={() => Linking.openURL(`tel:${initial.contact!.phone}`)} />
        ) : null}
      </Card>

      <Text variant="label" tone="muted" className="mt-4">
        2 · TRUSTED FRIEND
      </Text>
      {friends.isLoading ? (
        <Text tone="muted">Loading friends…</Text>
      ) : list.length === 0 ? (
        <Card className="p-4">
          <EmptyState
            icon={UserGroupIcon}
            title="No friends yet"
            body="Add a friend on SideQuest first. They get your SOS as a push notification."
            action={<Button label="Find friends" onPress={() => router.push('/friends')} />}
          />
        </Card>
      ) : (
        <View className="gap-2">
          {list.map((f) => {
            const on = friendId === f.id;
            return (
              <Pressable
                key={f.id}
                onPress={() => setFriendId(on ? null : f.id)}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${f.displayName ?? f.username}${on ? ', trusted friend' : ''}`}
                className={cn('flex-row items-center gap-3 rounded-card border-2 bg-card p-3', on ? 'border-primary' : 'border-transparent')}
              >
                <Avatar name={f.displayName ?? f.username} size={40} />
                <View className="flex-1">
                  <Text variant="bodyStrong">{f.displayName ?? f.username}</Text>
                  <Text variant="caption" tone="muted">
                    @{f.username}
                  </Text>
                </View>
                {on ? <Icon icon={CheckmarkCircle02Icon} color="primary" /> : null}
              </Pressable>
            );
          })}
        </View>
      )}

      <Button label="Save contacts" size="lg" fullWidth className="mt-6 rounded-full" loading={save.isPending} onPress={submit} />
    </Page>
  );
}
