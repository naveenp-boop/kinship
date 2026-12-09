import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createApiHandler, type ApiHandlerOptions } from "./api-handler.ts";

const MAX_BODY_BYTES = 1024 * 1024;

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

export interface ServerAppOptions extends ApiHandlerOptions {
  distDir?: string;
}

async function nodeRequestToWebRequest(req: http.IncomingMessage): Promise<Request> {
  const host = req.headers.host ?? "localhost";
  const url = new URL(req.url ?? "/", `http://${host}`);

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const v of value) headers.append(key, v);
    } else {
      headers.set(key, value);
    }
  }

  const method = req.method ?? "GET";
  if (method === "GET" || method === "HEAD") {
    return new Request(url, { method, headers });
  }

  const body = await new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    req.on("data", (chunk: Buffer) => {
      if (settled) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        fail(new Error("PAYLOAD_TOO_LARGE"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString("utf-8"));
    });
    req.on("aborted", () => fail(new Error("ABORTED")));
    req.on("error", (err) => fail(err));
  });

  return new Request(url, { method, headers, body });
}

export function createServerApp(options: ServerAppOptions = {}) {
  const api = createApiHandler(options);
  const distDir = path.resolve(options.distDir ?? path.resolve(process.cwd(), "dist"));

  const handler: http.RequestListener = async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname.startsWith("/api/")) {
        let webReq: Request;
        try {
          webReq = await nodeRequestToWebRequest(req);
        } catch (err) {
          const msg = err instanceof Error && err.message === "PAYLOAD_TOO_LARGE"
            ? "Request payload too large."
            : "Invalid request.";
          const status = err instanceof Error && err.message === "PAYLOAD_TOO_LARGE" ? 413 : 400;
          res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ error: msg }));
          return;
        }

        const webRes = await api.handle(webReq, req.socket?.remoteAddress);
        const outHeaders: Record<string, string | string[]> = {};
        webRes.headers.forEach((value, key) => {
          if (key.toLowerCase() === "set-cookie") return;
          outHeaders[key] = value;
        });
        const setCookies = webRes.headers.getSetCookie?.() ?? [];
        if (setCookies.length > 0) {
          outHeaders["Set-Cookie"] = setCookies;
        }

        res.writeHead(webRes.status, outHeaders);
        const buf = Buffer.from(await webRes.arrayBuffer());
        res.end(buf);
        return;
      }

      serveStaticAsset(distDir, url.pathname, res);
    } catch (err) {
      console.error("[kinship-server] Unexpected error:", err);
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "Something went wrong on our side." }));
    }
  };

  const server = http.createServer(handler);
  server.headersTimeout = 15_000;
  server.requestTimeout = 30_000;
  return { server, closeDb: () => api.close() };
}

function serveStaticAsset(distDir: string, pathname: string, res: http.ServerResponse): void {
  if (!fs.existsSync(distDir)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Frontend build not found. Run `npm run build` or `npm run dev`.");
    return;
  }

  const normalized = path.normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, "");
  let candidate = path.resolve(
    distDir,
    normalized === "/" ? "index.html" : normalized.replace(/^[/\\]+/, ""),
  );
  const rel = path.relative(distDir, candidate);

  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }

  if (!fs.existsSync(candidate) || fs.statSync(candidate).isDirectory()) {
    candidate = path.join(distDir, "index.html");
  }

  const ext = path.extname(candidate).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
  const content = fs.readFileSync(candidate);
  const isHashedAsset = rel.replace(/\\/g, "/").startsWith("assets/");

  res.writeHead(200, {
    "Content-Type": contentType,
    "Cache-Control": isHashedAsset ? "public, max-age=31536000, immutable" : "no-cache",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Content-Security-Policy":
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  });
  res.end(content);
}
