import "dotenv/config";
import express from "express";
import { createServer } from "http";
import net from "net";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { registerSquareWebhook } from "../webhook";
import { registerOpsWebhooks } from "../opsWebhooks";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";
import { csrfGuard, securityHeaders } from "./security";
import { validateProductionEnv } from "../envValidation";
import { validateSquareConfig } from "../pricing";
import { registerSeoRoutes } from "../seo";

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(port, () => {
      server.close(() => resolve(true));
    });
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number = 3000): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

async function startServer() {
  // Square must never start half-configured, in any environment. Explicit
  // demo mode with no SQUARE_* values remains valid and never charges.
  const problems = [
    ...validateSquareConfig(),
    ...(process.env.NODE_ENV === "production" ? validateProductionEnv() : []),
  ];
  if (problems.length) {
    throw new Error("Refusing to start: " + problems.join("; "));
  }
  const app = express();
  app.disable("x-powered-by");
  app.use(securityHeaders());
  // Plain-HTTP health probe for the host/load balancer (staging + prod).
  // No auth, no data: liveness plus a best-effort DB ping. 503 when the DB
  // is configured but unreachable so the host can hold traffic.
  app.get("/healthz", async (_req, res) => {
    let db: "ok" | "unconfigured" | "unreachable" = "unconfigured";
    if (process.env.DATABASE_URL) {
      try {
        const { getDb } = await import("../db");
        const conn = await getDb();
        if (conn) {
          const { sql } = await import("drizzle-orm");
          await conn.execute(sql`SELECT 1`);
          db = "ok";
        } else {
          db = "unreachable";
        }
      } catch {
        db = "unreachable";
      }
    }
    res.status(db === "unreachable" ? 503 : 200).json({ ok: db !== "unreachable", db });
  });
  // robots.txt / sitemap.xml (public routes only) — before the SPA
  // fallback, which would otherwise answer them with index.html.
  registerSeoRoutes(app);
  const server = createServer(app);
  // Square webhook MUST be registered before the JSON parser (raw body
  // needed for HMAC signature verification).
  registerSquareWebhook(app);
  registerOpsWebhooks(app);
  // M6: no tRPC route accepts file bytes; uploads go to storage separately.
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ limit: "1mb", extended: true }));
  // OAuth callback under /api/oauth/callback
  registerOAuthRoutes(app);
  // tRPC API
  app.use(
    "/api/trpc",
    csrfGuard(),
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const preferredPort = parseInt(process.env.PORT || "3000");
  const port = await findAvailablePort(preferredPort);

  if (port !== preferredPort) {
    console.log(`Port ${preferredPort} is busy, using port ${port} instead`);
  }

  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
  });
}

startServer().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
