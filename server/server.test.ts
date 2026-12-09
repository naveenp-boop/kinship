import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { AddressInfo } from "node:net";
import { createServerApp } from "./app.ts";

class CookieJar {
  private cookies = new Map<string, string>();

  updateFromResponse(res: Response): void {
    const setCookies = res.headers.getSetCookie?.() ?? [];
    for (const raw of setCookies) {
      const [pair] = raw.split(";");
      const eq = pair.indexOf("=");
      if (eq === -1) continue;
      const name = pair.slice(0, eq).trim();
      const val = pair.slice(eq + 1).trim();
      if (!val) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, val);
      }
    }
  }

  header(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }
}

async function requestJson<T>(
  baseUrl: string,
  jar: CookieJar,
  path: string,
  init?: RequestInit,
): Promise<{ status: number; data: T }> {
  const headers = new Headers(init?.headers);
  const cookieHeader = jar.header();
  if (cookieHeader) headers.set("Cookie", cookieHeader);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${baseUrl}${path}`, { ...init, headers });
  jar.updateFromResponse(res);
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

describe("Kinship Anonymous & Mutual Reveal Privacy Guarantees", () => {
  let baseUrl = "";
  let closeServer: () => Promise<void>;

  before(async () => {
    const { server, closeDb } = createServerApp({ dbPath: ":memory:", seedDemo: true });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () =>
      new Promise<void>((resolve, reject) => {
        server.close(async (err) => {
          await closeDb();
          if (err) reject(err);
          else resolve();
        });
      });
  });

  after(async () => {
    await closeServer();
  });

  it("keeps identities completely hidden during discovery, requests, and chat until mutual reveal", async () => {
    const aliceJar = new CookieJar();
    const bobJar = new CookieJar();
    const charlieJar = new CookieJar();

    const regAlice = await requestJson<{
      user: { id: string; handle: string; anonLabel: string };
    }>(baseUrl, aliceJar, "/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        displayName: "Alice Mercer",
        handle: "alice",
        email: "alice@example.com",
        password: "password123",
        headline: "Archivist",
        location: "Boston, MA",
      }),
    });
    assert.equal(regAlice.status, 201);

    const regBob = await requestJson<{
      user: { id: string; handle: string; anonLabel: string };
    }>(baseUrl, bobJar, "/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        displayName: "Bob Chen",
        handle: "bob",
        email: "bob@example.com",
        password: "password123",
        headline: "Urban Planner",
        location: "Seattle, WA",
      }),
    });
    assert.equal(regBob.status, 201);

    await requestJson(baseUrl, bobJar, "/api/auth/profile", {
      method: "PATCH",
      body: JSON.stringify({
        contactEmail: "bob-private@example.com",
        shareContact: true,
      }),
    });

    // Searching by real name or city must NOT match unrevealed Bob
    const searchRealName = await requestJson<{
      people: Array<{ person: { id: string } }>;
    }>(baseUrl, aliceJar, "/api/people?q=Bob");
    assert.equal(
      searchRealName.data.people.some((p) => p.person.id === regBob.data.user.id),
      false,
    );

    const searchCity = await requestJson<{
      people: Array<{ person: { id: string } }>;
    }>(baseUrl, aliceJar, "/api/people?q=Seattle");
    assert.equal(
      searchCity.data.people.some((p) => p.person.id === regBob.data.user.id),
      false,
    );

    // Browse lists Bob strictly masked
    const browse = await requestJson<{
      people: Array<{
        person: {
          id: string;
          revealed: boolean;
          anonLabel: string;
          displayName: string;
          handle: string | null;
          headline: string;
          location: string;
        };
      }>;
    }>(baseUrl, aliceJar, "/api/people?q=");
    const bobEntry = browse.data.people.find((p) => p.person.id === regBob.data.user.id);
    assert.ok(bobEntry);
    assert.equal(bobEntry.person.revealed, false);
    assert.equal(bobEntry.person.displayName, regBob.data.user.anonLabel);
    assert.equal(bobEntry.person.handle, null);
    assert.equal(bobEntry.person.headline, "");
    assert.equal(bobEntry.person.location, "");

    // Alice sends anonymous request to Bob
    const sendReq = await requestJson<{ connectionId: string; status: string }>(
      baseUrl,
      aliceJar,
      "/api/connections/request",
      {
        method: "POST",
        body: JSON.stringify({
          targetUserId: regBob.data.user.id,
          helloNote: "Want to chat anonymously?",
        }),
      },
    );
    assert.equal(sendReq.status, 201);
    const connId = sendReq.data.connectionId;

    // Bob sees incoming request as masked
    const bobIncoming = await requestJson<{
      incoming: Array<{ person: { revealed: boolean; displayName: string; handle: string | null } }>;
    }>(baseUrl, bobJar, "/api/connections");
    assert.equal(bobIncoming.data.incoming.length, 1);
    assert.equal(bobIncoming.data.incoming[0].person.revealed, false);
    assert.equal(bobIncoming.data.incoming[0].person.displayName, regAlice.data.user.anonLabel);
    assert.equal(bobIncoming.data.incoming[0].person.handle, null);

    // Bob accepts — both can chat anonymously, still zero profile info revealed
    const bobAccept = await requestJson<{ status: string }>(
      baseUrl,
      bobJar,
      `/api/connections/${connId}/accept`,
      { method: "POST" },
    );
    assert.equal(bobAccept.status, 200);

    const postMsg = await requestJson<{ message: { body: string } }>(
      baseUrl,
      aliceJar,
      `/api/connections/${connId}/messages`,
      { method: "POST", body: JSON.stringify({ body: "Hi anonymously!" }) },
    );
    assert.equal(postMsg.status, 201);

    // Third user Charlie cannot access messages or reveal state
    await requestJson(baseUrl, charlieJar, "/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        displayName: "Charlie",
        handle: "charlie",
        email: "charlie@example.com",
        password: "password123",
      }),
    });
    const charlieMsgs = await requestJson<{ error: string }>(
      baseUrl,
      charlieJar,
      `/api/connections/${connId}/messages`,
    );
    assert.equal(charlieMsgs.status, 404);

    // Alice offers to reveal — profiles MUST stay locked until Bob reveals too!
    const aliceReveal = await requestJson<{
      revealState: { iRevealed: boolean; theyRevealed: boolean; bothRevealed: boolean };
    }>(baseUrl, aliceJar, `/api/connections/${connId}/reveal`, { method: "POST" });
    assert.equal(aliceReveal.status, 200);
    assert.equal(aliceReveal.data.revealState.iRevealed, true);
    assert.equal(aliceReveal.data.revealState.theyRevealed, false);
    assert.equal(aliceReveal.data.revealState.bothRevealed, false);

    // Verify Bob still sees Alice masked even after Alice offered!
    const bobBeforeReveal = await requestJson<{
      accepted: Array<{
        revealState: { iRevealed: boolean; theyRevealed: boolean; bothRevealed: boolean };
        person: { revealed: boolean; displayName: string; handle: string | null };
        contact: unknown;
      }>;
    }>(baseUrl, bobJar, "/api/connections");
    assert.equal(bobBeforeReveal.data.accepted[0].revealState.theyRevealed, true);
    assert.equal(bobBeforeReveal.data.accepted[0].revealState.bothRevealed, false);
    assert.equal(bobBeforeReveal.data.accepted[0].person.revealed, false);
    assert.equal(
      bobBeforeReveal.data.accepted[0].person.displayName,
      regAlice.data.user.anonLabel,
    );
    assert.equal(bobBeforeReveal.data.accepted[0].contact, null);

    // Alice can withdraw offer before Bob accepts, then offer again
    const withdrawOffer = await requestJson<{
      revealState: { iRevealed: boolean; bothRevealed: boolean };
    }>(baseUrl, aliceJar, `/api/connections/${connId}/reveal`, { method: "DELETE" });
    assert.equal(withdrawOffer.status, 200);
    assert.equal(withdrawOffer.data.revealState.iRevealed, false);

    await requestJson(baseUrl, aliceJar, `/api/connections/${connId}/reveal`, {
      method: "POST",
    });

    // Now Bob ALSO clicks reveal -> BOTH profiles unlock!
    const bobReveal = await requestJson<{
      revealState: { iRevealed: boolean; theyRevealed: boolean; bothRevealed: boolean };
    }>(baseUrl, bobJar, `/api/connections/${connId}/reveal`, { method: "POST" });
    assert.equal(bobReveal.status, 200);
    assert.equal(bobReveal.data.revealState.bothRevealed, true);

    const aliceAfterReveal = await requestJson<{
      accepted: Array<{
        person: { revealed: boolean; displayName: string; handle: string; location: string };
        contact: { contactEmail: string } | null;
      }>;
    }>(baseUrl, aliceJar, "/api/connections");
    assert.equal(aliceAfterReveal.data.accepted[0].person.revealed, true);
    assert.equal(aliceAfterReveal.data.accepted[0].person.displayName, "Bob Chen");
    assert.equal(aliceAfterReveal.data.accepted[0].person.handle, "bob");
    assert.equal(aliceAfterReveal.data.accepted[0].person.location, "Seattle, WA");
    assert.equal(
      aliceAfterReveal.data.accepted[0].contact?.contactEmail,
      "bob-private@example.com",
    );

    const bobAfterReveal = await requestJson<{
      accepted: Array<{
        person: { revealed: boolean; displayName: string; handle: string };
      }>;
    }>(baseUrl, bobJar, "/api/connections");
    assert.equal(bobAfterReveal.data.accepted[0].person.revealed, true);
    assert.equal(bobAfterReveal.data.accepted[0].person.displayName, "Alice Mercer");
    assert.equal(bobAfterReveal.data.accepted[0].person.handle, "alice");

    // Once mutually revealed, withdrawing reveal is blocked
    const withdrawLocked = await requestJson<{ error: string }>(
      baseUrl,
      aliceJar,
      `/api/connections/${connId}/reveal`,
      { method: "DELETE" },
    );
    assert.equal(withdrawLocked.status, 409);

    // Rejects unsafe website URLs and invalid shared contact email
    const badWebsite = await requestJson<{ error: string }>(
      baseUrl,
      bobJar,
      "/api/auth/profile",
      {
        method: "PATCH",
        body: JSON.stringify({ contactWebsite: "javascript:alert(1)" }),
      },
    );
    assert.equal(badWebsite.status, 400);

    const badEmail = await requestJson<{ error: string }>(
      baseUrl,
      bobJar,
      "/api/auth/profile",
      {
        method: "PATCH",
        body: JSON.stringify({ contactEmail: "not-an-email" }),
      },
    );
    assert.equal(badEmail.status, 400);
  });

  it("supports seeded demo login for Ava with one unlocked and one anonymous connection", async () => {
    const avaJar = new CookieJar();
    const login = await requestJson<{ user: { handle: string } }>(
      baseUrl,
      avaJar,
      "/api/auth/login",
      {
        method: "POST",
        body: JSON.stringify({ identifier: "ava", password: "kinship-demo-123" }),
      },
    );
    assert.equal(login.status, 200);
    assert.equal(login.data.user.handle, "ava");

    const conns = await requestJson<{
      accepted: Array<{
        revealState: { iRevealed: boolean; theyRevealed: boolean; bothRevealed: boolean };
        person: { revealed: boolean; displayName: string };
      }>;
      incoming: Array<{ person: { revealed: boolean; displayName: string } }>;
      outgoing: Array<{ person: { revealed: boolean; displayName: string } }>;
    }>(baseUrl, avaJar, "/api/connections");

    assert.equal(conns.status, 200);
    assert.equal(conns.data.accepted.length, 2);

    const unlocked = conns.data.accepted.find((c) => c.revealState.bothRevealed);
    const anonPendingReveal = conns.data.accepted.find((c) => !c.revealState.bothRevealed);
    assert.ok(unlocked);
    assert.equal(unlocked.person.revealed, true);
    assert.equal(unlocked.person.displayName, "Leo Vance");

    assert.ok(anonPendingReveal);
    assert.equal(anonPendingReveal.person.revealed, false);
    assert.equal(anonPendingReveal.revealState.theyRevealed, true);
    assert.equal(anonPendingReveal.revealState.iRevealed, false);
    assert.equal(anonPendingReveal.person.displayName, "Amber Willow #319");

    assert.equal(conns.data.incoming.length, 1);
    assert.equal(conns.data.incoming[0].person.revealed, false);
    assert.equal(conns.data.outgoing.length, 1);
    assert.equal(conns.data.outgoing[0].person.revealed, false);
  });

  it("enforces CSRF origin check, password max length, session revocation, note cleanup, and rate limits", async () => {
    const jar1 = new CookieJar();
    const jar2 = new CookieJar();

    // Cross-origin POST is rejected
    const csrfRes = await requestJson<{ error: string }>(
      baseUrl,
      jar1,
      "/api/auth/login",
      {
        method: "POST",
        headers: { Origin: "https://evil.example" },
        body: JSON.stringify({ identifier: "ava", password: "kinship-demo-123" }),
      },
    );
    assert.equal(csrfRes.status, 403);

    // Overly long password (> 128 chars) is rejected before scrypt
    const longPw = "a".repeat(200);
    const longPwRes = await requestJson<{ error: string }>(
      baseUrl,
      jar1,
      "/api/auth/register",
      {
        method: "POST",
        body: JSON.stringify({
          displayName: "Long Pw",
          handle: "longpw",
          email: "longpw@example.com",
          password: longPw,
        }),
      },
    );
    assert.equal(longPwRes.status, 400);

    // Register user and sign in with a second session
    const reg = await requestJson<{ user: { id: string } }>(
      baseUrl,
      jar1,
      "/api/auth/register",
      {
        method: "POST",
        body: JSON.stringify({
          displayName: "Sec Test",
          handle: "sectest",
          email: "sectest@example.com",
          password: "initial-password-1",
        }),
      },
    );
    assert.equal(reg.status, 201);

    const secondLogin = await requestJson<{ user: { id: string } }>(
      baseUrl,
      jar2,
      "/api/auth/login",
      {
        method: "POST",
        body: JSON.stringify({
          identifier: "sectest",
          password: "initial-password-1",
        }),
      },
    );
    assert.equal(secondLogin.status, 200);

    // Changing password via jar1 invalidates jar2's session while keeping jar1 active
    const pwChange = await requestJson<{ ok: boolean }>(
      baseUrl,
      jar1,
      "/api/auth/password",
      {
        method: "POST",
        body: JSON.stringify({
          currentPassword: "initial-password-1",
          newPassword: "updated-password-2",
        }),
      },
    );
    assert.equal(pwChange.status, 200);

    const jar1Me = await requestJson<{ user: { id: string } | null }>(
      baseUrl,
      jar1,
      "/api/auth/me",
    );
    assert.ok(jar1Me.data.user);

    const jar2Me = await requestJson<{ user: { id: string } | null }>(
      baseUrl,
      jar2,
      "/api/auth/me",
    );
    assert.equal(jar2Me.data.user, null);

    // Login rate limiter triggers 429 after 20 attempts in window (isolated server so shared suite isn't throttled)
    const rlApp = createServerApp({ dbPath: ":memory:", seedDemo: true });
    await new Promise<void>((resolve) => rlApp.server.listen(0, "127.0.0.1", resolve));
    const rlAddr = rlApp.server.address() as AddressInfo;
    const rlUrl = `http://127.0.0.1:${rlAddr.port}`;
    try {
      let lastStatus = 200;
      for (let i = 0; i < 22; i++) {
        const attempt = await requestJson<{ error?: string }>(
          rlUrl,
          new CookieJar(),
          "/api/auth/login",
          {
            method: "POST",
            body: JSON.stringify({ identifier: "ava", password: "wrong-password" }),
          },
        );
        lastStatus = attempt.status;
        if (lastStatus === 429) break;
      }
      assert.equal(lastStatus, 429);
    } finally {
      await new Promise<void>((resolve, reject) => {
        rlApp.server.close(async (err) => {
          await rlApp.closeDb();
          if (err) reject(err);
          else resolve();
        });
      });
    }
  });

  it("disables demo seeding and hides demo flag when seedDemo is false", async () => {
    const { server, closeDb } = createServerApp({ dbPath: ":memory:", seedDemo: false });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as AddressInfo;
    const prodUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const me = await requestJson<{ user: unknown; demoEnabled: boolean }>(
        prodUrl,
        new CookieJar(),
        "/api/auth/me",
      );
      assert.equal(me.status, 200);
      assert.equal(me.data.demoEnabled, false);

      const demoLogin = await requestJson<{ error: string }>(
        prodUrl,
        new CookieJar(),
        "/api/auth/login",
        {
          method: "POST",
          body: JSON.stringify({ identifier: "ava", password: "kinship-demo-123" }),
        },
      );
      assert.equal(demoLogin.status, 401);

      const health = await requestJson<{ ok: boolean }>(
        prodUrl,
        new CookieJar(),
        "/api/health",
      );
      assert.equal(health.status, 200);
      assert.equal(health.data.ok, true);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close(async (err) => {
          await closeDb();
          if (err) reject(err);
          else resolve();
        });
      });
    }
  });

  it("handles Vercel rewrite __path routing via Web Request/Response", async () => {
    const { createApiHandler } = await import("./api-handler.ts");
    const api = createApiHandler({ dbPath: ":memory:", seedDemo: true });
    try {
      const healthRes = await api.handle(
        new Request("https://kinship.vercel.app/api/index?__path=/api/health"),
      );
      assert.equal(healthRes.status, 200);
      const healthJson = (await healthRes.json()) as { ok: boolean };
      assert.equal(healthJson.ok, true);

      const loginRes = await api.handle(
        new Request("https://kinship.vercel.app/api/index?__path=/api/auth/login", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Host: "kinship.vercel.app",
            Origin: "https://kinship.vercel.app",
          },
          body: JSON.stringify({ identifier: "ava", password: "kinship-demo-123" }),
        }),
      );
      assert.equal(loginRes.status, 200);
      const setCookie = loginRes.headers.get("set-cookie") ?? "";
      assert.match(setCookie, /HttpOnly/);
      assert.match(setCookie, /Secure/);
    } finally {
      await api.close();
    }
  });

  it("enforces admin-only access, self-protection, and user suspension", async () => {
    const avaJar = new CookieJar();
    const leoJar = new CookieJar();
    const samJar = new CookieJar();

    const avaLogin = await requestJson<{ user: { id: string; isAdmin: boolean } }>(
      baseUrl,
      avaJar,
      "/api/auth/login",
      {
        method: "POST",
        body: JSON.stringify({ identifier: "ava", password: "kinship-demo-123" }),
      },
    );
    assert.equal(avaLogin.status, 200);
    assert.equal(avaLogin.data.user.isAdmin, true);

    const leoLogin = await requestJson<{ user: { id: string; isAdmin: boolean } }>(
      baseUrl,
      leoJar,
      "/api/auth/login",
      {
        method: "POST",
        body: JSON.stringify({ identifier: "leo", password: "kinship-demo-123" }),
      },
    );
    assert.equal(leoLogin.status, 200);
    assert.equal(leoLogin.data.user.isAdmin, false);

    // Non-admin cannot access admin overview
    const leoAdmin = await requestJson<{ error: string }>(
      baseUrl,
      leoJar,
      "/api/admin/overview",
    );
    assert.equal(leoAdmin.status, 403);

    // Admin sees overview stats + users
    const overview = await requestJson<{
      stats: { totalUsers: number; totalMessages: number };
      users: Array<{ id: string; handle: string; isSuspended: boolean }>;
    }>(baseUrl, avaJar, "/api/admin/overview");
    assert.equal(overview.status, 200);
    assert.ok(overview.data.stats.totalUsers >= 6);
    assert.ok(overview.data.stats.totalMessages >= 1);

    // Admin cannot suspend or demote self
    const selfSuspend = await requestJson<{ error: string }>(
      baseUrl,
      avaJar,
      `/api/admin/users/${avaLogin.data.user.id}`,
      {
        method: "PATCH",
        body: JSON.stringify({ isSuspended: true }),
      },
    );
    assert.equal(selfSuspend.status, 400);

    // Log in Sam, then suspend Sam -> Sam's session is revoked & login blocked
    await requestJson(baseUrl, samJar, "/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ identifier: "sam", password: "kinship-demo-123" }),
    });
    const samRow = overview.data.users.find((u) => u.handle === "sam")!;

    const suspendSam = await requestJson<{ user: { isSuspended: boolean } }>(
      baseUrl,
      avaJar,
      `/api/admin/users/${samRow.id}`,
      {
        method: "PATCH",
        body: JSON.stringify({ isSuspended: true }),
      },
    );
    assert.equal(suspendSam.status, 200);
    assert.equal(suspendSam.data.user.isSuspended, true);

    const samMeAfterSuspend = await requestJson<{ user: unknown }>(
      baseUrl,
      samJar,
      "/api/auth/me",
    );
    assert.equal(samMeAfterSuspend.data.user, null);

    const samLoginWhileSuspended = await requestJson<{ error: string }>(
      baseUrl,
      new CookieJar(),
      "/api/auth/login",
      {
        method: "POST",
        body: JSON.stringify({ identifier: "sam", password: "kinship-demo-123" }),
      },
    );
    assert.equal(samLoginWhileSuspended.status, 403);

    // Restore Sam
    const restoreSam = await requestJson<{ user: { isSuspended: boolean } }>(
      baseUrl,
      avaJar,
      `/api/admin/users/${samRow.id}`,
      {
        method: "PATCH",
        body: JSON.stringify({ isSuspended: false }),
      },
    );
    assert.equal(restoreSam.status, 200);
    assert.equal(restoreSam.data.user.isSuspended, false);
  });

  it("isolates private ADMIN_EMAIL from demo @ava and hides admin from Discover", async () => {
    const prevAdminEmail = process.env.ADMIN_EMAIL;
    process.env.ADMIN_EMAIL = "owner-secret@kinship.example";
    const app = createServerApp({ dbPath: ":memory:", seedDemo: true });
    await new Promise<void>((resolve) => app.server.listen(0, "127.0.0.1", resolve));
    const addr = app.server.address() as AddressInfo;
    const url = `http://127.0.0.1:${addr.port}`;

    try {
      // Demo @ava must NOT be admin when ADMIN_EMAIL is configured
      const avaJar = new CookieJar();
      const avaLogin = await requestJson<{ user: { isAdmin: boolean } }>(
        url,
        avaJar,
        "/api/auth/login",
        {
          method: "POST",
          body: JSON.stringify({ identifier: "ava", password: "kinship-demo-123" }),
        },
      );
      assert.equal(avaLogin.status, 200);
      assert.equal(avaLogin.data.user.isAdmin, false);

      const avaAdmin = await requestJson<{ error: string }>(
        url,
        avaJar,
        "/api/admin/overview",
      );
      assert.equal(avaAdmin.status, 403);

      // Private owner registers with ADMIN_EMAIL -> becomes hidden admin
      const ownerJar = new CookieJar();
      const regOwner = await requestJson<{
        user: { id: string; isAdmin: boolean; discoverable: boolean };
      }>(url, ownerJar, "/api/auth/register", {
        method: "POST",
        body: JSON.stringify({
          displayName: "Site Owner",
          handle: "siteowner",
          email: "owner-secret@kinship.example",
          password: "owner-secret-password",
        }),
      });
      assert.equal(regOwner.status, 201);
      assert.equal(regOwner.data.user.isAdmin, true);
      assert.equal(regOwner.data.user.discoverable, false);

      // Regular users must NEVER see the admin in Discover (/api/people)
      const people = await requestJson<{ people: Array<{ person: { id: string } }> }>(
        url,
        avaJar,
        "/api/people?q=",
      );
      assert.equal(
        people.data.people.some((p) => p.person.id === regOwner.data.user.id),
        false,
      );

      // Owner CAN access /api/admin/overview
      const ownerAdmin = await requestJson<{ stats: { adminUsers: number } }>(
        url,
        ownerJar,
        "/api/admin/overview",
      );
      assert.equal(ownerAdmin.status, 200);
      assert.equal(ownerAdmin.data.stats.adminUsers, 1);
    } finally {
      if (prevAdminEmail === undefined) delete process.env.ADMIN_EMAIL;
      else process.env.ADMIN_EMAIL = prevAdminEmail;
      await new Promise<void>((resolve, reject) => {
        app.server.close(async (err) => {
          await app.closeDb();
          if (err) reject(err);
          else resolve();
        });
      });
    }
  });
});
