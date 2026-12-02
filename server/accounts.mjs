import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { fail } from "../shared/team-api.mjs";

const derive = promisify(scrypt);
const sessionAge = 7 * 24 * 60 * 60;
const cookieName = "dagachi_account";
const digest = (token) => createHash("sha256").update(token).digest("hex");

export function createAccounts(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
      salt TEXT NOT NULL, password_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS account_sessions (
      token_hash TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id),
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS account_sessions_expiry ON account_sessions(expires_at);
  `);
  const attempts = new Map();
  let active = 0;
  const fallbackSalt = randomBytes(16).toString("hex");
  const secure = process.env.ACCOUNT_COOKIE_SECURE !== "false";

  function sessionTokenHash(req) {
    const token = req.headers.cookie?.split(/;\s*/).find((part) =>
      part.startsWith(cookieName + "="),
    )?.slice(cookieName.length + 1);
    return /^[0-9a-f]{64}$/.test(token ?? "") ? digest(token) : null;
  }
  const findAccount = db.prepare(`
    SELECT accounts.id, name, email FROM account_sessions
    JOIN accounts ON accounts.id = account_sessions.account_id
    WHERE token_hash = ? AND expires_at > ?
  `);
  function currentAccount(req) {
    const tokenHash = sessionTokenHash(req);
    return tokenHash
      ? findAccount.get(tokenHash, Math.floor(Date.now() / 1000)) ?? null
      : null;
  }
  async function handle(req, res, pathname, body) {
    const tokenHash = sessionTokenHash(req);
    const now = Math.floor(Date.now() / 1000);
    const setCookie = (value, age) => res.setHeader("Set-Cookie",
      `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? "; Secure" : ""}`,
    );

    if (pathname === "/api/account/session" && req.method === "GET") {
      return { account: currentAccount(req) };
    }

    if (!["/api/account/signup", "/api/account/login", "/api/account/logout"].includes(pathname))
      fail("계정 요청을 찾을 수 없어요.", 404);
    if (req.method !== "POST") fail("지원하지 않는 요청이에요.", 405);
    if (/^(cross-site|same-site)$/.test(req.headers["sec-fetch-site"] ?? "") ||
        !/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? ""))
      fail("잘못된 계정 요청이에요.", 403);

    if (pathname === "/api/account/logout") {
      db.prepare("DELETE FROM account_sessions WHERE token_hash = ?").run(tokenHash);
      setCookie("", 0);
      return { account: null };
    }

    const signup = pathname === "/api/account/signup";
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = body?.password;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
        typeof password !== "string" || password.length > 128 || password.length < 8 ||
        (signup && (!name || name.length > 40)))
      fail("이름과 이메일, 8~128자 비밀번호를 확인해 주세요.");

    const ip = req.socket.remoteAddress;
    for (const [key, entry] of attempts) {
      if (entry.until <= now) attempts.delete(key);
      else break;
    }
    const entry = attempts.get(ip) ?? { count: 0, until: now + 300 };
    if (entry.count >= 25 || active >= 4 || (!attempts.has(ip) && attempts.size >= 10000))
      fail("요청이 많아요. 잠시 후 다시 시도해 주세요.", 429);
    attempts.set(ip, entry);
    entry.count++;

    const existing = db.prepare("SELECT * FROM accounts WHERE email = ?").get(email);
    const salt = signup ? randomBytes(16).toString("hex") : existing?.salt ?? fallbackSalt;
    let hash;
    active++;
    try {
      hash = await derive(password, salt, 64);
    } finally {
      active--;
    }
    let account;
    if (signup) {
      account = db.prepare(`
        INSERT INTO accounts (name, email, salt, password_hash) VALUES (?, ?, ?, ?)
        ON CONFLICT(email) DO NOTHING RETURNING id, name, email
      `).get(name, email, salt, hash.toString("hex"));
      if (!account) fail("이 이메일로 가입할 수 없어요. 로그인을 시도해 주세요.", 409);
    } else {
      if (!existing || !timingSafeEqual(hash, Buffer.from(existing.password_hash, "hex")))
        fail("이메일 또는 비밀번호가 올바르지 않아요.", 401);
      account = { id: existing.id, name: existing.name, email: existing.email };
    }

    const nextToken = randomBytes(32).toString("hex");
    db.prepare("DELETE FROM account_sessions WHERE expires_at <= ? OR token_hash = ?")
      .run(now, tokenHash);
    db.prepare("INSERT INTO account_sessions VALUES (?, ?, ?)")
      .run(digest(nextToken), account.id, now + sessionAge);
    setCookie(nextToken, sessionAge);
    return { account };
  }
  return { handle, currentAccount };
}
