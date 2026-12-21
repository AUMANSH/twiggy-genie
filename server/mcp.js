import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";
import { tools, run } from "./commerce.js";
import { save } from "./store.js";
import { Problem } from "./catalogue.js";

export function errorInfo(e) {
  if (e instanceof Problem) return { code: e.code, message: e.message };
  if (e instanceof z.ZodError)
    return {
      code: "INVALID_INPUT",
      message: e.issues
        .map((x) => x.path.join(".") + " " + x.message)
        .join(". "),
    };
  console.error("Internal error", e.name, e.code || "");
  return {
    code: "INTERNAL_ERROR",
    message: "Could not complete that request. Please try again.",
  };
}
function createServer(user, commit) {
  const server = new McpServer({ name: "twiggy-commerce", version: "1.0.0" });
  for (const [name, t] of Object.entries(tools)) {
    server.registerTool(
      name,
      {
        description: t.description,
        inputSchema: t.input,
        outputSchema: t.output,
        annotations: {
          readOnlyHint: !t.write,
          openWorldHint: false,
          destructiveHint: t.write,
          idempotentHint: !t.write,
        },
      },
      async (args) => {
        try {
          const result = run(user, name, args);
          if (t.write) await commit();
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            structuredContent: result,
          };
        } catch (e) {
          return {
            isError: true,
            content: [{ type: "text", text: JSON.stringify(errorInfo(e)) }],
          };
        }
      },
    );
  }
  return server;
}
export async function handleMcp(req, res, ctx) {
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  const server = createServer(ctx.user, () => save(ctx));
  res.on("close", () => void server.close());
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}

// Genie uses the official MCP protocol in-process. Commit once per turn so an
// interrupted add/preview pair cannot leave a partially applied edit.
export async function withTools(user, emit, plan) {
  const server = createServer(user, () => {});
  const client = new Client({ name: "genie", version: "1.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(b);
    await client.connect(a);
    const call = async (name, args = {}) => {
      const start = performance.now();
      const response = await client.callTool({ name, arguments: args });
      const value = response.structuredContent;
      const { confirmation_id, ...safeArgs } = args;
      emit({
        type: "tool",
        name,
        args: safeArgs,
        ms: Math.round(performance.now() - start),
        ok: !response.isError,
        detail: response.isError
          ? "Blocked"
          : value.restaurants
            ? value.restaurants.length + " restaurants"
            : value.dishes
              ? value.dishes.length + " dishes"
              : value.status || "₹" + value.total,
      });
      if (response.isError) {
        let info;
        try {
          info = JSON.parse(response.content[0].text);
        } catch {}
        throw new Problem(
          info?.message || "Try another dish or quantity.",
          info?.code,
        );
      }
      return value;
    };
    return await plan(call);
  } finally {
    await client.close();
    await server.close();
  }
}
