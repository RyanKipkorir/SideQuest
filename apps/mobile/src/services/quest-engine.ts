import type { Quest, QuestStatus } from './types';

/**
 * Client-side mirror of the quest state machine. The server is authoritative —
 * this only decides which actions the UI offers.
 */
const transitions: Record<QuestStatus, QuestStatus[]> = {
  draft: ['published', 'cancelled'],
  published: ['joined', 'cancelled'],
  joined: ['active', 'cancelled'],
  active: ['completed', 'failed', 'cancelled'],
  completed: [],
  failed: [],
  cancelled: [],
};

export function canTransition(from: QuestStatus, to: QuestStatus) {
  return transitions[from].includes(to);
}

export function transition(quest: Quest, to: QuestStatus): Quest {
  if (!canTransition(quest.status, to)) throw new Error(`Invalid quest transition ${quest.status} → ${to}`);
  return { ...quest, status: to };
}

export type QuestCta = { label: string; action: 'join' | 'continue' | 'claim' | 'none'; requiresPayment: boolean };

export function primaryAction(quest: Quest): QuestCta {
  switch (quest.status) {
    case 'published':
      return { label: quest.entryFeeUsdc > 0 ? `Join · ${quest.entryFeeUsdc} USDC` : 'Join Quest', action: 'join', requiresPayment: quest.entryFeeUsdc > 0 };
    case 'joined':
    case 'active':
      return { label: 'Continue Quest', action: 'continue', requiresPayment: false };
    case 'completed':
      return { label: 'Claim Reward', action: 'claim', requiresPayment: false };
    default:
      return { label: 'Unavailable', action: 'none', requiresPayment: false };
  }
}

export function questProgress(quest: Quest) {
  const total = quest.checkpoints.length + quest.objectives.length;
  if (!total) return 0;
  const done = quest.checkpoints.filter((c) => c.reached).length + quest.objectives.filter((o) => o.done).length;
  return Math.round((done / total) * 100);
}
