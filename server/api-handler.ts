import crypto from "node:crypto";
import {
  buildSessionCookie,
  clearSessionCookie,
  generateInviteCode,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  isSecureRequest,
  makePairKey,
  parseCookies,
  SESSION_COOKIE_NAME,
  sessionExpiryIso,
  verifyPassword,
} from "./auth.ts";
import {
  createDatabase,
  generateAnonCode,
  getConnectionBetween,
  getLastMessageForConnection,
  getNoteFor,
  getUnreadCountForConnection,
  isConnectionMutuallyRevealed,
  parseJsonStringArray,
  toContactDetails,
  toMaskedProfile,
  toRevealedProfile,
  toRevealState,
  toSelfProfile,
} from "./db.ts";
import type { DbClient } from "./db-client.ts";
import type {
  ConnectionRow,
  MessageRow,
  RelationshipState,
  UserRow,
} from "./types.ts";

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_PASSWORD_LEN = 128;
const HANDLE_RE = /^[a-z0-9][a-z0-9_-]{1,29}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AVATAR_PALETTE = [
  "#224038",
  "#b85032",
  "#465c4b",
  "#6e4e37",
  "#335463",
  "#7a4957",
];

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

class RateLimiter {
  private hits = new Map<string, number[]>();
  private maxEntries = 2000;

  check(key: string, maxRequests: number, windowMs: number): boolean {
    const now = Date.now();
    const cutoff = now - windowMs;
    const existing = (this.hits.get(key) ?? []).filter((ts) => ts > cutoff);

    if (existing.length >= maxRequests) {
      this.hits.set(key, existing);
      return false;
    }

    existing.push(now);
    this.hits.set(key, existing);

    if (this.hits.size > this.maxEntries) {
      for (const [k, list] of this.hits) {
        const fresh = list.filter((ts) => ts > cutoff);
        if (fresh.length === 0) this.hits.delete(k);
        else this.hits.set(k, fresh);
        if (this.hits.size <= this.maxEntries / 2) break;
      }
    }

    return true;
  }
}

function jsonResponse(
  status: number,
  data: unknown,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
    "Cache-Control": "no-store",
  });
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      headers.set(k, v);
    }
  }
  return new Response(JSON.stringify(data), { status, headers });
}

function getClientKey(request: Request, trustProxy: boolean, remoteIp?: string): string {
  if (trustProxy) {
    const xff = request.headers.get("x-forwarded-for");
    const first = xff?.split(",")[0]?.trim();
    if (first) return first;
  }
  return remoteIp ?? "unknown";
}

function getEffectiveHost(request: Request, trustProxy: boolean): string | null {
  if (trustProxy) {
    const xfh = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
    if (xfh) return xfh;
  }
  return request.headers.get("host");
}

function verifySameOrigin(request: Request, trustProxy: boolean): void {
  const method = request.method;
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return;
  const host = getEffectiveHost(request, trustProxy);
  if (!host) return;

  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (parsed.host !== host) {
        throw new HttpError(403, "Cross-origin requests are not allowed.");
      }
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(403, "Invalid request origin.");
    }
    return;
  }

  const referer = request.headers.get("referer");
  if (referer) {
    try {
      const parsed = new URL(referer);
      if (parsed.host !== host) {
        throw new HttpError(403, "Cross-origin requests are not allowed.");
      }
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(403, "Invalid request referer.");
    }
  }
}

async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  const contentLenHeader = request.headers.get("content-length");
  if (contentLenHeader && Number(contentLenHeader) > MAX_BODY_BYTES) {
    throw new HttpError(413, "Request payload too large.");
  }

  const text = await request.text();
  if (Buffer.byteLength(text, "utf-8") > MAX_BODY_BYTES) {
    throw new HttpError(413, "Request payload too large.");
  }
  const trimmed = text.trim();
  if (!trimmed) return {};

  try {
    const parsed = JSON.parse(trimmed);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new HttpError(400, "JSON body must be an object.");
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, "Invalid JSON payload.");
  }
}

function asTrimmedString(val: unknown, maxLen: number): string {
  if (typeof val !== "string") return "";
  return val.replace(/\0/g, "").trim().slice(0, maxLen);
}

function getSessionTokenHash(request: Request): string | null {
  const cookies = parseCookies(request.headers.get("cookie"));
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return null;
  return hashSessionToken(rawToken);
}

async function getAuthenticatedUser(db: DbClient, request: Request): Promise<UserRow | null> {
  const tokenHash = getSessionTokenHash(request);
  if (!tokenHash) return null;

  const row = await db.queryOne<UserRow & { session_expires_at: string }>(
    `SELECT u.*, s.expires_at as session_expires_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`,
    [tokenHash],
  );

  if (!row) return null;
  if (Number(row.is_suspended) === 1) {
    await db.execute("DELETE FROM sessions WHERE token_hash = ?", [tokenHash]);
    return null;
  }
  if (new Date(row.session_expires_at).getTime() <= Date.now()) {
    await db.execute("DELETE FROM sessions WHERE token_hash = ?", [tokenHash]);
    return null;
  }
  return row;
}

async function requireUser(db: DbClient, request: Request): Promise<UserRow> {
  const user = await getAuthenticatedUser(db, request);
  if (!user) {
    throw new HttpError(401, "Please sign in to continue.");
  }
  return user;
}

async function requireAdmin(db: DbClient, request: Request): Promise<UserRow> {
  const user = await requireUser(db, request);
  if (Number(user.is_admin) !== 1) {
    throw new HttpError(403, "Admin access required.");
  }
  return user;
}

function toRelationshipState(conn: ConnectionRow | undefined, viewerId: string): RelationshipState {
  if (!conn) return { status: "none" };
  if (conn.status === "accepted") {
    return { status: "accepted", connectionId: conn.id };
  }
  if (conn.requester_id === viewerId) {
    return { status: "outgoing_pending", connectionId: conn.id };
  }
  return { status: "incoming_pending", connectionId: conn.id };
}

function sanitizeInterests(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of input) {
    if (typeof item !== "string") continue;
    const cleaned = item.trim().slice(0, 32);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= 10) break;
  }
  return out;
}

function normalizeWebsite(raw: string): string {
  if (!raw) return "";
  if (/^(javascript|data|vbscript):/i.test(raw)) {
    throw new HttpError(400, "Website must be a valid http(s) URL.");
  }
  const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new HttpError(400, "Website must be a valid http(s) URL.");
    }
    return parsed.toString();
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, "Website must be a valid http(s) URL.");
  }
}

export interface ApiHandlerOptions {
  dbPath?: string;
  tursoUrl?: string;
  tursoAuthToken?: string;
  disableRateLimit?: boolean;
  seedDemo?: boolean;
  trustProxy?: boolean;
}

export function createApiHandler(options: ApiHandlerOptions = {}) {
  const seedDemo = options.seedDemo ?? process.env.NODE_ENV !== "production";
  const trustProxy = options.trustProxy ?? process.env.VERCEL === "1";
  const rateLimiter = options.disableRateLimit ? null : new RateLimiter();

  let dbPromise: Promise<DbClient> | null = null;
  function getDb(): Promise<DbClient> {
    if (!dbPromise) {
      dbPromise = createDatabase({
        dbPath: options.dbPath,
        tursoUrl: options.tursoUrl,
        tursoAuthToken: options.tursoAuthToken,
        seedDemo,
      });
    }
    return dbPromise;
  }

  async function handle(request: Request, remoteIp?: string): Promise<Response> {
    try {
      verifySameOrigin(request, trustProxy);
      const db = await getDb();
      const url = new URL(request.url);
      const rewrittenPath = url.searchParams.get("__path");
      const pathname =
        rewrittenPath && rewrittenPath.startsWith("/api/") ? rewrittenPath : url.pathname;
      const method = request.method;
      const isSecure = isSecureRequest(request.headers, request.url);

      if (method === "GET" && pathname === "/api/health") {
        try {
          await db.queryOne("SELECT 1 as ok");
          return jsonResponse(200, { ok: true, service: "kinship" });
        } catch {
          return jsonResponse(503, { ok: false, service: "kinship" });
        }
      }

      // --- Auth Routes ---
      if (method === "GET" && pathname === "/api/auth/me") {
        const user = await getAuthenticatedUser(db, request);
        return jsonResponse(200, {
          user: user ? toSelfProfile(user) : null,
          demoEnabled: seedDemo,
        });
      }

      if (method === "POST" && pathname === "/api/auth/register") {
        if (
          rateLimiter &&
          !rateLimiter.check(
            `register:${getClientKey(request, trustProxy, remoteIp)}`,
            10,
            15 * 60_000,
          )
        ) {
          throw new HttpError(429, "Too many registration attempts. Please try again shortly.");
        }
        const body = await readJsonBody(request);
        const displayName = asTrimmedString(body.displayName, 60);
        const handle = asTrimmedString(body.handle, 30).toLowerCase().replace(/^@/, "");
        const email = asTrimmedString(body.email, 120).toLowerCase();
        const password = typeof body.password === "string" ? body.password : "";
        const headline = asTrimmedString(body.headline, 100);
        const location = asTrimmedString(body.location, 80);

        if (displayName.length < 2) {
          throw new HttpError(400, "Display name must be at least 2 characters.");
        }
        if (!HANDLE_RE.test(handle)) {
          throw new HttpError(
            400,
            "Handle must be 2–30 characters using lowercase letters, numbers, underscores, or hyphens.",
          );
        }
        if (!EMAIL_RE.test(email)) {
          throw new HttpError(400, "Please enter a valid email address.");
        }
        if (password.length < 8 || password.length > MAX_PASSWORD_LEN) {
          throw new HttpError(400, "Password must be between 8 and 128 characters.");
        }

        const existing = await db.queryOne<{ id: string; handle: string; email: string }>(
          "SELECT id, handle, email FROM users WHERE handle = ? OR email = ?",
          [handle, email],
        );

        if (existing) {
          if (existing.handle === handle) {
            throw new HttpError(409, "That @handle is already taken.");
          }
          throw new HttpError(409, "An account with that email already exists.");
        }

        const userId = crypto.randomUUID();
        const now = new Date().toISOString();
        const passwordHash = hashPassword(password);
        const inviteCode = generateInviteCode();
        const anonCode = await generateAnonCode(db);
        const avatarColor = AVATAR_PALETTE[crypto.randomInt(0, AVATAR_PALETTE.length)];
        const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
        const isAdmin = adminEmail && email === adminEmail ? 1 : 0;
        const discoverable = isAdmin ? 0 : 1;

        await db.execute(
          `INSERT INTO users (
            id, handle, anon_code, email, password_hash, display_name, headline, bio, location,
            interests, contact_email, contact_website, contact_note, discoverable,
            share_contact, is_admin, is_suspended, invite_code, avatar_color, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, '[]', ?, '', '', ?, 1, ?, 0, ?, ?, ?)`,
          [
            userId,
            handle,
            anonCode,
            email,
            passwordHash,
            displayName,
            headline,
            location,
            email,
            discoverable,
            isAdmin,
            inviteCode,
            avatarColor,
            now,
          ],
        );

        const token = generateSessionToken();
        await db.execute(
          "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
          [hashSessionToken(token), userId, sessionExpiryIso(), now],
        );

        const created = (await db.queryOne<UserRow>(
          "SELECT * FROM users WHERE id = ?",
          [userId],
        ))!;
        return jsonResponse(
          201,
          { user: toSelfProfile(created) },
          { "Set-Cookie": buildSessionCookie(token, isSecure) },
        );
      }

      if (method === "POST" && pathname === "/api/auth/login") {
        if (
          rateLimiter &&
          !rateLimiter.check(
            `login:${getClientKey(request, trustProxy, remoteIp)}`,
            20,
            5 * 60_000,
          )
        ) {
          throw new HttpError(429, "Too many sign-in attempts. Please wait a few minutes.");
        }
        const body = await readJsonBody(request);
        const identifier = asTrimmedString(body.identifier, 120).toLowerCase().replace(/^@/, "");
        const password = typeof body.password === "string" ? body.password : "";

        if (!identifier || !password || password.length > MAX_PASSWORD_LEN) {
          throw new HttpError(400, "Please enter your email or handle and password.");
        }

        const user = await db.queryOne<UserRow>(
          "SELECT * FROM users WHERE email = ? OR handle = ?",
          [identifier, identifier],
        );

        if (!user || !verifyPassword(password, user.password_hash)) {
          throw new HttpError(401, "Invalid email/handle or password.");
        }
        if (Number(user.is_suspended) === 1) {
          throw new HttpError(403, "This account has been suspended.");
        }

        const now = new Date().toISOString();
        await db.execute("DELETE FROM sessions WHERE expires_at <= ?", [now]);
        const token = generateSessionToken();
        await db.execute(
          "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
          [hashSessionToken(token), user.id, sessionExpiryIso(), now],
        );

        return jsonResponse(
          200,
          { user: toSelfProfile(user) },
          { "Set-Cookie": buildSessionCookie(token, isSecure) },
        );
      }

      if (method === "POST" && pathname === "/api/auth/logout") {
        const tokenHash = getSessionTokenHash(request);
        if (tokenHash) {
          await db.execute("DELETE FROM sessions WHERE token_hash = ?", [tokenHash]);
        }
        return jsonResponse(
          200,
          { ok: true },
          { "Set-Cookie": clearSessionCookie(isSecure) },
        );
      }

      if (method === "PATCH" && pathname === "/api/auth/profile") {
        const user = await requireUser(db, request);
        const body = await readJsonBody(request);

        const displayName =
          body.displayName !== undefined
            ? asTrimmedString(body.displayName, 60)
            : user.display_name;
        if (displayName.length < 2) {
          throw new HttpError(400, "Display name must be at least 2 characters.");
        }

        const headline =
          body.headline !== undefined ? asTrimmedString(body.headline, 100) : user.headline;
        const bio = body.bio !== undefined ? asTrimmedString(body.bio, 500) : user.bio;
        const location =
          body.location !== undefined ? asTrimmedString(body.location, 80) : user.location;
        const interests =
          body.interests !== undefined
            ? JSON.stringify(sanitizeInterests(body.interests))
            : user.interests;
        const contactEmail =
          body.contactEmail !== undefined
            ? asTrimmedString(body.contactEmail, 120)
            : user.contact_email;
        if (contactEmail && !EMAIL_RE.test(contactEmail)) {
          throw new HttpError(400, "Shared email must be a valid email address.");
        }
        const contactWebsite =
          body.contactWebsite !== undefined
            ? normalizeWebsite(asTrimmedString(body.contactWebsite, 200))
            : user.contact_website;
        const contactNote =
          body.contactNote !== undefined
            ? asTrimmedString(body.contactNote, 200)
            : user.contact_note;
        const discoverable =
          typeof body.discoverable === "boolean"
            ? body.discoverable
              ? 1
              : 0
            : user.discoverable;
        const shareContact =
          typeof body.shareContact === "boolean"
            ? body.shareContact
              ? 1
              : 0
            : user.share_contact;
        const avatarColor =
          typeof body.avatarColor === "string" && /^#[0-9a-fA-F]{6}$/.test(body.avatarColor)
            ? body.avatarColor
            : user.avatar_color;

        await db.execute(
          `UPDATE users SET
            display_name = ?,
            headline = ?,
            bio = ?,
            location = ?,
            interests = ?,
            contact_email = ?,
            contact_website = ?,
            contact_note = ?,
            discoverable = ?,
            share_contact = ?,
            avatar_color = ?
          WHERE id = ?`,
          [
            displayName,
            headline,
            bio,
            location,
            interests,
            contactEmail,
            contactWebsite,
            contactNote,
            discoverable,
            shareContact,
            avatarColor,
            user.id,
          ],
        );

        const updated = (await db.queryOne<UserRow>(
          "SELECT * FROM users WHERE id = ?",
          [user.id],
        ))!;
        return jsonResponse(200, { user: toSelfProfile(updated) });
      }

      if (method === "POST" && pathname === "/api/auth/invite-code/rotate") {
        const user = await requireUser(db, request);
        const code = generateInviteCode();
        await db.execute("UPDATE users SET invite_code = ? WHERE id = ?", [code, user.id]);
        return jsonResponse(200, { inviteCode: code });
      }

      if (method === "POST" && pathname === "/api/auth/password") {
        const user = await requireUser(db, request);
        if (rateLimiter && !rateLimiter.check(`pw:${user.id}`, 10, 15 * 60_000)) {
          throw new HttpError(429, "Too many password attempts. Please wait a few minutes.");
        }
        const body = await readJsonBody(request);
        const currentPassword =
          typeof body.currentPassword === "string" ? body.currentPassword : "";
        const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";

        if (
          !currentPassword ||
          currentPassword.length > MAX_PASSWORD_LEN ||
          !verifyPassword(currentPassword, user.password_hash)
        ) {
          throw new HttpError(400, "Current password is incorrect.");
        }
        if (newPassword.length < 8 || newPassword.length > MAX_PASSWORD_LEN) {
          throw new HttpError(400, "New password must be between 8 and 128 characters.");
        }
        await db.execute("UPDATE users SET password_hash = ? WHERE id = ?", [
          hashPassword(newPassword),
          user.id,
        ]);
        const currentTokenHash = getSessionTokenHash(request);
        if (currentTokenHash) {
          await db.execute(
            "DELETE FROM sessions WHERE user_id = ? AND token_hash != ?",
            [user.id, currentTokenHash],
          );
        } else {
          await db.execute("DELETE FROM sessions WHERE user_id = ?", [user.id]);
        }
        return jsonResponse(200, { ok: true });
      }

      // --- Invite lookup ---
      const inviteMatch = pathname.match(/^\/api\/invite\/([A-Za-z0-9_-]+)$/);
      if (method === "GET" && inviteMatch) {
        const code = inviteMatch[1];
        const target = await db.queryOne<UserRow>(
          "SELECT * FROM users WHERE invite_code = ?",
          [code],
        );

        if (!target || Number(target.is_suspended) === 1) {
          throw new HttpError(404, "This invite link is no longer active.");
        }

        const viewer = await getAuthenticatedUser(db, request);
        if (viewer && viewer.id === target.id) {
          return jsonResponse(200, {
            person: toRevealedProfile(target),
            isSelf: true,
            relationship: { status: "none" } as RelationshipState,
          });
        }

        const conn = viewer ? await getConnectionBetween(db, viewer.id, target.id) : undefined;
        const revealed = isConnectionMutuallyRevealed(conn);
        return jsonResponse(200, {
          person: revealed ? toRevealedProfile(target) : toMaskedProfile(target),
          isSelf: false,
          relationship: viewer ? toRelationshipState(conn, viewer.id) : null,
        });
      }

      // --- Discover people (anonymous until mutual reveal) ---
      if (method === "GET" && pathname === "/api/people") {
        const user = await requireUser(db, request);
        const rawQuery = (url.searchParams.get("q") ?? "").trim().toLowerCase();

        const candidates = await db.queryAll<UserRow>(
          "SELECT * FROM users WHERE id != ? AND discoverable = 1 AND is_suspended = 0 AND is_admin = 0 ORDER BY created_at DESC LIMIT 60",
          [user.id],
        );

        const results = [];
        for (const candidate of candidates) {
          const conn = await getConnectionBetween(db, user.id, candidate.id);
          const revealed = isConnectionMutuallyRevealed(conn);
          const profile = revealed ? toRevealedProfile(candidate) : toMaskedProfile(candidate);

          if (rawQuery) {
            const cleanQuery = rawQuery.replace(/^@/, "");
            const anonMatch = profile.anonLabel.toLowerCase().includes(cleanQuery);
            const revealedMatch =
              revealed &&
              (profile.displayName.toLowerCase().includes(cleanQuery) ||
                (profile.handle ?? "").toLowerCase().includes(cleanQuery) ||
                profile.headline.toLowerCase().includes(cleanQuery) ||
                profile.location.toLowerCase().includes(cleanQuery));
            if (!anonMatch && !revealedMatch) continue;
          }

          results.push({
            person: profile,
            relationship: toRelationshipState(conn, user.id),
          });
        }

        return jsonResponse(200, { people: results });
      }

      // --- Connections & Requests ---
      if (method === "GET" && pathname === "/api/connections") {
        const user = await requireUser(db, request);
        const rows = await db.queryAll<ConnectionRow>(
          `SELECT * FROM connections
           WHERE requester_id = ? OR recipient_id = ?
           ORDER BY COALESCE(accepted_at, created_at) DESC`,
          [user.id, user.id],
        );

        const accepted = [];
        const incoming = [];
        const outgoing = [];

        for (const conn of rows) {
          const otherId = conn.requester_id === user.id ? conn.recipient_id : conn.requester_id;
          const otherUser = await db.queryOne<UserRow>(
            "SELECT * FROM users WHERE id = ?",
            [otherId],
          );
          if (!otherUser) continue;

          if (conn.status === "accepted") {
            const revealState = toRevealState(conn, user.id);
            const noteRow = await getNoteFor(db, user.id, otherUser.id);
            const lastMsg = await getLastMessageForConnection(db, conn.id);
            const unreadCount = await getUnreadCountForConnection(db, conn.id, user.id);

            accepted.push({
              connectionId: conn.id,
              connectedAt: conn.accepted_at ?? conn.created_at,
              helloNote: conn.hello_note,
              initiatedByMe: conn.requester_id === user.id,
              revealState,
              person: revealState.bothRevealed
                ? toRevealedProfile(otherUser)
                : toMaskedProfile(otherUser),
              contact: revealState.bothRevealed ? toContactDetails(otherUser) : null,
              privateNote: noteRow
                ? {
                    note: noteRow.note,
                    tags: parseJsonStringArray(noteRow.tags),
                    updatedAt: noteRow.updated_at,
                  }
                : null,
              lastMessage: lastMsg
                ? {
                    id: lastMsg.id,
                    senderId: lastMsg.sender_id,
                    body: lastMsg.body,
                    createdAt: lastMsg.created_at,
                  }
                : null,
              unreadCount,
            });
          } else if (conn.recipient_id === user.id) {
            incoming.push({
              connectionId: conn.id,
              createdAt: conn.created_at,
              helloNote: conn.hello_note,
              person: toMaskedProfile(otherUser),
            });
          } else {
            outgoing.push({
              connectionId: conn.id,
              createdAt: conn.created_at,
              helloNote: conn.hello_note,
              person: toMaskedProfile(otherUser),
            });
          }
        }

        return jsonResponse(200, { accepted, incoming, outgoing });
      }

      if (method === "POST" && pathname === "/api/connections/request") {
        const user = await requireUser(db, request);
        if (rateLimiter && !rateLimiter.check(`connreq:${user.id}`, 30, 10 * 60_000)) {
          throw new HttpError(429, "You're sending requests too quickly. Please pause for a bit.");
        }
        const body = await readJsonBody(request);
        const targetUserId = asTrimmedString(body.targetUserId, 80);
        const inviteCode = asTrimmedString(body.inviteCode, 80);
        const helloNote = asTrimmedString(body.helloNote, 280);

        let target: UserRow | undefined;
        if (inviteCode) {
          target = await db.queryOne<UserRow>(
            "SELECT * FROM users WHERE invite_code = ?",
            [inviteCode],
          );
        } else if (targetUserId && UUID_RE.test(targetUserId)) {
          target = await db.queryOne<UserRow>(
            "SELECT * FROM users WHERE id = ?",
            [targetUserId],
          );
        }

        if (!target || Number(target.is_suspended) === 1) {
          throw new HttpError(404, "Person not found.");
        }
        if (target.id === user.id) {
          throw new HttpError(400, "You cannot send a connection request to yourself.");
        }

        const existing = await getConnectionBetween(db, user.id, target.id);
        if (existing) {
          if (existing.status === "accepted") {
            throw new HttpError(409, "You are already connected with this person.");
          }
          if (existing.requester_id === user.id) {
            throw new HttpError(409, "You already sent a request to this person.");
          }
          throw new HttpError(
            409,
            "This person already sent you a request — check your Incoming Requests tab.",
          );
        }

        const connectionId = crypto.randomUUID();
        const now = new Date().toISOString();
        await db.execute(
          `INSERT INTO connections (id, requester_id, recipient_id, pair_key, status, hello_note, created_at, accepted_at)
           VALUES (?, ?, ?, ?, 'pending', ?, ?, NULL)`,
          [connectionId, user.id, target.id, makePairKey(user.id, target.id), helloNote, now],
        );

        return jsonResponse(201, { connectionId, status: "pending" });
      }

      const acceptMatch = pathname.match(/^\/api\/connections\/([^/]+)\/accept$/);
      if (method === "POST" && acceptMatch) {
        const user = await requireUser(db, request);
        const connectionId = acceptMatch[1];

        const conn = await db.queryOne<ConnectionRow>(
          "SELECT * FROM connections WHERE id = ?",
          [connectionId],
        );

        if (!conn || (conn.requester_id !== user.id && conn.recipient_id !== user.id)) {
          throw new HttpError(404, "Connection request not found.");
        }
        if (conn.recipient_id !== user.id) {
          throw new HttpError(403, "Only the recipient can accept a connection request.");
        }
        if (conn.status === "accepted") {
          return jsonResponse(200, { connectionId: conn.id, status: "accepted" });
        }

        const now = new Date().toISOString();
        await db.execute(
          "UPDATE connections SET status = 'accepted', accepted_at = ? WHERE id = ?",
          [now, conn.id],
        );

        return jsonResponse(200, { connectionId: conn.id, status: "accepted", acceptedAt: now });
      }

      const revealMatch = pathname.match(/^\/api\/connections\/([^/]+)\/reveal$/);
      if (revealMatch && (method === "POST" || method === "DELETE")) {
        const user = await requireUser(db, request);
        const connectionId = revealMatch[1];

        const conn = await db.queryOne<ConnectionRow>(
          "SELECT * FROM connections WHERE id = ?",
          [connectionId],
        );

        if (!conn || (conn.requester_id !== user.id && conn.recipient_id !== user.id)) {
          throw new HttpError(404, "Connection not found.");
        }
        if (conn.status !== "accepted") {
          throw new HttpError(400, "Accept the connection before revealing identities.");
        }

        const isRequester = conn.requester_id === user.id;

        if (method === "DELETE") {
          if (Number(conn.requester_revealed) === 1 && Number(conn.recipient_revealed) === 1) {
            throw new HttpError(409, "Both profiles are already unlocked.");
          }
          const sql = isRequester
            ? "UPDATE connections SET requester_revealed = 0 WHERE id = ?"
            : "UPDATE connections SET recipient_revealed = 0 WHERE id = ?";
          await db.execute(sql, [conn.id]);
          const updated = (await db.queryOne<ConnectionRow>(
            "SELECT * FROM connections WHERE id = ?",
            [conn.id],
          ))!;
          return jsonResponse(200, { revealState: toRevealState(updated, user.id) });
        }

        const sql = isRequester
          ? "UPDATE connections SET requester_revealed = 1 WHERE id = ?"
          : "UPDATE connections SET recipient_revealed = 1 WHERE id = ?";
        await db.execute(sql, [conn.id]);

        const afterSelf = (await db.queryOne<ConnectionRow>(
          "SELECT * FROM connections WHERE id = ?",
          [conn.id],
        ))!;

        if (
          Number(afterSelf.requester_revealed) === 1 &&
          Number(afterSelf.recipient_revealed) === 1 &&
          !afterSelf.revealed_at
        ) {
          await db.execute("UPDATE connections SET revealed_at = ? WHERE id = ?", [
            new Date().toISOString(),
            conn.id,
          ]);
        }

        const finalConn = (await db.queryOne<ConnectionRow>(
          "SELECT * FROM connections WHERE id = ?",
          [conn.id],
        ))!;

        return jsonResponse(200, { revealState: toRevealState(finalConn, user.id) });
      }

      const noteMatch = pathname.match(/^\/api\/connections\/([^/]+)\/note$/);
      if (method === "PUT" && noteMatch) {
        const user = await requireUser(db, request);
        const connectionId = noteMatch[1];

        const conn = await db.queryOne<ConnectionRow>(
          "SELECT * FROM connections WHERE id = ?",
          [connectionId],
        );

        if (!conn || (conn.requester_id !== user.id && conn.recipient_id !== user.id)) {
          throw new HttpError(404, "Connection not found.");
        }
        if (conn.status !== "accepted") {
          throw new HttpError(400, "Private notes can only be saved for accepted connections.");
        }

        const targetId = conn.requester_id === user.id ? conn.recipient_id : conn.requester_id;
        const body = await readJsonBody(request);
        const note = asTrimmedString(body.note, 1000);
        const tags = sanitizeInterests(body.tags);
        const now = new Date().toISOString();

        await db.execute(
          `INSERT INTO connection_notes (owner_id, target_id, note, tags, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(owner_id, target_id) DO UPDATE SET
             note = excluded.note,
             tags = excluded.tags,
             updated_at = excluded.updated_at`,
          [user.id, targetId, note, JSON.stringify(tags), now],
        );

        return jsonResponse(200, { note, tags, updatedAt: now });
      }

      const messagesMatch = pathname.match(/^\/api\/connections\/([^/]+)\/messages$/);
      if (messagesMatch && (method === "GET" || method === "POST")) {
        const user = await requireUser(db, request);
        const connectionId = messagesMatch[1];

        const conn = await db.queryOne<ConnectionRow>(
          "SELECT * FROM connections WHERE id = ?",
          [connectionId],
        );

        if (!conn || (conn.requester_id !== user.id && conn.recipient_id !== user.id)) {
          throw new HttpError(404, "Thread not found.");
        }
        if (conn.status !== "accepted") {
          throw new HttpError(403, "Threads are only open between accepted connections.");
        }

        if (method === "GET") {
          const now = new Date().toISOString();
          await db.execute(
            "UPDATE messages SET read_at = ? WHERE connection_id = ? AND sender_id != ? AND read_at IS NULL",
            [now, conn.id, user.id],
          );

          const rows = await db.queryAll<MessageRow>(
            "SELECT * FROM messages WHERE connection_id = ? ORDER BY created_at ASC",
            [conn.id],
          );

          return jsonResponse(200, {
            messages: rows.map((m) => ({
              id: m.id,
              connectionId: m.connection_id,
              senderId: m.sender_id,
              body: m.body,
              createdAt: m.created_at,
              readAt: m.read_at,
            })),
          });
        }

        const body = await readJsonBody(request);
        const messageText = asTrimmedString(body.body, 2000);
        if (!messageText) {
          throw new HttpError(400, "Message cannot be empty.");
        }

        const msgId = crypto.randomUUID();
        const now = new Date().toISOString();
        await db.execute(
          "INSERT INTO messages (id, connection_id, sender_id, body, created_at, read_at) VALUES (?, ?, ?, ?, ?, NULL)",
          [msgId, conn.id, user.id, messageText, now],
        );

        return jsonResponse(201, {
          message: {
            id: msgId,
            connectionId: conn.id,
            senderId: user.id,
            body: messageText,
            createdAt: now,
            readAt: null,
          },
        });
      }

      const connMatch = pathname.match(/^\/api\/connections\/([^/]+)$/);
      if (method === "DELETE" && connMatch) {
        const user = await requireUser(db, request);
        const connectionId = connMatch[1];

        const conn = await db.queryOne<ConnectionRow>(
          "SELECT * FROM connections WHERE id = ?",
          [connectionId],
        );

        if (!conn || (conn.requester_id !== user.id && conn.recipient_id !== user.id)) {
          throw new HttpError(404, "Connection not found.");
        }

        await db.execute(
          "DELETE FROM connection_notes WHERE (owner_id = ? AND target_id = ?) OR (owner_id = ? AND target_id = ?)",
          [conn.requester_id, conn.recipient_id, conn.recipient_id, conn.requester_id],
        );
        await db.execute("DELETE FROM connections WHERE id = ?", [conn.id]);
        return jsonResponse(200, { ok: true });
      }

      // --- Admin Routes (aggregate stats + account moderation; never reads chats/notes) ---
      if (method === "GET" && pathname === "/api/admin/overview") {
        await requireAdmin(db, request);
        const now = new Date().toISOString();

        const userStats = await db.queryOne<{
          total: number;
          suspended: number;
          admins: number;
        }>(
          `SELECT
             COUNT(*) as total,
             SUM(CASE WHEN is_suspended = 1 THEN 1 ELSE 0 END) as suspended,
             SUM(CASE WHEN is_admin = 1 THEN 1 ELSE 0 END) as admins
           FROM users`,
        );

        const sessionStats = await db.queryOne<{ count: number }>(
          "SELECT COUNT(*) as count FROM sessions WHERE expires_at > ?",
          [now],
        );

        const connStats = await db.queryOne<{
          total: number;
          accepted: number;
          pending: number;
          revealed: number;
        }>(
          `SELECT
             COUNT(*) as total,
             SUM(CASE WHEN status = 'accepted' THEN 1 ELSE 0 END) as accepted,
             SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending,
             SUM(CASE WHEN status = 'accepted' AND requester_revealed = 1 AND recipient_revealed = 1 THEN 1 ELSE 0 END) as revealed
           FROM connections`,
        );

        const msgStats = await db.queryOne<{ count: number }>(
          "SELECT COUNT(*) as count FROM messages",
        );

        const users = await db.queryAll<UserRow>(
          "SELECT * FROM users ORDER BY created_at DESC LIMIT 200",
        );

        return jsonResponse(200, {
          stats: {
            totalUsers: Number(userStats?.total ?? 0),
            suspendedUsers: Number(userStats?.suspended ?? 0),
            adminUsers: Number(userStats?.admins ?? 0),
            activeSessions: Number(sessionStats?.count ?? 0),
            totalConnections: Number(connStats?.total ?? 0),
            acceptedConnections: Number(connStats?.accepted ?? 0),
            pendingConnections: Number(connStats?.pending ?? 0),
            revealedConnections: Number(connStats?.revealed ?? 0),
            totalMessages: Number(msgStats?.count ?? 0),
          },
          users: users.map((u) => ({
            id: u.id,
            handle: u.handle,
            anonLabel: u.anon_code,
            displayName: u.display_name,
            email: u.email,
            avatarColor: u.avatar_color,
            discoverable: Boolean(u.discoverable),
            isAdmin: Boolean(u.is_admin),
            isSuspended: Boolean(u.is_suspended),
            createdAt: u.created_at,
          })),
        });
      }

      if (method === "POST" && pathname === "/api/admin/sessions/prune") {
        await requireAdmin(db, request);
        const now = new Date().toISOString();
        const expired = await db.queryOne<{ count: number }>(
          "SELECT COUNT(*) as count FROM sessions WHERE expires_at <= ?",
          [now],
        );
        await db.execute("DELETE FROM sessions WHERE expires_at <= ?", [now]);
        return jsonResponse(200, { pruned: Number(expired?.count ?? 0) });
      }

      const adminUserMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
      if (adminUserMatch && (method === "PATCH" || method === "DELETE")) {
        const admin = await requireAdmin(db, request);
        const targetId = adminUserMatch[1];
        if (!UUID_RE.test(targetId)) {
          throw new HttpError(400, "Invalid user ID.");
        }

        const target = await db.queryOne<UserRow>(
          "SELECT * FROM users WHERE id = ?",
          [targetId],
        );
        if (!target) {
          throw new HttpError(404, "User not found.");
        }

        if (method === "DELETE") {
          if (target.id === admin.id) {
            throw new HttpError(400, "You cannot delete your own admin account.");
          }
          await db.execute("DELETE FROM users WHERE id = ?", [target.id]);
          return jsonResponse(200, { ok: true });
        }

        const body = await readJsonBody(request);
        const nextAdmin =
          typeof body.isAdmin === "boolean"
            ? body.isAdmin
              ? 1
              : 0
            : Number(target.is_admin);
        const nextSuspended =
          typeof body.isSuspended === "boolean"
            ? body.isSuspended
              ? 1
              : 0
            : Number(target.is_suspended);
        const nextDiscoverable =
          typeof body.discoverable === "boolean"
            ? body.discoverable
              ? 1
              : 0
            : Number(target.discoverable);

        if (target.id === admin.id && (nextAdmin === 0 || nextSuspended === 1)) {
          throw new HttpError(400, "You cannot suspend or remove your own admin access.");
        }

        await db.execute(
          "UPDATE users SET is_admin = ?, is_suspended = ?, discoverable = ? WHERE id = ?",
          [nextAdmin, nextSuspended, nextDiscoverable, target.id],
        );

        if (nextSuspended === 1) {
          await db.execute("DELETE FROM sessions WHERE user_id = ?", [target.id]);
        }

        const updated = (await db.queryOne<UserRow>(
          "SELECT * FROM users WHERE id = ?",
          [target.id],
        ))!;

        return jsonResponse(200, {
          user: {
            id: updated.id,
            handle: updated.handle,
            anonLabel: updated.anon_code,
            displayName: updated.display_name,
            email: updated.email,
            avatarColor: updated.avatar_color,
            discoverable: Boolean(updated.discoverable),
            isAdmin: Boolean(updated.is_admin),
            isSuspended: Boolean(updated.is_suspended),
            createdAt: updated.created_at,
          },
        });
      }

      throw new HttpError(404, "Endpoint not found.");
    } catch (err) {
      if (err instanceof HttpError) {
        return jsonResponse(err.status, { error: err.message });
      }
      console.error("[kinship-api] Unexpected error:", err);
      return jsonResponse(500, { error: "Something went wrong on our side." });
    }
  }

  return {
    handle,
    async close(): Promise<void> {
      if (dbPromise) {
        const db = await dbPromise;
        db.close();
      }
    },
  };
}
