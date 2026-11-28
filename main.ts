// news-image-20261128 — "The Saturday Globe" front page for 28 November 2026.
// Copies the bundled entry.png to the output directory, after validating it
// is a complete image within the make.fun size limits. Deterministic: no
// network, no randomness, no timestamps — two runs write identical bytes.

import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const MAX_BYTES = 1024 * 1024; // 1 MiB
const MAX_DIM = 1024;

const here = dirname(fileURLToPath(import.meta.url));
const SOURCE = join(here, "entry.png");

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

// Parse width/height from a PNG's IHDR chunk, and confirm the file is
// complete (it must end with a valid IEND chunk). Throws on malformed input.
function pngDimensions(buf) {
  const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error("not a PNG file (bad signature)");
  }
  if (buf.toString("ascii", 12, 16) !== "IHDR") {
    throw new Error("not a PNG file (first chunk is not IHDR)");
  }
  // A complete PNG ends with the 12-byte IEND chunk: length 0, "IEND", CRC.
  const tail = buf.subarray(buf.length - 12);
  if (tail.readUInt32BE(0) !== 0 || tail.toString("ascii", 4, 8) !== "IEND") {
    throw new Error("truncated PNG (no IEND chunk at end of file)");
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

// Parse width/height from a JPEG's first SOF marker. Throws on malformed input.
function jpegDimensions(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    throw new Error("not a JPEG file (bad SOI marker)");
  }
  let off = 2;
  while (off + 9 <= buf.length) {
    if (buf[off] !== 0xff) throw new Error("not a JPEG file (bad marker prefix)");
    const marker = buf[off + 1];
    const len = buf.readUInt16BE(off + 2);
    if (len < 2 || off + 2 + len > buf.length) throw new Error("truncated JPEG segment");
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { width: buf.readUInt16BE(off + 7), height: buf.readUInt16BE(off + 5) };
    }
    off += 2 + len;
  }
  throw new Error("no SOF marker found in JPEG");
}

// A complete JPEG ends with the EOI marker (0xFFD9) as its last two bytes.
function jpegComplete(buf) {
  return buf.length >= 2 && buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9;
}

// The entry file is always named entry.png, but its bytes may be a PNG or a
// JPEG: the first bytes tell them apart, and either form is validated here.
function validate(buf) {
  if (buf.length === 0) fail("entry image is empty");
  if (buf.length > MAX_BYTES) {
    fail(`entry image is ${buf.length} bytes, over the ${MAX_BYTES} byte limit`);
  }
  const isPng = buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50;
  let dims;
  try {
    if (isPng) {
      dims = pngDimensions(buf);
    } else {
      dims = jpegDimensions(buf);
      if (!jpegComplete(buf)) throw new Error("truncated JPEG (no EOI marker at end of file)");
    }
  } catch (e) {
    fail(`entry image failed validation: ${e.message}`);
  }
  if (dims.width > MAX_DIM || dims.height > MAX_DIM) {
    fail(`entry image is ${dims.width}x${dims.height}, over the ${MAX_DIM}x${MAX_DIM} limit`);
  }
  if (dims.width === 0 || dims.height === 0) fail("entry image has a zero dimension");
  return dims;
}

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

const outDir = resolve(process.env.MAKEFUN_OUTPUT_DIR || "output");
const outPath = join(outDir, "entry.png");

let source;
try {
  source = readFileSync(SOURCE);
} catch {
  fail(`could not read bundled entry image: ${SOURCE}`);
}
const dims = validate(source);
const expectedHash = sha256(source);

mkdirSync(outDir, { recursive: true });
copyFileSync(SOURCE, outPath);

// Re-check the bytes after copying: the output must be byte-identical.
const written = readFileSync(outPath);
if (!written.equals(source)) {
  fail("output differs from the bundled entry image after copying");
}
if (sha256(written) !== expectedHash) {
  fail("output hash does not match the bundled entry image");
}

console.log(
  `wrote ${outPath} (${dims.width}x${dims.height}, ${written.length} bytes, sha256 ${expectedHash})`
);
