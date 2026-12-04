// Makes a one-time sign-in link for a member who forgot their password (the app sends no email).
// Run it where the app runs:  node tools/login-link.js <email, account id, or the first 6+ letters of the id>
// The link signs them in once, within a day, and asks them to choose a new password.
"use strict";
const crypto = require("node:crypto");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const db = new DatabaseSync(path.join(process.env.DATA_DIR || path.join(__dirname, "..", "data"), "weekly-table.db"));
const arg = String(process.argv[2] || "").trim();
if (!arg) { console.error("Usage: node tools/login-link.js <email | account id | id prefix>"); process.exit(2); }
let rows = db.prepare("SELECT id, name FROM users WHERE lower(email) = ? OR id = ?").all(arg.toLowerCase(), arg);
if (!rows.length && arg.length >= 6) rows = db.prepare("SELECT id, name FROM users WHERE substr(id, 1, ?) = ?").all(arg.length, arg);
rows = rows.filter((r) => !/^demo/.test(r.id));
if (rows.length !== 1) { console.error(rows.length ? "More than one account matches. Use more of the id." : "No account matches."); process.exit(1); }
const token = crypto.randomBytes(24).toString("base64url");
const hash = crypto.createHash("sha256").update(token).digest("base64url");
db.prepare("INSERT INTO login_links (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(hash, rows[0].id, Date.now() + 24 * 3600e3);
console.log(`${(process.env.PUBLIC_URL || "").replace(/\/$/, "")}/#signin=${token}`);
