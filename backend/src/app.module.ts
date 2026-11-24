import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AppThrottlerGuard } from './common/guards/app-throttler.guard';
import { PrismaModule } from './database/prisma.module';
import { SupabaseModule } from './infrastructure/supabase/supabase.module';
import { RabbitMQModule } from './infrastructure/rabbitmq/rabbitmq.module';
import { OutboxModule } from './infrastructure/outbox/outbox.module';
import { EmailModule } from './infrastructure/email/email.module';
import { CacheModule } from '@nestjs/cache-manager';
import { JobCacheModule } from './infrastructure/cache/job-cache.module';

import { CompaniesModule } from './modules/companies/companies.module';
import { DepartmentsModule } from './modules/departments/departments.module';
import { UsersModule } from './modules/users/users.module';
import { RolesModule } from './modules/roles/roles.module';
import { JobsModule } from './modules/jobs/jobs.module';
import { SkillsModule } from './modules/skills/skills.module';
import { CandidatesModule } from './modules/candidates/candidates.module';
import { ResumesModule } from './modules/resumes/resumes.module';
import { ApplicationsModule } from './modules/applications/applications.module';
import { ScreeningsModule } from './modules/screenings/screenings.module';
import { InterviewsModule } from './modules/interviews/interviews.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { AuthModule } from './modules/auth/auth.module';
import { RecruitersModule } from './modules/recruiters/recruiters.module';
import { AdminModule } from './modules/admin/admin.module';
import { OffersModule } from './modules/offers/offers.module';
import { BillingModule } from './modules/billing/billing.module';
import { InternalModule } from './modules/internal/internal.module';
import { CandidateInsightsModule } from './modules/candidate-insights/candidate-insights.module';
import { ContractsModule } from './modules/contracts/contracts.module';
import { PoliciesModule } from './modules/policies/policies.module';
import { TalentInvitationsModule } from './modules/talent-invitations/talent-invitations.module';
import { DisputesModule } from './modules/disputes/disputes.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const readPositiveInt = (key: string, fallback: number) => {
          const parsed = Number(config.get<string>(key));
          return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
        };
        return {
          throttlers: [
            {
              name: 'short',
              ttl: readPositiveInt('THROTTLE_SHORT_TTL_MS', 1_000),
              limit: readPositiveInt('THROTTLE_SHORT_LIMIT', 20),
            },
            {
              name: 'medium',
              ttl: readPositiveInt('THROTTLE_MEDIUM_TTL_MS', 60_000),
              limit: readPositiveInt('THROTTLE_MEDIUM_LIMIT', 120),
            },
          ],
        };
      },
    }),
    ScheduleModule.forRoot(),
    JobCacheModule,
    CacheModule.register({
      isGlobal: true,
      ttl: 60 * 60 * 1000, // 1 hour
    }),
    PrismaModule,
    SupabaseModule,
    RabbitMQModule,
    OutboxModule,
    EmailModule,
    CompaniesModule,
    DepartmentsModule,
    UsersModule,
    RolesModule,
    JobsModule,
    SkillsModule,
    CandidatesModule,
    ResumesModule,
    ApplicationsModule,
    ScreeningsModule,
    InterviewsModule,
    NotificationsModule,
    AuthModule,
    RecruitersModule,
    AdminModule,
    OffersModule,
    BillingModule,
    InternalModule,
    CandidateInsightsModule,
    ContractsModule,
    PoliciesModule,
    DisputesModule,
    TalentInvitationsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: AppThrottlerGuard,
    },
  ],
})
export class AppModule {}
