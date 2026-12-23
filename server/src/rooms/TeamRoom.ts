import { Room, Client, ServerError } from '@colyseus/core';
import { TeamRoomState, PlayerState, ChatMessage } from './schema/TeamRoomState';
import * as jwt from 'jsonwebtoken';
import { ContributionEventWriter } from '../contribution-tracking/contribution-event-writer.service';

const CHAT_LOG_MAX        = 200;
const PROXIMITY_RADIUS    = 8;
const PROXIMITY_RADIUS_SQ = PROXIMITY_RADIUS * PROXIMITY_RADIUS;
const MSG_MAX_LEN         = 500;
const VALID_ANIM_STATES   = new Set(['idle', 'walk', 'run', 'jump', 'jumpUp', 'fall', 'land', 'sitDown', 'sit', 'standUp']);
const WORLD_BOUNDS = { minX: -14.8, maxX: 32.3, minY: 0.4, maxY: 18.8, minZ: -10.5, maxZ: 10.5 };
const MAX_STEP_DELTA = 16.0; // Allows elevator vertical transition / desk snap while rejecting extreme teleports

export class TeamRoom extends Room<TeamRoomState> {
  maxClients = 50;

  private teamId!: string;
  private classSessionId!: string;
  private events!: ContributionEventWriter;

  async onAuth(client: Client, options: any, request: any) {
    if (!options.token) {
      throw new ServerError(401, 'Missing token');
    }

    try {
      const payload = jwt.verify(
        options.token,
        process.env.JWT_SECRET || 'dev-secret',
      ) as any;
      if (payload.role !== 'student' && payload.role !== 'user') {
        throw new ServerError(403, 'Not a student');
      }

      if (payload.teamId !== options.teamId) {
        throw new ServerError(403, 'Team mismatch');
      }

      if (!this.classSessionId) {
        this.classSessionId = payload.sessionId;
      }

      return payload;
    } catch (e) {
      if (e instanceof ServerError) {
        throw e;
      }
      throw new ServerError(401, 'Invalid token');
    }
  }

  onCreate(options: any) {
    this.teamId = options.teamId;
    this.events = options.events;
    
    this.setState(new TeamRoomState());
    this.setMetadata({ teamId: this.teamId, sessionId: options.sessionId });

    this.onMessage('move', (client, data) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || !data || typeof data !== 'object') return;

      const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
      if (typeof data.x === 'number' && Number.isFinite(data.x)) {
        const nextX = clamp(data.x, WORLD_BOUNDS.minX, WORLD_BOUNDS.maxX);
        if (Math.abs(nextX - player.x) <= MAX_STEP_DELTA) player.x = nextX;
      }
      if (typeof data.y === 'number' && Number.isFinite(data.y)) {
        const nextY = clamp(data.y, WORLD_BOUNDS.minY, WORLD_BOUNDS.maxY);
        if (Math.abs(nextY - player.y) <= MAX_STEP_DELTA) player.y = nextY;
      }
      if (typeof data.z === 'number' && Number.isFinite(data.z)) {
        const nextZ = clamp(data.z, WORLD_BOUNDS.minZ, WORLD_BOUNDS.maxZ);
        if (Math.abs(nextZ - player.z) <= MAX_STEP_DELTA) player.z = nextZ;
      }
      if (typeof data.rotationY === 'number' && Number.isFinite(data.rotationY)) {
        player.rotationY = data.rotationY;
      }
      if (typeof data.animState === 'string' && VALID_ANIM_STATES.has(data.animState)) {
        player.animState = data.animState;
      }
    });

    this.onMessage<{ channel: string; message: string }>('sendChat', (client, payload) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || !player.connected) return;

      const channel = payload.channel === 'proximity' ? 'proximity' : 'department';
      const message = (typeof payload.message === 'string' ? payload.message : '')
        .trim().slice(0, MSG_MAX_LEN);
      if (!message) return;

      const rosterEntryId = player.rosterEntryId || client.sessionId;
      const senderName    = player.displayName   || rosterEntryId.slice(0, 6);
      const timestamp     = Date.now();

      void this.events?.writeChatMessage(
        this.teamId,
        this.classSessionId,
        rosterEntryId,
        channel,
        message,
      );

      if (channel === 'department') {
        const msg = new ChatMessage();
        msg.rosterEntryId = rosterEntryId;
        msg.senderName    = senderName;
        msg.message       = message;
        msg.timestamp     = timestamp;
        this.state.chatLog.push(msg);
        
        if (this.state.chatLog.length > CHAT_LOG_MAX) {
          this.state.chatLog.splice(0, 1);
        }
        
        this.broadcast('chatPosted', { rosterEntryId, senderName, channel, message, timestamp });
      } else {
        const px = player.x, pz = player.z;
        const outgoing = { rosterEntryId, senderName, channel, message, timestamp };
        for (let i = 0; i < this.clients.length; i++) {
          const c = this.clients[i];
          const p2 = this.state.players.get(c.sessionId);
          if (!p2) continue;
          const dx = p2.x - px;
          const dz = p2.z - pz;
          if (dx * dx + dz * dz <= PROXIMITY_RADIUS_SQ) {
            c.send('chatPosted', outgoing);
          }
        }
      }
    });
  }

  onJoin(client: Client, options: any, auth: any) {
    const player = new PlayerState();
    
    player.rosterEntryId = auth.sub;
    player.displayName   = auth.displayName ?? auth.sub.slice(0, 6);
    
    // Spread players around SPAWN_POSITION (x=24, z=0) so avatars don't stack directly on top of each other
    const slot = this.state.players.size;
    const angle = (slot * 2.39996) % (Math.PI * 2); // golden-angle fan
    const spread = slot === 0 ? 0 : 1.15 + Math.min(2.0, Math.floor(slot / 6) * 0.8);
    player.x = 24 + Math.cos(angle) * spread * 0.6;
    player.y = 1.1;
    player.z = Math.sin(angle) * spread;
    player.colorScheme = options.colorScheme || '';
    player.connected = true;
    this.state.players.set(client.sessionId, player);
  }

  async onLeave(client: Client, consented: boolean) {
    const player = this.state.players.get(client.sessionId);
    
    if (consented) {
      this.state.players.delete(client.sessionId);
    } else {
      if (player) {
        player.connected = false;
      }
      try {
        // allow reconnection with 20 seconds grace period
        await this.allowReconnection(client, 20);
        // Reconnected!
        if (player) {
          player.connected = true;
        }
      } catch (e) {
        // Did not reconnect within grace period
        this.state.players.delete(client.sessionId);
      }
    }
  }

  broadcastHint(message: string) {
    this.broadcast('teacherHint', { message, timestamp: Date.now() });
  }
}
