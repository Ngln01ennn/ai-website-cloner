#!/usr/bin/env node
/**
 * From the app root: node scripts/download-asset.mjs path/to/assets.json
 * {"site":"example-com","assets":[
 *   {"url":"https://example.com/photo.png","filename":"images/photo.png"}
 * ]}
 *
 * Node >=24; no shell, dependencies, authentication, cookies or proxy settings.
 * Uses DNS A/AAAA answers, not hosts-file overrides; DNS work is cancelable.
 * Limits: 50 assets, 10 MiB each, 5 redirects each, 30s for the whole manifest.
 * Only the media/font types below are accepted (extension + MIME + file header).
 * SVG, HTML, JS, CSS and unknown formats are deliberately unsupported. This is
 * NOT a sanitizer or a guarantee against malicious media/font decoder inputs.
 * Review licensing and content before serving downloaded files.
 *
 * Existing files and symlink/junction path components are never accepted.
 * Requires a trusted app root/filesystem: portable Node APIs cannot defend
 * against a hostile local process replacing directories during the operation.
 * Successes before a later failure remain; the manifest is not a transaction.
 */
import dns from "node:dns/promises";
import { randomUUID } from "node:crypto";
import { link, lstat, mkdir, open, realpath, unlink } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";

const MAX_BYTES = 10 * 1024 * 1024;
const TIMEOUT_MS = 30_000;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const starts = (bytes, hex) => bytes.subarray(0, hex.length / 2).toString("hex") === hex;
const textAt = (bytes, offset, text) => bytes.subarray(offset, offset + text.length).toString("latin1") === text;
const riff = (kind) => (bytes) => textAt(bytes, 0, "RIFF") && textAt(bytes, 8, kind);
const formats = {
  ".png": ["image/png", (b) => starts(b, "89504e470d0a1a0a")],
  ".jpg": ["image/jpeg", (b) => starts(b, "ffd8ff")],
  ".jpeg": ["image/jpeg", (b) => starts(b, "ffd8ff")],
  ".gif": ["image/gif", (b) => textAt(b, 0, "GIF87a") || textAt(b, 0, "GIF89a")],
  ".webp": ["image/webp", riff("WEBP")],
  ".avif": ["image/avif", (b) => textAt(b, 4, "ftyp") && (textAt(b, 8, "avif") || textAt(b, 8, "avis"))],
  ".woff": ["font/woff", (b) => textAt(b, 0, "wOFF")],
  ".woff2": ["font/woff2", (b) => textAt(b, 0, "wOF2")],
  ".ttf": ["font/ttf", (b) => starts(b, "00010000")],
  ".otf": ["font/otf", (b) => textAt(b, 0, "OTTO")],
  ".mp3": ["audio/mpeg", (b) => textAt(b, 0, "ID3") || (b[0] === 255 && (b[1] & 224) === 224)],
  ".mp4": ["video/mp4", (b) => textAt(b, 4, "ftyp")],
  ".webm": ["video/webm", (b) => starts(b, "1a45dfa3")],
  ".ogg": ["audio/ogg", (b) => textAt(b, 0, "OggS")],
  ".wav": ["audio/wav", riff("WAVE")],
};

function safeSegment(segment) {
  return typeof segment === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(segment)
    && !segment.endsWith(".") && !RESERVED.test(segment);
}

function safeUrl(value) {
  if (typeof value !== "string" || value.length > 8192 || /[\u0000-\u0020\u007f\\]/u.test(value)) {
    throw new Error("URL must be an explicit HTTP(S) URL without whitespace or backslashes");
  }
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("Only HTTP(S) URLs without credentials are allowed");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "");
  if (host === "localhost" || host.endsWith(".localhost")) {
    throw new Error("Only public unicast destinations are allowed");
  }
  return url;
}

// Conservative exclusions of special-use ranges; not an allow-all-except-RFC1918
// test. IPv6 is limited to global unicast, excluding transition/special ranges.
function publicAddress(address) {
  if (isIP(address) === 4) {
    const [a, b, c] = address.split(".").map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99)))
      || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100)))
      || (a === 203 && b === 0 && c === 113));
  }
  if (isIP(address) === 6) {
    const [a, b] = address.split(":").slice(0, 2).map((part) => parseInt(part || "0", 16));
    return a >= 0x2000 && a <= 0x3fff && a !== 0x2002 && a !== 0x3fff
      && !(a === 0x2001 && (b < 0x200 || b === 0xdb8));
  }
  return false;
}

function validateManifest(manifest) {
  if (!manifest || typeof manifest.site !== "string"
    || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(manifest.site)
    || manifest.site.length > 63 || !safeSegment(manifest.site)) {
    throw new Error("Manifest needs a safe lowercase site slug (letters, digits, hyphens; no reserved names)");
  }
  if (!Array.isArray(manifest.assets) || manifest.assets.length < 1 || manifest.assets.length > 50) {
    throw new Error("Manifest must contain 1 to 50 assets");
  }
  const seen = new Set();
  return manifest.assets.map((asset) => {
    if (!asset || typeof asset.filename !== "string" || asset.filename.length > 200
      || asset.filename.split("/").length > 8 || !asset.filename.split("/").every(safeSegment)) {
      throw new Error("Asset filename must be a safe relative slash-separated path");
    }
    const key = asset.filename.toLowerCase();
    if (seen.has(key)) throw new Error("Duplicate output filename");
    seen.add(key);
    const format = formats[path.extname(key)];
    if (!format) throw new Error("Unsupported output extension; active content is not allowed");
    return { filename: asset.filename, url: safeUrl(asset.url), format };
  });
}

async function abortable(promise, signal) {
  signal.throwIfAborted();
  let listener;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      listener = () => reject(signal.reason);
      signal.addEventListener("abort", listener, { once: true });
    })]);
  } finally {
    signal.removeEventListener("abort", listener);
  }
}

async function lookupHost(host, _options, signal) {
  // OS getaddrinfo (dns.lookup) cannot be canceled and can keep the CLI alive
  // beyond its deadline. A fresh resolver can cancel both A and AAAA queries.
  const resolver = new dns.Resolver();
  const cancel = () => resolver.cancel();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const answers = await Promise.all([["resolve4", 4], ["resolve6", 6]].map(async ([method, family]) => {
      try {
        return (await resolver[method](host)).map((address) => ({ address, family }));
      } catch (error) {
        if (["ENODATA", "ENOTFOUND"].includes(error.code)) return [];
        throw error;
      }
    }));
    return answers.flat();
  } finally {
    signal.removeEventListener("abort", cancel);
    resolver.cancel();
  }
}

async function pinnedLookup(url, lookup, signal) {
  signal.throwIfAborted();
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const family = isIP(host);
  const answers = family ? [{ address: host, family }]
    : await abortable(lookup(host, { all: true, verbatim: true }, signal), signal);
  signal.throwIfAborted();
  if (!Array.isArray(answers) || !answers.length || !answers.every((a) => publicAddress(a.address))) {
    throw new Error("Only public unicast DNS/IP destinations are allowed");
  }
  const selected = answers[0];
  // Never resolve again in the transport: pin this validated answer even when
  // Node asks for all addresses (Happy Eyeballs). No pooled sockets across hops.
  return (_host, options, callback) => options.all
    ? callback(null, [{ address: selected.address, family: isIP(selected.address) }])
    : callback(null, selected.address, isIP(selected.address));
}

async function receive(initialUrl, format, { lookup, signal, maxBytes }) {
  let url = initialUrl;
  for (let redirects = 0; ; redirects++) {
    const pinned = await pinnedLookup(url, lookup, signal);
    const response = await new Promise((resolve, reject) => {
      const transport = url.protocol === "https:" ? https : http;
      const request = transport.get(url, {
        lookup: pinned, agent: false, signal,
        headers: { Accept: format[0], "Accept-Encoding": "identity" },
        maxHeaderSize: 16 * 1024,
      }, resolve);
      request.on("error", reject);
    });
    try {
      if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
        if (redirects >= 5 || !response.headers.location) throw new Error("Redirect limit or missing Location");
        url = safeUrl(new URL(response.headers.location, url).href);
        continue;
      }
      if (response.statusCode !== 200) throw new Error("Asset response must be HTTP 200");
      const mime = response.headers["content-type"]?.split(";")[0].trim().toLowerCase();
      if (mime !== format[0]) throw new Error("Unexpected content type (active/unknown content rejected)");
      if (response.headers["content-encoding"] && response.headers["content-encoding"] !== "identity") {
        throw new Error("Compressed transfer content is not allowed");
      }
      const length = response.headers["content-length"];
      if (length !== undefined && (!/^\d+$/.test(length) || Number(length) > maxBytes)) {
        throw new Error("Asset exceeds byte limit");
      }
      const chunks = [];
      let bytes = 0;
      for await (const chunk of response) {
        signal.throwIfAborted();
        bytes += chunk.length;
        if (bytes > maxBytes) throw new Error("Asset exceeds byte limit");
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks, bytes);
      if (!format[1](body)) throw new Error("File header does not match the output format");
      return body;
    } finally {
      response.destroy(); // Do not consume unbounded redirect/error bodies.
    }
  }
}

async function directory(root, parts) {
  let current = root;
  for (const part of parts) {
    current = path.join(current, part);
    await mkdir(current).catch((error) => { if (error.code !== "EEXIST") throw error; });
    const stat = await lstat(current);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new Error("Output path must contain only real directories, not symlinks/junctions");
    }
  }
  return current;
}

/**
 * Public programmatic API. Options are TRUSTED caller dependencies, not manifest
 * input; lookup is injectable for deterministic offline tests. Limit overrides
 * can only reduce the CLI's caps. Run from the intended app root.
 */
export async function downloadAssets(manifest, {
  root = process.cwd(), lookup = lookupHost, maxBytes = MAX_BYTES, timeoutMs = TIMEOUT_MS,
} = {}) {
  const assets = validateManifest(manifest);
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_BYTES
    || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > TIMEOUT_MS) {
    throw new Error("Limit overrides must be positive integers within the default caps");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("Download deadline exceeded")), timeoutMs);
  const { signal } = controller;
  try {
    const trustedRoot = await realpath(root);
    const outputs = [];
    for (const asset of assets) {
      signal.throwIfAborted();
      const parts = asset.filename.split("/");
      const parent = await directory(trustedRoot, ["public", "sites", manifest.site, ...parts.slice(0, -1)]);
      const target = path.join(parent, parts.at(-1));
      // Reject existing files, directories, hardlinks and dangling symlinks.
      await lstat(target).then(() => { throw new Error("Output already exists; refusing to overwrite"); },
        (error) => { if (error.code !== "ENOENT") throw error; });
      const body = await receive(asset.url, asset.format, { lookup, signal, maxBytes });
      signal.throwIfAborted();
      const temporary = path.join(parent, `.asset-${randomUUID()}.tmp`);
      const handle = await open(temporary, "wx", 0o600);
      try {
        await handle.writeFile(body);
        await handle.close();
        signal.throwIfAborted();
        // Unlike rename, hard-link publication fails if the destination exists.
        // Both names are in the same directory/filesystem; no fallback clobber.
        await link(temporary, target);
        outputs.push(path.relative(trustedRoot, target));
      } finally {
        await handle.close();
        await unlink(temporary);
      }
    }
    return outputs;
  } finally {
    clearTimeout(timer);
  }
}

async function main(args) {
  if (args.length !== 1 || args[0] === "--help") {
    console.log('Usage: node scripts/download-asset.mjs assets.json\n'
      + '{"site":"example-com","assets":[{"url":"https://example.com/photo.png","filename":"images/photo.png"}]}\n'
      + "Run from the app root. No overwrite. 50 assets; 10 MiB/file; 5 redirects/file; 30s total.\n"
      + "Raster images, fonts, audio/video only; extension + MIME + header checks, NOT sanitization.\n"
      + "No SVG/HTML/JS/CSS. Trusted local filesystem required. Earlier successes remain on failure.");
    if (args[0] !== "--help") process.exitCode = 1;
    return;
  }
  const handle = await open(args[0], "r");
  let manifest;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > 64 * 1024) throw new Error("Manifest must be a regular JSON file <=64 KiB");
    const buffer = Buffer.alloc(64 * 1024 + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > 64 * 1024) throw new Error("Manifest exceeds 64 KiB");
    manifest = JSON.parse(buffer.subarray(0, bytesRead).toString("utf8"));
  } finally {
    await handle.close();
  }
  for (const output of await downloadAssets(manifest)) console.log(`Saved ${output}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`Download failed: ${error.message}`);
    process.exitCode = 1;
  });
}
