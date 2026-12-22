// Independent local preview. Only explicit job operations go to the existing API.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
const port = Number(process.env.STUDIO_PORT || 8100);
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff": "font/woff",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};
const jobs = new Set([
  "POST /jobs",
  "POST /jobs/revise",
  "GET /jobs/current",
  "GET /jobs/download/pdf",
  "GET /jobs/download/json",
]);

// Proxy only known job operations and serve the preview from local assets.
async function servePreview(req, res) {
  const path = req.url.split("?")[0];
  res.setHeader("Cache-Control", "no-store");
  if (jobs.has(req.method + " " + path)) {
    if (
      req.headers.origin &&
      req.headers.origin !== "http://" + req.headers.host
    ) {
      res.writeHead(403).end();
      return;
    }
    const headers = {};
    for (const name of ["content-length", "content-type", "x-draft-key"])
      if (req.headers[name]) headers[name] = req.headers[name];
    const upstream = http.request(
      { hostname: "127.0.0.1", port: 8000, method: req.method, path, headers },
      (reply) => {
        res.writeHead(reply.statusCode, reply.headers);
        reply.pipe(res);
      },
    );
    upstream.on("error", () => {
      if (!res.headersSent)
        res.writeHead(503, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          detail: "Start the local agent with pnpm agent, then try again.",
        }),
      );
    });
    req.pipe(upstream);
    return;
  }
  const file = ["/", "/workspace"].includes(path)
    ? "index.html"
    : path.slice(1);
  if (
    !["GET", "HEAD"].includes(req.method) ||
    !(file === "index.html" || /^assets\/[\w.-]+$/.test(file)) ||
    !types[extname(file)]
  ) {
    res.writeHead(404).end();
    return;
  }
  try {
    const data = await readFile(new URL(file, import.meta.url));
    res.writeHead(200, { "Content-Type": types[extname(file)] });
    res.end(data);
  } catch {
    res.writeHead(404).end();
  }
}

http
  .createServer(servePreview)
  .listen(port, "127.0.0.1", () =>
    console.log("Folio Studio: http://127.0.0.1:" + port),
  );
