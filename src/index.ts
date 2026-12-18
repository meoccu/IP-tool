/** Netwof Cloudflare Worker 入口：HTTP API + 静态资源 + 定时监控 Cron */
import { Hono } from "hono";
import { cors } from "hono/cors";
import type { AppEnv, HonoEnv } from "./env";
import { bgpRoutes } from "./routes/bgp";
import { ipRoutes } from "./routes/ip";
import { monitorRoutes } from "./routes/monitors";
import { neighborRoutes } from "./routes/neighbors";
import { probeRoutes } from "./routes/probe";
import { pruneOldData, runScheduledMonitors } from "./services/monitor";

const app = new Hono<HonoEnv>();

app.use(
  "/api/*",
  cors({
    origin: "*",
    allowMethods: ["GET", "POST", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "X-Owner-Token"],
  }),
);

// 简单结构化请求日志（配合 Workers Observability）
app.use("/api/*", async (c, next) => {
  const t0 = Date.now();
  await next();
  console.log(
    JSON.stringify({
      event: "api_request",
      method: c.req.method,
      path: new URL(c.req.url).pathname,
      status: c.res.status,
      ms: Date.now() - t0,
    }),
  );
});

app.get("/api/health", (c) => {
  return c.json({
    ok: true,
    name: c.env.SITE_NAME ?? "IPv6.dog",
    time: new Date().toISOString(),
    features: {
      db: Boolean(c.env.DB),
      radar: Boolean(c.env.CF_API_TOKEN),
      abuseIpDb: Boolean(c.env.ABUSEIPDB_KEY),
      turnstile: Boolean(c.env.TURNSTILE_SITEKEY && c.env.TURNSTILE_SECRET),
    },
  });
});

app.route("/", ipRoutes);
app.route("/", bgpRoutes);
app.route("/", probeRoutes);
app.route("/", neighborRoutes);
app.route("/", monitorRoutes);

// API 404 返回 JSON；其余路径回落给静态资源 ASSETS
app.all("/api/*", (c) => c.json({ ok: false, error: "接口不存在" }, 404));

app.all("*", (c) => {
  if (c.env.ASSETS) return c.env.ASSETS.fetch(c.req.raw);
  return c.text("Not Found", 404);
});

app.onError((err, c) => {
  console.error(
    JSON.stringify({
      event: "unhandled_error",
      path: new URL(c.req.url).pathname,
      message: err.message,
    }),
  );
  return c.json({ ok: false, error: "服务内部错误" }, 500);
});

export default {
  fetch(request: Request, env: AppEnv, ctx: ExecutionContext): Promise<Response> | Response {
    const url = new URL(request.url);
    if (url.hostname === "ipv6.dog") {
      url.hostname = "www.ipv6.dog";
      url.protocol = "https:";
      return Response.redirect(url.toString(), 301);
    }
    return app.fetch(request, env, ctx);
  },

  async scheduled(controller: ScheduledController, env: AppEnv, ctx: ExecutionContext): Promise<void> {
    if (controller.cron === "17 3 * * *") {
      ctx.waitUntil(
        pruneOldData(env).then(() => {
          console.log(JSON.stringify({ event: "cron_prune_done" }));
        }),
      );
      return;
    }
    ctx.waitUntil(
      runScheduledMonitors(env).then((stats) => {
        console.log(JSON.stringify({ event: "cron_monitor_done", ...stats }));
      }),
    );
  },
};
