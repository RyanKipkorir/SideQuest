import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { depositEscrowAbi, paymentVaultAbi, type SideQuestContract } from '@sidequest/shared';
import type { Abi, Log } from 'viem';
import { arcClient } from '../chain/arc';
import { DbService } from '../db/db.service';
import { OrdersService } from '../orders/orders.service';
import { paymentsConfig } from './payments.config';

const CHUNK = 2_000n;
const TICK_MS = 5_000;

/** Events per contract (integration guide, section 10). Payment-in events go through applyPayment. */
const SOURCES = {
  vault: { contract: 'PaymentVault', abi: paymentVaultAbi, payIn: 'PaymentHeld', settle: ['PaymentReleased', 'PaymentRefunded'] },
  escrow: {
    contract: 'DepositEscrow',
    abi: depositEscrowAbi,
    payIn: 'BookingFunded',
    settle: ['BookingAccepted', 'BookingDeclined', 'BookingCancelled', 'BookingCompleted', 'BookingReclaimed'],
  },
} as const;

type Source = { name: keyof typeof SOURCES; address: `0x${string}` } & (typeof SOURCES)[keyof typeof SOURCES];
type DecodedLog = Log & { eventName: string; args: Record<string, unknown> };

/**
 * Reads the PaymentVault and DepositEscrow logs from Arc with a block cursor stored in Postgres, from the
 * deploy block on (never block 0), in 2,000-block ranges, and applies each log once: (txHash, logIndex) is
 * unique, so re-reading a range is a no-op. Arc has deterministic finality; confirmations stay configurable.
 *
 * Idle (and says so once) until PAYMENT_VAULT_ADDRESS or DEPOSIT_ESCROW_ADDRESS is set.
 */
@Injectable()
export class PaymentsIndexer implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('PaymentsIndexer');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly db: DbService,
    private readonly orders: OrdersService,
  ) {}

  onApplicationBootstrap() {
    if (process.argv.includes('--emit-openapi') || !paymentsConfig.indexerEnabled()) return;
    const sources = this.sources();
    if (!sources.length) {
      this.log.log('No payment contracts configured: orders run in SIMULATED mode, indexer idle.');
      this.timer = setInterval(() => void this.orders.expireStale().catch(() => {}), 60_000);
      return;
    }
    this.log.log(`Indexing ${sources.map((s) => s.contract).join(', ')} on Arc Testnet.`);
    this.timer = setInterval(() => void this.tick(), TICK_MS);
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  private sources(): Source[] {
    const out: Source[] = [];
    const vault = paymentsConfig.vault();
    const escrow = paymentsConfig.escrow();
    if (vault) out.push({ name: 'vault', address: vault, ...SOURCES.vault });
    if (escrow) out.push({ name: 'escrow', address: escrow, ...SOURCES.escrow });
    return out;
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await this.orders.expireStale();
      const head = await arcClient.getBlockNumber();
      const safe = head - BigInt(Math.max(0, paymentsConfig.confirmations() - 1));
      for (const src of this.sources()) await this.catchUp(src, safe, head);
    } catch (err) {
      this.log.warn(`Tick failed, will retry: ${(err as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  private async catchUp(src: Source, safe: bigint, head: bigint) {
    const cursorName = `${src.name}:${src.address.toLowerCase()}`;
    const { rows } = await this.db.query<{ block_number: string }>(`SELECT block_number FROM chain_cursors WHERE name = $1`, [cursorName]);
    let from: bigint;
    if (rows[0]) from = BigInt(rows[0].block_number) + 1n;
    else {
      const start = paymentsConfig.startBlock(src.address, src.contract as SideQuestContract);
      if (start == null) {
        this.log.warn(`${src.contract} ${src.address} is not the known deployment: set PAYMENTS_START_BLOCK to its deploy block. Starting at the head.`);
      }
      from = start ?? head;
    }
    const names = new Set<string>([src.payIn, ...src.settle]);
    while (from <= safe) {
      const to = from + CHUNK - 1n < safe ? from + CHUNK - 1n : safe;
      const logs = (await arcClient.getLogs({
        address: src.address,
        events: (src.abi as Abi).filter((x) => x.type === 'event' && names.has(x.name)) as never,
        fromBlock: from,
        toBlock: to,
      })) as unknown as DecodedLog[];
      logs.sort((a, b) => (a.blockNumber! === b.blockNumber! ? a.logIndex! - b.logIndex! : a.blockNumber! < b.blockNumber! ? -1 : 1));
      const times = new Map<bigint, Date>();
      for (const log of logs) await this.apply(src, log, head, times);
      await this.db.query(
        `INSERT INTO chain_cursors (name, block_number) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET block_number = EXCLUDED.block_number`,
        [cursorName, to.toString()],
      );
      from = to + 1n;
    }
  }

  private async apply(src: Source, log: DecodedLog, head: bigint, times: Map<bigint, Date>) {
    const blockNumber = log.blockNumber!;
    if (!times.has(blockNumber)) {
      const block = await arcClient.getBlock({ blockNumber });
      times.set(blockNumber, new Date(Number(block.timestamp) * 1000));
    }
    const a = log.args;
    const ref = (a.paymentId ?? a.bookingRef) as string;
    if (log.eventName === src.payIn) {
      const amount = a.amount != null ? (a.amount as bigint) : (a.payment as bigint) + (a.deposit as bigint);
      const result = await this.db.tx((c) =>
        this.orders.applyPayment(
          c,
          {
            txHash: log.transactionHash!,
            logIndex: log.logIndex!,
            contract: src.address,
            ref,
            payer: (a.payer ?? a.customer) as string,
            amountMinor: amount,
            blockNumber,
            blockTime: times.get(blockNumber)!,
          },
          head - blockNumber + 1n,
        ),
      );
      if (result.verdict !== 'paid' && result.verdict !== 'duplicate') this.log.warn(`Payment ${log.transactionHash}#${log.logIndex}: ${result.verdict}`);
      return;
    }
    const result = await this.db.tx((c) =>
      this.orders.applyChainEvent(c, {
        name: log.eventName,
        contract: src.address,
        ref,
        args: a,
        txHash: log.transactionHash!,
        logIndex: log.logIndex!,
        blockNumber,
        blockTime: times.get(blockNumber)!,
      }),
    );
    if (result === 'unknown_order') this.log.warn(`${log.eventName} ${log.transactionHash}#${log.logIndex}: no matching order`);
  }
}
