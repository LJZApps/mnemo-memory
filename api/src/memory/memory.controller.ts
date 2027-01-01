import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { MemoryEngineService } from './memory-engine.service';
import { LlmProviderService } from './llm-provider.service';
import type { ContextDto, EngineSettings, IngestDto, LlmProviderId, RetrieveDto } from './types';

@Controller('v1')
export class MemoryController {
  constructor(
    private readonly engine: MemoryEngineService,
    private readonly llm: LlmProviderService,
  ) {}

  @Get('health')
  health() {
    const s = this.engine.getPublicSettings();
    return {
      status: 'ok',
      service: 'mnemo-adaptive-memory',
      provider: s.provider,
      model: s.model,
      simulatedOffsetDays: s.simulatedOffsetDays,
    };
  }

  @Get('providers')
  providers() {
    return {
      providers: this.llm.getPresets(),
    };
  }

  @Post('ingest')
  ingest(@Body() dto: IngestDto) {
    return this.engine.ingest(dto);
  }

  @Post('retrieve')
  retrieve(@Body() dto: RetrieveDto) {
    return this.engine.retrieve(dto);
  }

  @Post('context')
  context(@Body() dto: ContextDto) {
    return this.engine.context(dto);
  }

  @Get('memories')
  listMemories(
    @Query('identifier') identifier?: string,
    @Query('status') status?: string,
    @Query('source') source?: string,
    @Query('q') q?: string,
  ) {
    return this.engine.listMemories({ identifier, status, source, q });
  }

  @Get('memories/:id')
  getMemory(@Param('id') id: string) {
    return this.engine.getMemoryWithLineage(id);
  }

  @Post('memories/:id/reinforce')
  reinforce(@Param('id') id: string) {
    return this.engine.reinforceMemory(id);
  }

  @Delete('memories/:id')
  deleteMemory(@Param('id') id: string, @Query('restorePrevious') restorePrevious?: string) {
    return this.engine.deleteMemory(id, restorePrevious === 'true');
  }

  @Get('users')
  listUsers() {
    return this.engine.listUsers();
  }

  @Delete('users/:identifier')
  clearUser(@Param('identifier') identifier: string) {
    return this.engine.clearUser(identifier);
  }

  @Get('stats')
  stats() {
    return this.engine.getStats();
  }

  @Get('activity')
  activity(@Query('limit') limit?: string) {
    return this.engine.getActivity(limit ? Number(limit) : 30);
  }

  @Get('settings')
  getSettings() {
    return this.engine.getPublicSettings();
  }

  @Post('settings')
  updateSettings(@Body() patch: Partial<EngineSettings> & { clearApiKey?: boolean }) {
    const clean: Partial<EngineSettings> = { ...patch };
    if (patch.clearApiKey) {
      clean.apiKey = '';
    } else if (patch.apiKey === '' || patch.apiKey === undefined) {
      delete clean.apiKey;
    }
    return this.engine.updateSettings(clean);
  }

  @Post('settings/test-provider')
  testProvider(
    @Body()
    body: {
      provider?: LlmProviderId;
      model?: string;
      baseUrl?: string;
      apiKey?: string;
    },
  ) {
    const current = this.engine.getSettings();
    const provider = body.provider ?? current.provider;
    return this.llm.testConnection({
      provider,
      model: body.model || current.model,
      baseUrl: body.baseUrl ?? current.baseUrl,
      apiKey: body.apiKey && body.apiKey.trim() ? body.apiKey.trim() : current.apiKey,
    });
  }

  @Post('simulate/jump')
  simulateJump(@Body() body: { days?: number }) {
    return this.engine.simulateTimeJump(Number(body?.days ?? 30));
  }

  @Post('simulate/reset')
  resetSimulation() {
    return this.engine.resetSimulation();
  }

  @Get('keys')
  listKeys() {
    return this.engine.listApiKeys();
  }

  @Post('keys')
  createKey(@Body() body: { name?: string }) {
    return this.engine.createApiKey(body?.name ?? 'Neuer API-Key');
  }

  @Delete('keys/:id')
  deleteKey(@Param('id') id: string) {
    return this.engine.deleteApiKey(id);
  }
}
