import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!body.includes('"unhandled":true') || !body.includes('"message":"HTTPError"')) {
    return response;
  }

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

// Sincronização diária dentro do próprio app. Este módulo só é carregado na primeira
// requisição (o healthcheck em /login basta). Uma falha aqui nunca afeta as requisições.
let schedulerRequested = false;
function ensureScheduler() {
  if (schedulerRequested) return;
  schedulerRequested = true;
  import("./server/scheduler.server")
    .then((m) => m.startScheduler())
    .catch((error) => {
      console.error("[agendador] não iniciou:", error instanceof Error ? error.name : "erro");
    });
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    ensureScheduler();
    try {
      // Conector do Claude (MCP + OAuth): endereços de máquina, atendidos antes das telas.
      const { pathname } = new URL(request.url);
      if (pathname === "/mcp" || pathname.startsWith("/oauth/") || pathname.startsWith("/.well-known/oauth-")) {
        const { handleMcpHttp } = await import("./server/mcp/http.server");
        return await handleMcpHttp(request);
      }

      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
