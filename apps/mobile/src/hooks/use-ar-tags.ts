import * as React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { LatLng } from '@/services/types';

/**
 * SIMULATED: spots a player tags in the AR lens. Saved on this phone only until the tags API exists,
 * so nobody else sees them yet.
 */
export const AR_TAG_KINDS = {
  merchant: { label: 'Suggest a business', hint: 'A shop, stall or stay that should be on SideQuest' },
  quest: { label: 'Quest idea', hint: 'A checkpoint or a view worth walking to' },
  meetup: { label: 'Meet-up point', hint: 'Where to meet friends before a quest' },
} as const;
export type ArTagKind = keyof typeof AR_TAG_KINDS;

export interface ArTag extends LatLng {
  id: string;
  kind: ArTagKind;
  note: string;
  createdAt: string;
}

const KEY = 'sq.ar-tags.v1';
const MAX_TAGS = 200;

export function useArTags() {
  const [tags, setTags] = React.useState<ArTag[]>([]);

  React.useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => setTags(raw ? (JSON.parse(raw) as ArTag[]) : []))
      .catch(() => setTags([]));
  }, []);

  const save = React.useCallback((next: ArTag[]) => {
    setTags(next);
    AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  const add = React.useCallback(
    (tag: Omit<ArTag, 'id' | 'createdAt'>) => {
      const full: ArTag = { ...tag, id: `tag-${Date.now().toString(36)}`, createdAt: new Date().toISOString() };
      save([full, ...tags].slice(0, MAX_TAGS));
      return full;
    },
    [save, tags],
  );

  const remove = React.useCallback((id: string) => save(tags.filter((t) => t.id !== id)), [save, tags]);

  return { tags, add, remove };
}
