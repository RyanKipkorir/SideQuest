import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { completionAttestorAbi, questModerationAbi, questRegistryAbi, questVaultAbi, type SideQuestContract } from '@sidequest/shared';
import type { Abi, Log } from 'viem';
import { arcClient } from '../chain/arc';
import { DbService } from '../db/db.service';
import { paymentsConfig } from '../payments/payments.config';
import { questsConfig } from './quests.config';
import { QuestsService } from './quests.service';

const CHUNK = 2_000n;
const TICK_MS = 6_000;

const EVENTS: Record<string, { contract: SideQuestContract; abi: Abi; names: string[]; address: () => `0x${string}` | null }> = {
  registry: { contract: 'QuestRegistry', abi: questRegistryAbi as Abi, names: ['QuestCreated', 'QuestApproved', 'QuestCancelled'], address: questsConfig.registry },
  vault: {
    contract: 'QuestVault',
    abi: questVaultAbi as Abi,
    names: ['PlayerJoined', 'WinnerEntitled', 'WinningsCredited', 'QuestFinalized'],
    address: questsConfig.vault,
  },
  attestor: { contract: 'CompletionAttestor', abi: completionAttestorAbi as Abi, names: ['CompletionAttested', 'CompletionPrizeSlot'], address: questsConfig.attestor },
  moderation: { contract: 'QuestModeration', abi: questModerationAbi as Abi, names: ['QuestFrozen'], address: questsConfig.moderation },
};

type DecodedLog = Log & { eventName: string; args: Record<string, unknown> };

/**
 * Reads the quest contracts' logs from their deploy blocks with a cursor per contract and applies each
 * log once ((txHash, logIndex) is unique). Registry logs are read before vault and attestor logs in each
 * tick so a quest exists before its joins. Idle until the quest contracts are configured.
 */
@Injectable()
export class QuestsIndexer implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('QuestsIndexer');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly db: DbService,
    private readonly quests: QuestsService,
  ) {}

  onApplicationBootstrap() {
    if (process.argv.includes('--emit-openapi') || !paymentsConfig.indexerEnabled()) return;
    if (!questsConfig.enabled()) {
      this.log.log('Quest contracts not configured: on-chain quests are off (app quests stay SIMULATED).');
      return;
    }
    this.log.log('Indexing QuestRegistry, QuestVault, CompletionAttestor and QuestModeration on Arc Testnet.');
    this.timer = setInterval(() => void this.tick(), TICK_MS);
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const head = await arcClient.getBlockNumber();
      const safe = head - BigInt(Math.max(0, paymentsConfig.confirmations() - 1));
      for (const [key, src] of Object.entries(EVENTS)) {
        const address = src.address();
        if (address) await this.catchUp(key, src, address, safe, head);
      }
    } catch (err) {
      this.log.warn(`Tick failed, will retry: ${(err as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  private async catchUp(key: string, src: (typeof EVENTS)[string], address: `0x${string}`, safe: bigint, head: bigint) {
    const cursorName = `quest-${key}:${address.toLowerCase()}`;
    const { rows } = await this.db.query<{ block_number: string }>(`SELECT block_number FROM chain_cursors WHERE name = $1`, [cursorName]);
    let from = rows[0] ? BigInt(rows[0].block_number) + 1n : (paymentsConfig.startBlock(address, src.contract) ?? head);
    const names = new Set(src.names);
    const events = src.abi.filter((x) => x.type === 'event' && names.has(x.name));
    while (from <= safe) {
      const to = from + CHUNK - 1n < safe ? from + CHUNK - 1n : safe;
      const logs = (await arcClient.getLogs({ address, events: events as never, fromBlock: from, toBlock: to })) as unknown as DecodedLog[];
      logs.sort((a, b) => (a.blockNumber! === b.blockNumber! ? a.logIndex! - b.logIndex! : a.blockNumber! < b.blockNumber! ? -1 : 1));
      const times = new Map<bigint, Date>();
      for (const l of logs) {
        if (!times.has(l.blockNumber!)) times.set(l.blockNumber!, new Date(Number((await arcClient.getBlock({ blockNumber: l.blockNumber! })).timestamp) * 1000));
        const result = await this.db.tx((c) =>
          this.quests.applyEvent(c, {
            name: l.eventName,
            contract: address,
            args: l.args,
            txHash: l.transactionHash!,
            logIndex: l.logIndex!,
            blockNumber: l.blockNumber!,
            blockTime: times.get(l.blockNumber!)!,
          }),
        );
        if (result === 'unknown_quest') this.log.debug(`${l.eventName} ${l.transactionHash}#${l.logIndex}: quest not created through this API`);
      }
      await this.db.query(
        `INSERT INTO chain_cursors (name, block_number) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET block_number = EXCLUDED.block_number`,
        [cursorName, to.toString()],
      );
      from = to + 1n;
    }
    void head;
  }
}
