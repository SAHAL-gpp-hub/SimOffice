import * as fs from 'fs';
import * as path from 'path';

// Ensure Vercel Services' nested <serviceRoot>/node_modules is resolvable from /var/task/main.js
const nestedNodeModules = path.resolve(__dirname, 'server', 'node_modules');
if (fs.existsSync(nestedNodeModules)) {
  const Mod = require('module') as { _initPaths?: () => void };
  process.env.NODE_PATH = process.env.NODE_PATH
    ? `${nestedNodeModules}${path.delimiter}${process.env.NODE_PATH}`
    : nestedNodeModules;
  Mod._initPaths?.();
  if (typeof module !== 'undefined' && Array.isArray(module.paths)) {
    module.paths.unshift(nestedNodeModules);
  }
}

// Load .env configuration (local development only — Vercel provides env vars natively)
if (!process.env.VERCEL) {
  const envCandidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), 'server', '.env'),
    path.resolve(__dirname, '..', '.env'),
  ];
  for (const envPath of envCandidates) {
    if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
      try {
        process.loadEnvFile(envPath);
      } catch (_) {}
    }
  }
}

import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { TeamRoom } from './rooms/TeamRoom';
import { ContributionEventWriter } from './contribution-tracking/contribution-event-writer.service';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  
  // Extract raw HTTP server
  const server = app.getHttpServer();

  // Attach Colyseus server
  const gameServer = new Server({
    transport: new WebSocketTransport({
      server,
      verifyClient: (info, next) => {
        // Basic origin check or other validation can go here if needed.
        // For M0.3c, we rely on the JWT auth step inside the Room itself.
        next(true);
      },
    }),
  });

  const contributionEventWriter = app.get(ContributionEventWriter);

  gameServer
    .define('team_room', TeamRoom, {
      events: contributionEventWriter,
    })
    .filterBy(['teamId']);

  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
