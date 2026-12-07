// Fetching pages and pictures from other websites, safely.
// Only public internet addresses are visited: every redirect is checked again, and the address a name
// resolves to is checked at the moment of connecting, so a link can't reach the cluster's own network.
"use strict";
const http = require("node:http");
const https = require("node:https");
const dns = require("node:dns");
const net = require("node:net");
const zlib = require("node:zlib");

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const PAGE_HEADERS = {
  "User-Agent": UA,
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-GB,en;q=0.9,fr;q=0.8,de;q=0.7,it;q=0.6,es;q=0.6,nl;q=0.5,da;q=0.5,sv;q=0.5,*;q=0.3",
  "Accept-Encoding": "gzip, deflate, br",
  "Upgrade-Insecure-Requests": "1",
  "Sec-Fetch-Dest": "document", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Site": "none", "Sec-Fetch-User": "?1",
};

class FetchError extends Error {
  constructor(message, code, status) { super(message); this.code = code; this.status = status; }
}

// ---------- which addresses are public ----------
function ipv4Public(ip) {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = p;
  if (a === 0 || a === 10 || a === 127) return false;            // this network, private, loopback
  if (a === 100 && b >= 64 && b <= 127) return false;              // carrier-grade NAT
  if (a === 169 && b === 254) return false;                        // link-local, cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return false;               // private
  if (a === 192 && b === 168) return false;                        // private
  if (a === 192 && b === 0 && (p[2] === 0 || p[2] === 2)) return false; // IETF, documentation
  if (a === 198 && (b === 18 || b === 19)) return false;           // benchmarking
  if (a === 198 && b === 51 && p[2] === 100) return false;
  if (a === 203 && b === 0 && p[2] === 113) return false;
  if (a >= 224) return false;                                       // multicast, reserved, broadcast
  return true;
}
function ipv6Public(ip) {
  let s = ip.toLowerCase().replace(/^\[|\]$/g, "");
  const zone = s.indexOf("%"); if (zone >= 0) s = s.slice(0, zone);
  const v4 = /(?:^|:)(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (v4 && /^(::ffff:|::|64:ff9b::)/.test(s)) return ipv4Public(v4[1]);   // IPv4 inside IPv6
  if (s === "::" || s === "::1") return false;
  const first = parseInt(s.split(":")[0] || "0", 16);
  if ((first & 0xfe00) === 0xfc00) return false;  // unique local fc00::/7
  if ((first & 0xffc0) === 0xfe80) return false;  // link-local fe80::/10
  if ((first & 0xffc0) === 0xfec0) return false;  // site-local
  if ((first & 0xff00) === 0xff00) return false;  // multicast
  if (s.startsWith("2001:db8") || s.startsWith("2001:0db8")) return false; // documentation
  if (s.startsWith("::ffff:")) return false;
  return true;
}
function isPublicIp(ip) {
  const v = net.isIP(String(ip).replace(/^\[|\]$/g, ""));
  if (v === 4) return ipv4Public(ip);
  if (v === 6) return ipv6Public(ip);
  return false;
}
// Used by http(s).request: resolve the name, and refuse if any address it gives is not public.
function safeLookup(hostname, options, cb) {
  if (typeof options === "function") { cb = options; options = {}; }
  dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return cb(err);
    if (!addrs.length || addrs.some((a) => !isPublicIp(a.address))) return cb(new FetchError(`${hostname} is not a public address`, "PRIVATE"));
    if (options.all) return cb(null, addrs);
    cb(null, addrs[0].address, addrs[0].family);
  });
}
// A link people may ask us to read: http(s), a real host name, the usual ports, no passwords inside.
function checkUrl(u) {
  let url;
  try { url = u instanceof URL ? u : new URL(String(u)); } catch { throw new FetchError("That link doesn't look right.", "BAD_URL"); }
  if (!/^https?:$/.test(url.protocol)) throw new FetchError("Only web links (http or https) can be read.", "BAD_URL");
  if (url.username || url.password) throw new FetchError("That link doesn't look right.", "BAD_URL");
  if (url.port && !["80", "443", "8080", "8443"].includes(url.port)) throw new FetchError("That link doesn't look right.", "BAD_URL");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) { if (!isPublicIp(host)) throw new FetchError("That link points inside a private network.", "PRIVATE"); }
  else if (!host.includes(".") || /\.(local|localhost|internal|lan|home|corp|intranet|svc|cluster\.local)$/i.test(host) || /^localhost$/i.test(host)) throw new FetchError("That link points inside a private network.", "PRIVATE");
  return url;
}

// ---------- one request ----------
function requestOnce(url, { headers, timeout, maxBytes, method = "GET", body }) {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(url, { method, headers, lookup: safeLookup, timeout, agent: false }, (res) => {
      const enc = String(res.headers["content-encoding"] || "").toLowerCase().trim();
      let stream = res;
      if (enc === "gzip" || enc === "x-gzip") stream = res.pipe(zlib.createGunzip());
      else if (enc === "deflate") stream = res.pipe(zlib.createInflate());
      else if (enc === "br") stream = res.pipe(zlib.createBrotliDecompress());
      const chunks = []; let size = 0, cut = false;
      const done = () => resolve({ status: res.statusCode || 0, headers: res.headers, body: Buffer.concat(chunks), cut });
      stream.on("data", (c) => {
        if (cut) return;
        size += c.length;
        if (size > maxBytes) { chunks.push(c.subarray(0, c.length - (size - maxBytes))); cut = true; res.destroy(); done(); }
        else chunks.push(c);
      });
      stream.on("end", () => { if (!cut) done(); });
      stream.on("error", (e) => { if (!cut) { chunks.length ? done() : reject(e); } });
      res.on("error", (e) => { if (!cut) reject(e); });
    });
    req.on("timeout", () => req.destroy(new FetchError("The website took too long to answer.", "TIMEOUT")));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

// GET a URL, following up to 6 redirects (each one checked), with a cookie jar for the redirect chain.
// Returns { status, url (final), headers, body (Buffer), cut }.
async function fetchUrl(input, opts = {}) {
  const { headers = PAGE_HEADERS, timeout = 12000, maxBytes = 5_000_000, maxRedirects = 6 } = opts;
  let url = checkUrl(input);
  const deadline = Date.now() + (opts.total || timeout * 1.6);
  const jar = new Map();
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const left = deadline - Date.now();
    if (left <= 300) throw new FetchError("The website took too long to answer.", "TIMEOUT");
    const h = { ...headers, Host: url.host };
    if (jar.size) h.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await requestOnce(url, { headers: h, timeout: Math.min(timeout, left), maxBytes });
    for (const c of [].concat(res.headers["set-cookie"] || [])) { const m = /^\s*([^=;\s]+)=([^;]*)/.exec(c); if (m) jar.set(m[1], m[2]); }
    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      let next;
      try { next = new URL(res.headers.location, url); } catch { throw new FetchError("The website sent a broken redirect.", "BAD_REDIRECT"); }
      url = checkUrl(next);
      continue;
    }
    return { ...res, url: url.toString() };
  }
  throw new FetchError("The website kept redirecting.", "TOO_MANY_REDIRECTS");
}

// The page as text, decoded with the character set it says it uses (header, then <meta>, then UTF-8).
function decodeBody(buf, contentType = "") {
  let cs = (/charset\s*=\s*["']?([\w-]+)/i.exec(contentType) || [])[1];
  if (!cs) {
    const head = buf.subarray(0, 4096).toString("latin1");
    cs = (/<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head) || [])[1];
  }
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) cs = "utf-8";
  cs = (cs || "utf-8").toLowerCase();
  if (cs === "utf8") cs = "utf-8";
  try { return new TextDecoder(cs).decode(buf); } catch { return buf.toString("utf8"); }
}

async function fetchPage(url, opts = {}) {
  const res = await fetchUrl(url, opts);
  const type = String(res.headers["content-type"] || "");
  return { status: res.status, url: res.url, type, text: decodeBody(res.body, type), cut: res.cut };
}
async function fetchJson(url, opts = {}) {
  const res = await fetchUrl(url, { ...opts, headers: { "User-Agent": UA, "Accept": "application/json", "Accept-Encoding": "gzip, deflate, br", ...(opts.headers || {}) } });
  if (res.status !== 200) throw new FetchError(`HTTP ${res.status}`, "HTTP", res.status);
  try { return JSON.parse(decodeBody(res.body, String(res.headers["content-type"] || ""))); } catch { throw new FetchError("Not JSON", "BAD_JSON"); }
}

// A picture: checked by its first bytes, not by what the server claims it is.
function imageType(buf) {
  if (buf.length < 12) return "";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf[0] === 0x89 && buf.toString("latin1", 1, 4) === "PNG") return "png";
  if (buf.toString("latin1", 0, 4) === "GIF8") return "gif";
  if (buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") return "webp";
  if (buf.toString("latin1", 4, 8) === "ftyp" && /^(avif|avis)$/.test(buf.toString("latin1", 8, 12))) return "avif";
  return "";
}
async function fetchImage(url, { referer } = {}) {
  const res = await fetchUrl(url, {
    headers: { "User-Agent": UA, "Accept": "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8", "Accept-Encoding": "gzip, deflate, br", ...(referer ? { Referer: referer } : {}) },
    timeout: 12000, maxBytes: 8_000_000,
  });
  if (res.status !== 200 || res.cut) return null;
  const ext = imageType(res.body);
  if (!ext || res.body.length < 1000) return null;
  return { ext, body: res.body };
}

module.exports = { fetchUrl, fetchPage, fetchJson, fetchImage, checkUrl, isPublicIp, safeLookup, decodeBody, imageType, FetchError, UA, PAGE_HEADERS };
