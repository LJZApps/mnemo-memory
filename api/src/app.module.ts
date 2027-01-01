import { Controller, Get, Module } from '@nestjs/common';
import { AuthService } from './auth/auth.service';
import { OAuthController } from './auth/oauth.controller';
import { DatabaseService } from './db/database.service';
import { McpController } from './mcp/mcp.controller';
import { CareService } from './memory/care.service';
import { ContinuityService } from './memory/continuity.service';
import { EmbeddingService } from './memory/embedding.service';
import { MemoryController } from './memory/memory.controller';
import { MemoryEngineService } from './memory/memory-engine.service';

/** Bleibt ohne Schlüssel erreichbar, damit Healthchecks auch mit Zugriffsschutz laufen. */
@Controller('v1/health')
class HealthController {
  @Get()
  health() {
    return { status: 'ok', service: 'mnemo' };
  }
}

@Module({
  controllers: [HealthController, McpController, OAuthController, MemoryController],
  providers: [DatabaseService, AuthService, EmbeddingService, MemoryEngineService, ContinuityService, CareService],
})
export class AppModule {}
