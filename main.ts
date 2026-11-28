// news-image-20261128 — "The Saturday Globe" front page, 28 November 2026.
// Runner for the entry: it checks the bundled front-page image and writes
// an identical copy to the output directory. Nothing is fetched, nothing is
// random, nothing is stamped with a time, so repeated runs agree byte for
// byte.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath as pathOf } from "node:url";
import { createHash as hashOf } from "node:crypto";

const BYTE_CAP = 1 << 20; // one mebibyte, the competition's file cap
const SIDE_CAP = 1024; // longest side allowed, in pixels

const IMAGE_PATH = join(dirname(pathOf(import.meta.url)), "entry.png");

function abort(reason: string): never {
  console.error(`entry rejected: ${reason}`);
  throw new Error(reason);
}

// Read the size out of a PNG header and insist the file runs through to
// its closing IEND chunk; anything shorter or scrambled is rejected.
function pngSize(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < signature.length; i += 1) {
    if (bytes[i] !== signature[i]) {
      abort("bytes do not open with the PNG signature");
    }
  }
  if (bytes.length < 33) abort("file too short to hold a PNG header");
  if (view.getUint32(12) !== 0x49484452) abort("first chunk is not IHDR");
  const tail = bytes.subarray(bytes.length - 12);
  const tailView = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  if (tailView.getUint32(0) !== 0 || tailView.getUint32(4) !== 0x49454e44) {
    abort("file does not end with a whole IEND chunk");
  }
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

// Read the size out of a JPEG's first frame header; the end-of-image
// marker is checked separately by the caller.
function jpegSize(bytes: Uint8Array): { width: number; height: number } {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    abort("bytes do not open with the JPEG start marker");
  }
  let cursor = 2;
  // A frame header needs nine bytes from the cursor (marker, length,
  // precision, height, width); allow one that ends exactly at the file end.
  while (cursor + 9 <= bytes.length) {
    if (bytes[cursor] !== 0xff) abort("broken JPEG marker prefix");
    const marker = bytes[cursor + 1];
    const segment = (bytes[cursor + 2] << 8) | bytes[cursor + 3];
    if (segment < 2 || cursor + 2 + segment > bytes.length) {
      abort("JPEG segment runs past the end of the file");
    }
    const isFrame = marker >= 0xc0 && marker <= 0xcf;
    const excluded = marker === 0xc4 || marker === 0xc8 || marker === 0xcc;
    if (isFrame && !excluded) {
      const height = (bytes[cursor + 5] << 8) | bytes[cursor + 6];
      const width = (bytes[cursor + 7] << 8) | bytes[cursor + 8];
      return { width, height };
    }
    cursor += 2 + segment;
  }
  abort("no JPEG frame header found");
}

// The entry file is always named entry.png, but its bytes may be a PNG or a
// JPEG: the first bytes tell them apart, and either form is validated here.
function checkImage(bytes: Uint8Array): { width: number; height: number } {
  if (bytes.length === 0) abort("bundled image is empty");
  if (bytes.length > BYTE_CAP) {
    abort(`bundled image is ${bytes.length} bytes, over the ${BYTE_CAP} cap`);
  }
  const looksPng = bytes[0] === 0x89 && bytes[1] === 0x50;
  const size = looksPng ? pngSize(bytes) : jpegSize(bytes);
  if (!looksPng) {
    const lastTwo = bytes.subarray(bytes.length - 2);
    if (lastTwo[0] !== 0xff || lastTwo[1] !== 0xd9) {
      abort("JPEG is missing its end-of-image marker");
    }
  }
  if (size.width > SIDE_CAP || size.height > SIDE_CAP) {
    abort(`image is ${size.width}x${size.height}, over the ${SIDE_CAP} cap`);
  }
  if (size.width === 0 || size.height === 0) abort("image has a zero side");
  return size;
}

const bundled = readFileSync(IMAGE_PATH);
const size = checkImage(bundled);
const digest = hashOf("sha256").update(bundled).digest("hex");

const destDir = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? "output");
const destPath = join(destDir, "entry.png");
mkdirSync(destDir, { recursive: true });
writeFileSync(destPath, bundled);

// The placed copy must be byte-identical to the bundled image.
const placed = readFileSync(destPath);
if (!placed.equals(bundled)) abort("placed copy differs from the bundled image");
if (hashOf("sha256").update(placed).digest("hex") !== digest) {
  abort("placed copy hash differs from the bundled image");
}

console.log(
  `entry.png -> ${destPath} [${size.width}x${size.height}, ${placed.length} bytes, sha256 ${digest}]`
);
