import { Global, Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module';
import { RabbitMQModule } from '../rabbitmq/rabbitmq.module';
import { OutboxService } from './outbox.service';

@Global()
@Module({
  imports: [PrismaModule, RabbitMQModule],
  providers: [OutboxService],
  exports: [OutboxService],
})
export class OutboxModule {}
