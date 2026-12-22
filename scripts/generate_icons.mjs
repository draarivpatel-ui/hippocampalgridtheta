import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const output = Buffer.alloc(8 + data.length + 4);
  output.writeUInt32BE(data.length, 0);
  typeBuffer.copy(output, 4);
  data.copy(output, 8);
  output.writeUInt32BE(crc32(output.subarray(4, 8 + data.length)), 8 + data.length);
  return output;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function mix(a, b, amount) {
  return a + (b - a) * amount;
}

function blend(color, target, amount) {
  return [
    mix(color[0], target[0], amount),
    mix(color[1], target[1], amount),
    mix(color[2], target[2], amount),
    mix(color[3], target[3], amount)
  ];
}

function segmentDistance(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const lengthSquared = vx * vx + vy * vy;
  const t = lengthSquared === 0 ? 0 : clamp(((px - ax) * vx + (py - ay) * vy) / lengthSquared, 0, 1);
  const x = ax + t * vx;
  const y = ay + t * vy;
  return Math.hypot(px - x, py - y);
}

function paintPixel(x, y, size) {
  const aspect = 2 / size;
  const radius = Math.hypot(x, y);
  const angle = Math.atan2(y, x);
  const glow = Math.max(0, 1 - radius);
  let color = [
    7 + 12 * glow,
    13 + 23 * glow,
    24 + 34 * glow,
    255
  ];
  const hexRadius = 0.58;
  const vertices = [];
  for (let i = 0; i < 6; i += 1) {
    const a = -Math.PI / 2 + i * Math.PI / 3;
    vertices.push([hexRadius * Math.cos(a), hexRadius * Math.sin(a)]);
  }
  let edgeDistance = Infinity;
  for (let i = 0; i < 6; i += 1) {
    const a = vertices[i];
    const b = vertices[(i + 1) % 6];
    edgeDistance = Math.min(edgeDistance, segmentDistance(x, y, a[0], a[1], b[0], b[1]));
  }
  const edgeCoverage = clamp((0.034 - edgeDistance) / (aspect * 1.7), 0, 1);
  color = blend(color, [83, 225, 246, 255], edgeCoverage);
  let nodeDistance = Infinity;
  for (const vertex of vertices) nodeDistance = Math.min(nodeDistance, Math.hypot(x - vertex[0], y - vertex[1]));
  const nodeCoverage = clamp((0.062 - nodeDistance) / (aspect * 1.8), 0, 1);
  color = blend(color, [255, 177, 73, 255], nodeCoverage);
  const spokeCoverage = Math.max(0, Math.cos(angle * 6)) ** 18 * clamp((0.48 - radius) / 0.18, 0, 1) * 0.25;
  color = blend(color, [113, 241, 255, 255], spokeCoverage);
  const waveY = -0.54 + 0.075 * Math.sin((x + 0.88) * Math.PI * 3.2);
  const waveCoverage = clamp((0.026 - Math.abs(y - waveY)) / (aspect * 1.6), 0, 1);
  color = blend(color, [255, 194, 92, 255], waveCoverage);
  const centerCoverage = clamp((0.105 - radius) / (aspect * 2), 0, 1);
  color = blend(color, [238, 251, 255, 255], centerCoverage * 0.86);
  return color.map((value) => clamp(Math.round(value), 0, 255));
}

function makePng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  let offset = 0;
  for (let row = 0; row < size; row += 1) {
    raw[offset] = 0;
    offset += 1;
    for (let col = 0; col < size; col += 1) {
      const x = (col + 0.5) * 2 / size - 1;
      const y = 1 - (row + 0.5) * 2 / size;
      const rgba = paintPixel(x, y, size);
      raw[offset] = rgba[0];
      raw[offset + 1] = rgba[1];
      raw[offset + 2] = rgba[2];
      raw[offset + 3] = rgba[3];
      offset += 4;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

for (const size of [192, 512]) {
  const target = join(root, 'assets', 'icon-' + size + '.png');
  writeFileSync(target, makePng(size));
  console.log('wrote ' + target);
}
