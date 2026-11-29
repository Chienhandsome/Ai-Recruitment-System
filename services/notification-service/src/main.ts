import 'dotenv/config';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

const DEFAULT_CORS_ORIGINS = [
  'https://ai-recruitment-system-test-deploy.vercel.app',
  'https://ai-recruitment-system-test-deploy-1.vercel.app',
  'http://localhost:3000',
];
const VERCEL_PREVIEW =
  /^https:\/\/ai-recruitment-system(?:-test-deploy-[a-z0-9-]+|(?:-[a-z0-9]+)*-congchien)\.vercel\.app$/;

async function bootstrap() {
  const logger = new Logger('NotificationService');
  const app = await NestFactory.create(AppModule);

  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.enableShutdownHooks();

  const origins = new Set([
    ...DEFAULT_CORS_ORIGINS,
    ...(process.env.CORS_ORIGIN ?? '').split(',').map((o) => o.trim()).filter(Boolean),
  ]);
  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => callback(null, !origin || origins.has(origin) || VERCEL_PREVIEW.test(origin)),
    credentials: true,
  });

  const port = Number(process.env.PORT ?? 3010);
  await app.listen(port, '0.0.0.0');
  logger.log(`notification-service listening on :${port}`);
}

void bootstrap();
