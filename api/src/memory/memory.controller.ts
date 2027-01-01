import { BadRequestException, Body, Controller, Delete, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AccessGuard } from '../auth/access.guard';
import { AuthService } from '../auth/auth.service';
import { isArea } from './areas';
import { CareService } from './care.service';
import { ContinuityService } from './continuity.service';
import { MemoryEngineService } from './memory-engine.service';
import type { EngineSettings } from './types';

@Controller('v1')
@UseGuards(AccessGuard)
export class MemoryController {
  constructor(
    private readonly engine: MemoryEngineService,
    private readonly continuity: ContinuityService,
    private readonly care: CareService,
    private readonly auth: AuthService,
  ) {}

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

  @Post('memories/:id/pin')
  pin(@Param('id') id: string, @Body() body: { pinned?: boolean }) {
    return this.engine.setPinned(id, body?.pinned === true);
  }

  @Post('memories/:id/area')
  setArea(@Param('id') id: string, @Body() body: { area?: unknown }) {
    if (!isArea(body?.area)) throw new BadRequestException('Unbekannter Bereich.');
    return this.engine.setArea(id, body.area);
  }

  @Post('memories/:id/reactivate')
  reactivate(@Param('id') id: string) {
    return this.engine.reactivate(id);
  }

  @Get('care')
  careRuns() {
    return { runs: this.care.runs() };
  }

  @Post('care/:id/undo')
  undoCare(@Param('id') id: string, @Body() body: { index?: number }) {
    return this.care.undo(id, Number(body?.index));
  }

  @Get('apps')
  apps() {
    return { apps: this.auth.apps() };
  }

  @Post('apps')
  setApp(@Body() body: { name?: string; space?: string; areas?: unknown }) {
    return this.auth.setAppAreas(String(body?.space), String(body?.name), body?.areas);
  }

  @Post('apps/disconnect')
  disconnectApp(@Body() body: { name?: string; space?: string }) {
    return this.auth.disconnectApp(String(body?.space), String(body?.name));
  }

  @Get('open')
  listOpen() {
    return { handoffs: this.continuity.handoffs(), reminders: this.continuity.reminders() };
  }

  @Delete('open/:id')
  removeOpen(@Param('id') id: string) {
    return this.continuity.remove(id);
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

  @Get('activity')
  activity(@Query('limit') limit?: string) {
    return this.engine.getActivity(limit ? Number(limit) : 30);
  }

  @Get('settings')
  getSettings() {
    return this.publicSettings();
  }

  @Post('settings')
  updateSettings(@Body() patch: Partial<EngineSettings>, @Req() req: any) {
    // Wer den Schutz einschaltet, muss selbst einen gültigen Schlüssel haben, sonst sperrt er sich aus.
    if (patch?.enforceApiKeys && !this.auth.isProtected() && !req.keyId) {
      throw new BadRequestException('Zum Aktivieren wird ein gültiger Schlüssel benötigt.');
    }
    this.engine.updateSettings(patch);
    return this.publicSettings();
  }

  private publicSettings() {
    return { ...this.engine.getSettings(), enforceApiKeys: this.auth.isProtected(), lockedByEnv: this.auth.lockedByEnv };
  }

  @Get('keys')
  listKeys(@Req() req: any) {
    return this.auth.listKeys(req.keyId);
  }

  @Post('keys')
  createKey(@Body() body: { name?: string; space?: string }) {
    return this.auth.createKey(body?.name, body?.space);
  }

  @Delete('keys/:id')
  deleteKey(@Param('id') id: string, @Req() req: any) {
    return this.auth.deleteKey(id, req.keyId);
  }
}
