import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { RateLimitGuard } from './common/rate-limit';
import { OpsController } from './admin/ops.controller';
import { DbModule } from './db/db.module';
import { FriendsController } from './friends/friends.controller';
import { HealthController } from './health/health.controller';
import { LocationController } from './location/location.controller';
import { MapController } from './map/map.controller';
import { MerchantOrdersController } from './orders/merchant-orders.controller';
import { OrdersController } from './orders/orders.controller';
import { OrdersService } from './orders/orders.service';
import { PaymentsIndexer } from './payments/indexer';
import { ChainConfigController } from './payments/chain-config.controller';
import { SafetyController } from './safety/safety.controller';
import { FlowController } from './flow/flow.controller';
import { QuestsController } from './quests/quests.controller';
import { SponsorController } from './quests/sponsor.controller';
import { QuestsIndexer } from './quests/quests.indexer';
import { QuestsService } from './quests/quests.service';
import { RATE_PROVIDER, rateProviderFromEnv } from './payments/rates';
import { AdminController } from './merchants/admin.controller';
import { BillingController } from './merchants/billing.controller';
import { CatalogController } from './merchants/catalog.controller';
import { MerchantController } from './merchants/merchant.controller';
import { MerchantsService } from './merchants/merchants.service';
import { StepsController } from './steps/steps.controller';
import { DirectoryController } from './users/directory.controller';
import { UsernameController } from './users/username.controller';
import { UsersController } from './users/users.controller';
import { UsersService } from './users/users.service';

@Module({
  imports: [DbModule],
  controllers: [
    ChainConfigController,
    SafetyController,
    FlowController,
    QuestsController,
    SponsorController,
    HealthController,
    UsersController,
    UsernameController,
    DirectoryController,
    FriendsController,
    StepsController,
    MerchantController,
    BillingController,
    CatalogController,
    AdminController,
    OpsController,
    MapController,
    LocationController,
    OrdersController,
    MerchantOrdersController,
  ],
  providers: [
    UsersService,
    MerchantsService,
    OrdersService,
    PaymentsIndexer,
    QuestsService,
    QuestsIndexer,
    { provide: RATE_PROVIDER, useFactory: rateProviderFromEnv },
    { provide: APP_GUARD, useClass: RateLimitGuard },
  ],
})
export class AppModule {}
