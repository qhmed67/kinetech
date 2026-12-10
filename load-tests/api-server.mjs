// Minimal local host for the self-contained Vercel handlers.
// Env (SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, ...)
// comes from the process environment (see .env.test.local) and is read by
// the handlers at request time, exactly like on Vercel.
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const playHandler = require(join(here, ".build", "play.cjs")).default;

const PORT = Number(process.env.API_PORT || 8787);

function adapt(handler) {
  return async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString("utf8");
    let body = null;
    if (raw) {
      try {
        body = JSON.parse(raw);
      } catch {
        body = raw;
      }
    }
    const url = new URL(req.url, "http://localhost");
    const apiReq = {
      method: req.method,
      headers: req.headers,
      query: Object.fromEntries(url.searchParams),
      body,
    };
    const apiRes = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      setHeader(name, value) {
        res.setHeader(name, value);
      },
      json(payload) {
        res.writeHead(this.statusCode, { "content-type": "application/json" });
        res.end(JSON.stringify(payload));
        return this;
      },
    };
    try {
      await handler(apiReq, apiRes);
    } catch (err) {
      if (!res.writableEnded) {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: false, code: "LOCAL_ADAPTER_ERROR", message: String(err) }));
      }
    }
  };
}

const routes = new Map([["POST /api/play", adapt(playHandler)]]);

createServer((req, res) => {
  const key = `${req.method} ${new URL(req.url, "http://localhost").pathname}`;
  if (key === "GET /healthz") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  const handler = routes.get(key);
  if (!handler) {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: false, code: "LOCAL_404" }));
    return;
  }
  void handler(req, res);
}).listen(PORT, () => console.log(`load-test api listening on :${PORT}`));
