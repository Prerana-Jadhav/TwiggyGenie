import { DatabaseSync } from "node:sqlite";
import {
  randomUUID,
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { readFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
export const restaurants = JSON.parse(
  readFileSync(
    new URL("../data/twiggy_genie_v1/restaurants.json", import.meta.url),
  ),
);
export const dishes = JSON.parse(
  readFileSync(new URL("../data/twiggy_genie_v1/dishes.json", import.meta.url)),
);
const folder = process.env.DATA_DIR || resolve("storage");
mkdirSync(folder, { recursive: true });
export const db = new DatabaseSync(resolve(folder, "twiggy.sqlite"));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE,password TEXT,profile TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS carts(user_id TEXT PRIMARY KEY REFERENCES users(id),data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS confirmations(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),snapshot TEXT NOT NULL,expires INTEGER NOT NULL,used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),data TEXT NOT NULL,created INTEGER NOT NULL,cancelled INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS agent_state(user_id TEXT PRIMARY KEY REFERENCES users(id),pending TEXT);
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id TEXT NOT NULL REFERENCES users(id),role TEXT NOT NULL,content TEXT NOT NULL);`);
export function fail(code, message, status = 400, details = {}) {
  throw Object.assign(new Error(message), { code, status, details });
}
export function transaction(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
const hash = (t) => createHash("sha256").update(t).digest("hex");
export function issueToken(id) {
  const token = randomBytes(32).toString("base64url");
  db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
    hash(token),
    id,
    Date.now() + 86400000,
  );
  return token;
}
export function authenticate(token) {
  if (!token) fail("UNAUTHORIZED", "A bearer token is required.", 401);
  const row = db
    .prepare(
      "SELECT users.* FROM sessions JOIN users ON users.id=sessions.user_id WHERE hash=? AND expires>?",
    )
    .get(hash(token), Date.now());
  if (!row) fail("UNAUTHORIZED", "Invalid or expired token.", 401);
  return { ...row, profile: JSON.parse(row.profile) };
}
export function createUser(profile, email = null, password = null) {
  const id = randomUUID();
  let encoded = null;
  if (password) {
    const salt = randomBytes(16).toString("hex");
    encoded = salt + ":" + scryptSync(password, salt, 64).toString("hex");
  }
  try {
    db.prepare("INSERT INTO users VALUES(?,?,?,?)").run(
      id,
      email,
      encoded,
      JSON.stringify(profile),
    );
  } catch {
    fail("EMAIL_EXISTS", "An account with this email already exists.", 409);
  }
  return { token: issueToken(id), user: { id, email, profile } };
}
export function login(email, password) {
  const u = db.prepare("SELECT * FROM users WHERE email=?").get(email);
  if (!u?.password)
    fail("INVALID_LOGIN", "Email or password is incorrect.", 401);
  const [salt, key] = u.password.split(":");
  if (!timingSafeEqual(Buffer.from(key, "hex"), scryptSync(password, salt, 64)))
    fail("INVALID_LOGIN", "Email or password is incorrect.", 401);
  return {
    token: issueToken(u.id),
    user: { id: u.id, email: u.email, profile: JSON.parse(u.profile) },
  };
}
export function getCart(user) {
  const r = db.prepare("SELECT data FROM carts WHERE user_id=?").get(user.id);
  return r ? JSON.parse(r.data) : { items: [], revision: 0, constraints: {} };
}
export function saveCart(user, cart) {
  db.prepare("DELETE FROM agent_state WHERE user_id=?").run(user.id);
  cart.revision++;
  db.prepare(
    "INSERT INTO carts VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data",
  ).run(user.id, JSON.stringify(cart));
  db.prepare("DELETE FROM confirmations WHERE user_id=?").run(user.id);
  return cart;
}
export function history(user) {
  return db
    .prepare(
      "SELECT role,content FROM (SELECT id,role,content FROM messages WHERE user_id=? ORDER BY id DESC LIMIT 16) ORDER BY id",
    )
    .all(user.id);
}
export function message(user, role, content) {
  db.prepare("INSERT INTO messages(user_id,role,content) VALUES(?,?,?)").run(
    user.id,
    role,
    content,
  );
}
