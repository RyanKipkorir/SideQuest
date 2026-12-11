import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { config } from './config';
import { DbService } from './db/db.service';
import { requestLogger } from './common/metrics';

async function bootstrap() {
  const emitIndex = process.argv.indexOf('--emit-openapi');
  const emitOnly = emitIndex !== -1;
  if (emitOnly) process.env.DATABASE_URL ??= 'postgres://openapi:unused@localhost/unused';

  // rawBody: the Dynamic Flow webhook signature covers the exact bytes sent.
  const app = await NestFactory.create(AppModule, { logger: emitOnly ? false : undefined, rawBody: true });
  app.enableCors({ origin: config.corsOrigins, allowedHeaders: ['authorization', 'content-type', 'if-match', 'idempotency-key'] });
  app.enableShutdownHooks();
  // Render puts one proxy in front: trust it once so req.ip is the client (rate limits key on it).
  app.getHttpAdapter().getInstance().set('trust proxy', 1);
  app.use(requestLogger);

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('SideQuest API')
      .setDescription('The only service that reads or writes the SideQuest database.')
      .setVersion('0.1.0')
      .addBearerAuth({ type: 'http', scheme: 'bearer', description: 'Dynamic access token' })
      .build(),
  );

  if (emitOnly) {
    // Stable key order so the generated client only changes when the API does.
    writeFileSync(process.argv[emitIndex + 1] ?? 'openapi.json', JSON.stringify(document, null, 2) + '\n');
    await app.close();
    return;
  }

  SwaggerModule.setup('docs', app, document);
  await app.get(DbService).waitUntilReady();
  await app.listen(config.port);
  Logger.log(`SideQuest API listening on http://localhost:${config.port} (docs at /docs)`, 'Bootstrap');
}

bootstrap().catch((err) => {
  console.error(err);
  process.exit(1);
});
