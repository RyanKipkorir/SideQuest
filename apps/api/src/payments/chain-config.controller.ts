import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { ARC_TESTNET_CHAIN_ID, USDC_ERC20_ADDRESS } from '@sidequest/shared';
import { paymentsConfig } from './payments.config';
import { protocol } from './protocol';

class ChainContracts {
  @ApiPropertyOptional({ nullable: true, type: String }) paymentVault!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) depositEscrow!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) authority!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) merchantBilling!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) paymentReceipt!: string | null;
}

class ChainConfig {
  @ApiProperty() chainId!: number;
  @ApiProperty({ description: 'USDC ERC-20 (6 decimals)' }) usdc!: string;
  @ApiProperty({ type: ChainContracts }) contracts!: ChainContracts;
  @ApiProperty({ enum: ['chain', 'simulated'] }) purchases!: 'chain' | 'simulated';
  @ApiProperty({ enum: ['chain', 'simulated'] }) bookings!: 'chain' | 'simulated';
  @ApiPropertyOptional({ nullable: true, type: Boolean, description: 'Authority.paused(): new payments are blocked; withdrawals stay open' })
  paused!: boolean | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) feeBps!: number | null;
}

/** Public: where the app and portal find the contracts, and whether payments are paused. */
@ApiTags('chain')
@Controller('v1/chain')
export class ChainConfigController {
  @Get('config')
  @ApiOkResponse({ type: ChainConfig })
  async get(): Promise<ChainConfig> {
    const mode = (k: 'purchase' | 'booking') => {
      try { return paymentsConfig.mode(k); } catch { return 'simulated' as const; }
    };
    let paused: boolean | null = null;
    let feeBps: number | null = null;
    if (paymentsConfig.authority()) {
      [paused, feeBps] = await Promise.all([protocol.paused().catch(() => null), protocol.feeBps().catch(() => null)]);
    }
    return {
      chainId: ARC_TESTNET_CHAIN_ID,
      usdc: USDC_ERC20_ADDRESS,
      contracts: {
        paymentVault: paymentsConfig.vault(),
        depositEscrow: paymentsConfig.escrow(),
        authority: paymentsConfig.authority(),
        merchantBilling: paymentsConfig.billing(),
        paymentReceipt: paymentsConfig.paymentReceipt(),
      },
      purchases: mode('purchase'),
      bookings: mode('booking'),
      paused,
      feeBps,
    };
  }
}
