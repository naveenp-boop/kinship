import { createApiHandler } from "./api-handler.ts";

let apiInstance: ReturnType<typeof createApiHandler> | null = null;

function getApiHandler() {
  if (!apiInstance) {
    apiInstance = createApiHandler({
      tursoUrl: process.env.TURSO_DATABASE_URL,
      tursoAuthToken: process.env.TURSO_AUTH_TOKEN,
      trustProxy: true,
      seedDemo:
        process.env.SEED_DEMO !== undefined
          ? process.env.SEED_DEMO === "true"
          : process.env.NODE_ENV !== "production",
    });
  }
  return apiInstance;
}

async function handle(request: Request): Promise<Response> {
  try {
    return await getApiHandler().handle(request);
  } catch (err) {
    console.error("[kinship-vercel-api] Unexpected error:", err);
    return Response.json(
      { error: "Database or server configuration is not ready." },
      { status: 503 },
    );
  }
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
