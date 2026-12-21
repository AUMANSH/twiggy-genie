import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { randomBytes, createHash, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { get, put, BlobPreconditionFailedError } from "@vercel/blob";
import { check, Problem, profileSchema } from "./catalogue.js";
import { z } from "zod";

const hash = (s) => createHash("sha256").update(s).digest("hex");
const random = () => randomBytes(32).toString("hex");
const derive = (password, salt) =>
  promisify(scrypt)(password, salt, 64, {
    N: 32768,
    r: 8,
    p: 3,
    maxmem: 64 * 1024 * 1024,
  });
const cloud = !!process.env.VERCEL;
let db;
function local() {
  if (!db) {
    mkdirSync(".local", { recursive: true });
    db = new DatabaseSync(process.env.TWIGGY_DB || ".local/twiggy.db");
    db.exec(
      "PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, version INTEGER NOT NULL, data TEXT NOT NULL)",
    );
  }
  return db;
}
const changed = () =>
  new Problem(
    "Your cart or account changed in another session. Refresh and try again.",
    "CONFLICT",
    409,
  );
// One versioned aggregate per account. Never retry a payment or reapply a cart delta.
async function read(key) {
  if (cloud) {
    // Use the origin representation. A compressed response can have a weak
    // ETag that cannot satisfy the next conditional write.
    const file = await get("users/" + key + ".json", {
      access: "private",
      useCache: false,
      headers: { "accept-encoding": "identity" },
    });
    if (!file) return null;
    if (!file.blob.etag) throw changed();
    return {
      key,
      user: await new Response(file.stream).json(),
      version: file.blob.etag,
    };
  }
  const row = local()
    .prepare("SELECT data,version FROM users WHERE id=?")
    .get(key);
  return row ? { key, user: JSON.parse(row.data), version: row.version } : null;
}
export async function save({ key, user, version }) {
  const data = JSON.stringify({ ...user, revision: random() });
  if (cloud) {
    try {
      await put("users/" + key + ".json", data, {
        access: "private",
        contentType: "application/octet-stream",
        addRandomSuffix: false,
        ...(version ? { allowOverwrite: true, ifMatch: version } : {}),
        ...(!user.email ? { ttlDays: user.kind === "invite" ? 1 : 30 } : {}),
      });
    } catch (e) {
      if (
        e instanceof BlobPreconditionFailedError ||
        /already exists/i.test(e.message)
      )
        throw changed();
      throw e;
    }
  } else {
    const result = version
      ? local()
          .prepare(
            "UPDATE users SET data=?, version=version+1 WHERE id=? AND version=?",
          )
          .run(data, key, version)
      : local()
          .prepare("INSERT OR IGNORE INTO users VALUES (?,1,?)")
          .run(key, data);
    if (!result.changes) throw changed();
  }
}
// The public capability never contains the owner's storage key or bearer token.
export async function inviteOwner(code, ownerKey) {
  const key = hash("invite:" + code);
  if (ownerKey) {
    await save({ key, user: { kind: "invite", ownerKey } });
    return;
  }
  const index = await read(key);
  if (index?.user.kind === "invite") return read(index.user.ownerKey);
}
const credentials = z.object({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(10).max(128),
});
const lifetime = 7 * 86400000;
function issue({ key, user }, mcp = false) {
  const secret = random();
  user.sessions = [
    ...user.sessions.filter((s) => s.until > Date.now()).slice(-7),
    { digest: hash(secret), until: Date.now() + lifetime, mcp },
  ];
  return key + "." + secret;
}
export async function manageToken(ctx, revoke) {
  check(
    ctx.user.email,
    "Sign in with a registered account first.",
    "UNAUTHORIZED",
    401,
  );
  ctx.user.sessions = ctx.user.sessions.filter((s) => !s.mcp);
  const token = revoke ? null : issue(ctx, true);
  await save(ctx);
  return { token };
}
export async function create(input, registered = false) {
  const profile = profileSchema.parse(
    registered ? (input.profile ?? {}) : input,
  );
  const account = {
    profile,
    sessions: [],
    lines: [],
    orders: [],
    context: {},
    preview: null,
    pending: null,
  };
  let key = random();
  if (registered) {
    const { email, password } = credentials.parse(input);
    key = hash("account:" + email);
    account.email = email;
    account.salt = random();
    account.password = (await derive(password, account.salt)).toString("hex");
    check(
      !(await read(key)),
      "Email already registered. Try signing in.",
      "REGISTERED",
      409,
    );
  }
  const ctx = { key, user: account };
  const token = issue(ctx);
  await save(ctx);
  return { user: account, token };
}
const unauthorized = () =>
  new Problem("Sign in to continue.", "UNAUTHORIZED", 401);
export async function login(input) {
  const { email, password } = credentials.parse(input);
  const ctx = await read(hash("account:" + email));
  const supplied = await derive(password, ctx?.user.salt || random());
  if (
    !ctx?.user.password ||
    !timingSafeEqual(Buffer.from(ctx.user.password, "hex"), supplied)
  )
    throw new Problem("Email or password is incorrect.", "INVALID_LOGIN", 401);
  const token = issue(ctx);
  await save(ctx);
  return { user: ctx.user, token };
}
export async function authenticate(req, onlyBearer = false) {
  const header = req.get("authorization");
  const token = header
    ? header.match(/^Bearer ([\w.]+)$/i)?.[1]
    : !onlyBearer &&
      req.headers.cookie?.match(/(?:^|;\s*)twiggy=([a-f0-9.]+)/)?.[1];
  if (!token || !/^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(token))
    throw unauthorized();
  const [key, secret] = token.split("."),
    ctx = await read(key);
  const digest = hash(secret);
  if (
    !ctx?.user.sessions?.some(
      (s) =>
        s.until > Date.now() &&
        (onlyBearer || !s.mcp) &&
        timingSafeEqual(Buffer.from(s.digest), Buffer.from(digest)),
    )
  )
    throw unauthorized();
  return { ...ctx, digest };
}
export function session(res, token) {
  res.cookie("twiggy", token || "", {
    httpOnly: true,
    sameSite: "strict",
    secure: cloud,
    path: "/",
    maxAge: token ? lifetime : 0,
  });
}
