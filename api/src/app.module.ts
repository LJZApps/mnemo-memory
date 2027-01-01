import { Module } from '@nestjs/common';
import { DatabaseService } from './db/database.service';
import { LlmProviderService } from './memory/llm-provider.service';
import { MemoryEngineService } from './memory/memory-engine.service';
import { MemoryController } from './memory/memory.controller';

@Module({
  controllers: [MemoryController],
  providers: [LlmProviderService, DatabaseService, MemoryEngineService],
})
export class AppModule {}
