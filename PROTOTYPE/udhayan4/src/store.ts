export type CapabilityStatus = "available" | "degraded" | "unsupported" | "coming_soon";

export interface CapabilityDef {
  id:
    | "chat.unified"
    | "chat.moderation"
    | "bot.automation"
    | "analytics.history"
    | "ai.transcription"
    | "ai.translation"
    | "ai.summary"
    | "ai.clips"
    | "avatar.vtubing"
    | "provider.notifications";
  model: "feature" | "byo_resource";
  status: CapabilityStatus;
  required_scopes: string[];
  transient_ttl_seconds: number;
  fallback_mode: "local_continue" | "read_only";
}

export const CANONICAL_CAPABILITIES: CapabilityDef[] = [
  {
    id: "chat.unified",
    model: "feature",
    status: "available",
    required_scopes: ["chat.read", "chat.write"],
    transient_ttl_seconds: 86400,
    fallback_mode: "local_continue",
  },
  {
    id: "chat.moderation",
    model: "feature",
    status: "available",
    required_scopes: ["moderation.write"],
    transient_ttl_seconds: 86400,
    fallback_mode: "local_continue",
  },
  {
    id: "analytics.history",
    model: "feature",
    status: "available",
    required_scopes: ["analytics.read"],
    transient_ttl_seconds: 2592000,
    fallback_mode: "local_continue",
  },
  {
    id: "provider.notifications",
    model: "feature",
    status: "available",
    required_scopes: ["notifications.write"],
    transient_ttl_seconds: 604800,
    fallback_mode: "local_continue",
  },
  {
    id: "bot.automation",
    model: "feature",
    status: "coming_soon",
    required_scopes: ["bot.write"],
    transient_ttl_seconds: 86400,
    fallback_mode: "local_continue",
  },
  {
    id: "ai.transcription",
    model: "byo_resource",
    status: "coming_soon",
    required_scopes: ["ai.transcription"],
    transient_ttl_seconds: 0,
    fallback_mode: "local_continue",
  },
  {
    id: "ai.translation",
    model: "byo_resource",
    status: "coming_soon",
    required_scopes: ["ai.translation"],
    transient_ttl_seconds: 0,
    fallback_mode: "local_continue",
  },
  {
    id: "ai.summary",
    model: "byo_resource",
    status: "coming_soon",
    required_scopes: ["ai.summary"],
    transient_ttl_seconds: 3600,
    fallback_mode: "local_continue",
  },
  {
    id: "ai.clips",
    model: "byo_resource",
    status: "coming_soon",
    required_scopes: ["ai.clips"],
    transient_ttl_seconds: 3600,
    fallback_mode: "local_continue",
  },
  {
    id: "avatar.vtubing",
    model: "byo_resource",
    status: "unsupported",
    required_scopes: [],
    transient_ttl_seconds: 0,
    fallback_mode: "local_continue",
  },
];

export interface UserRecord {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  promotionalOptIn: boolean;
  maintenanceAlerts: boolean;
  capabilityChanges: boolean;
  enabledCapabilities: Set<string>;
}

export interface AuthCodeRecord {
  codeHash: string;
  userId: string;
  clientId: string;
  redirectUri: string;
  scope: string;
  codeChallenge: string;
  expiresAtMs: number;
  consumed: boolean;
}

export interface RefreshTokenRecord {
  tokenHash: string;
  userId: string;
  clientId: string;
  scope: string;
  expiresAtMs: number;
  revoked: boolean;
}

export interface PlatformConnection {
  id: string;
  userId: string;
  platform: "twitch" | "youtube" | "kick" | "instagram" | "facebook";
  channelLabel: string;
  canSendReply: boolean;
  status: "connected" | "quota_degraded" | "disconnected";
}

export interface CsiEvent {
  session_id: string;
  seq: number;
  event_id: string;
  event_type: "chat.message" | "chat.reply" | "moderation.action" | "provider.notice";
  platform: string | null;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface StreamSession {
  id: string;
  userId: string;
  title: string;
  nextSeq: number;
  startedAt: string;
  events: CsiEvent[];
  purgedBeforeSeq: number;
}

export interface ModerationAudit {
  id: string;
  userId: string;
  connectionId: string;
  action: "delete_message" | "timeout_user" | "add_filter";
  reason: string;
  createdAt: string;
}

/**
 * In-memory reference store for zero-setup local & CI testing.
 * Mirrors `db/schema.sql` 1-to-1 for PostgreSQL deployment.
 */
export class InMemoryCsiStore {
  usersById = new Map<string, UserRecord>();
  usersByEmail = new Map<string, UserRecord>();
  authCodes = new Map<string, AuthCodeRecord>();
  refreshTokens = new Map<string, RefreshTokenRecord>();
  revokedJtis = new Set<string>();
  sessions = new Map<string, StreamSession>();
  connections = new Map<string, PlatformConnection>();
  idempotency = new Map<string, { statusCode: number; body: Record<string, unknown> }>();
  moderationAudits: ModerationAudit[] = [];
  webSessions = new Map<string, string>(); // cookie token -> userId
  simulatedOutage = false;

  appendEvent(
    session: StreamSession,
    eventType: CsiEvent["event_type"],
    platform: string | null,
    payload: Record<string, unknown>,
  ): CsiEvent {
    const seq = session.nextSeq++;
    const event: CsiEvent = {
      session_id: session.id,
      seq,
      event_id: `evt_${session.id}_${seq}`,
      event_type: eventType,
      platform,
      payload,
      created_at: new Date().toISOString(),
    };
    session.events.push(event);
    return event;
  }

  /**
   * Purges all transient user event buffers and revokes refresh tokens.
   * Returns count of purged transient items for the signed PurgeReceipt.
   */
  purgeUserTransientData(userId: string): number {
    let purged = 0;
    for (const session of this.sessions.values()) {
      if (session.userId === userId) {
        purged += session.events.length;
        session.purgedBeforeSeq = session.nextSeq - 1;
        session.events = [];
      }
    }
    for (const rt of this.refreshTokens.values()) {
      if (rt.userId === userId && !rt.revoked) {
        rt.revoked = true;
        purged += 1;
      }
    }
    for (const [k] of this.idempotency) {
      if (k.startsWith(`${userId}:`)) {
        this.idempotency.delete(k);
        purged += 1;
      }
    }
    return purged;
  }
}
