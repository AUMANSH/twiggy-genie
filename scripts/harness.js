import { once } from "node:events";
import assert from "node:assert/strict";
export async function start(url) {
  if (url) return { url: new URL(url).origin, close() {} };
  process.env.TWIGGY_DB = ":memory:";
  process.env.TWIGGY_FAST = "1";
  delete process.env.VERCEL;
  const app = (await import("../api/index.js")).default;
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    url: "http://127.0.0.1:" + server.address().port,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
export function api(url) {
  let readRetries = 0;
  async function request(path, body, token, method, expected = 200) {
    const options = {
      method: method ?? (body ? "POST" : "GET"),
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    };
    let res, raw;
    // A dropped connection on the verification read is safe to repeat.
    // Never replay chat, confirmation or another mutation implicitly.
    for (let attempt = 0; ; attempt++) {
      try {
        res = await fetch(url + "/api/" + path, options);
        raw = await res.text();
        break;
      } catch (error) {
        if (options.method !== "GET" || attempt > 0) {
          throw new Error(
            path + " " + error.message + " " + (error.cause?.code ?? ""),
          );
        }
        readRetries++;
      }
    }
    assert.equal(
      res.status,
      expected,
      path +
        " HTTP " +
        res.status +
        " " +
        (res.status >= 400 ? raw.slice(0, 200) : ""),
    );
    return path === "chat"
      ? raw
          .trim()
          .split(/\r?\n\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => JSON.parse(line.replace(/^data:\s*/, "")))
      : JSON.parse(raw);
  }
  async function turn(token, message) {
    const events = await request("chat", { message }, token);
    const last = events.at(-1);
    assert.equal(last.type, "done", JSON.stringify(last));
    return {
      ...last,
      calls: events.filter((e) => e.type === "tool"),
      models: events.filter((e) => e.type === "model"),
    };
  }
  const token = async (profile) => (await request("eval/token", profile)).token;
  return { request, turn, token, retryCount: () => readRetries };
}
