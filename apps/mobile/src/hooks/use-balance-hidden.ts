/** Hide-balance toggle (the eye on Me), remembered on this phone and shared by every balance on screen. */
import * as React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'sidequest.balanceHidden';
let hidden = false;
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(l: () => void) {
  listeners.add(l);
  if (!loaded) {
    loaded = true;
    AsyncStorage.getItem(KEY)
      .then((v) => {
        hidden = v === '1';
        emit();
      })
      .catch(() => {});
  }
  return () => listeners.delete(l);
}

export function useBalanceHidden(): [boolean, () => void] {
  const value = React.useSyncExternalStore(subscribe, () => hidden);
  const toggle = React.useCallback(() => {
    hidden = !hidden;
    AsyncStorage.setItem(KEY, hidden ? '1' : '0').catch(() => {});
    emit();
  }, []);
  return [value, toggle];
}
