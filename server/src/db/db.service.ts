import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Kysely, PostgresDialect } from 'kysely';
import { Pool } from 'pg';
import type { DB } from './types';

@Injectable()
export class DbService
  extends Kysely<DB>
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    super({
      dialect: new PostgresDialect({
        pool: new Pool({
          connectionString:
            process.env.DATABASE_URL ||
            'postgres://postgres:postgres@localhost:5433/simoffice',
          max: 5,
          idleTimeoutMillis: 20000,
          connectionTimeoutMillis: 10000,
        }),
      }),
    });
  }

  async onModuleInit() {
    // Connection pool initialized
  }

  async onModuleDestroy() {
    await this.destroy();
  }
}
