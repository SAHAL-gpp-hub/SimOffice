import {
  Controller,
  Get,
  Headers,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { sql } from 'kysely';
import { AppService } from './app.service';
import { DbService } from './db/db.service';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    @Optional() private readonly db?: DbService,
  ) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('health')
  @SkipThrottle()
  async getHealth() {
    if (!this.db) {
      return {
        status: 'ok',
        db: 'not_injected',
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      };
    }

    try {
      const start = Date.now();
      await sql`SELECT 1`.execute(this.db);
      const sessionRes = await sql<{ active_sessions: number }>`
        SELECT COUNT(*)::int AS active_sessions FROM sessions WHERE status = 'active'
      `.execute(this.db);
      return {
        status: 'ok',
        db: 'connected',
        dbLatencyMs: Date.now() - start,
        activeSessions: sessionRes.rows[0]?.active_sessions ?? 0,
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      };
    } catch (err: any) {
      throw new ServiceUnavailableException({
        status: 'error',
        db: 'disconnected',
        error: err?.message || 'Database health check failed',
        timestamp: new Date().toISOString(),
      });
    }
  }

  @Get('cron/health')
  @SkipThrottle()
  async getCronHealth(@Headers('authorization') authHeader?: string) {
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
      throw new UnauthorizedException('Invalid cron secret');
    }
    return this.getHealth();
  }
}
