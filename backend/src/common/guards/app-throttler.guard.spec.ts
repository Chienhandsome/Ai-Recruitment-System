import { Controller, Get, INestApplication, Post } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { SkipThrottle, Throttle, ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { AppThrottlerGuard } from './app-throttler.guard';

@Controller('throttle-test')
class TestThrottleController {
  @Get('normal')
  normal() {
    return { ok: true };
  }

  @Post('strict')
  @Throttle({ short: { ttl: 60_000, limit: 1 }, medium: { ttl: 60_000, limit: 1 } })
  strict() {
    return { ok: true };
  }

  @Get('webhook')
  @SkipThrottle()
  webhook() {
    return { ok: true };
  }
}

describe('AppThrottlerGuard', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([
          { name: 'short', ttl: 60_000, limit: 3 },
          { name: 'medium', ttl: 60_000, limit: 5 },
        ]),
      ],
      controllers: [TestThrottleController],
      providers: [{ provide: APP_GUARD, useClass: AppThrottlerGuard }],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('blocks requests exceeding the global limit with 429 and Vietnamese message', async () => {
    await request(app.getHttpServer()).get('/throttle-test/normal').expect(200);
    await request(app.getHttpServer()).get('/throttle-test/normal').expect(200);
    await request(app.getHttpServer()).get('/throttle-test/normal').expect(200);

    const blocked = await request(app.getHttpServer())
      .get('/throttle-test/normal')
      .expect(429);
    expect(blocked.body.message).toContain('Bạn thao tác quá nhanh');
  });

  it('enforces stricter per-route @Throttle limits', async () => {
    await request(app.getHttpServer()).post('/throttle-test/strict').expect(201);
    await request(app.getHttpServer()).post('/throttle-test/strict').expect(429);
  });

  it('skips rate limiting for @SkipThrottle() routes such as webhooks/health', async () => {
    for (let i = 0; i < 6; i++) {
      await request(app.getHttpServer()).get('/throttle-test/webhook').expect(200);
    }
  });
});
