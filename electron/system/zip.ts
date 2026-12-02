/**
 * A zip file, written one entry at a time straight to disk.
 *
 * The problem report is the only thing in the app that needs an archive, and it
 * needs very little of the format: named files, deflated, readable by Windows
 * Explorer and every unzip tool. That is about a hundred lines, and writing them
 * is cheaper than a dependency — every package added here has to get through the
 * install-script gate and the hardened build before it does anything.
 *
 * Entries are written as they are added, so nothing bigger than one file is ever
 * held in memory. No ZIP64: the report is capped far below 4 GB and 65,535
 * entries, and `add` refuses rather than write an archive nothing can open.
 */

import fs from 'node:fs';
import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

interface Entry {
  name: Buffer;
  crc: number;
  packed: number;
  size: number;
  offset: number;
  method: number;
  time: number;
  date: number;
}

const MAX_BYTES = 0xfffffffe;
const MAX_ENTRIES = 0xfffe;

/** Already-compressed formats: deflating them again costs time and saves nothing. */
const STORED = /\.(png|jpe?g|webp|zip|gz)$/i;

export class ZipWriter {
  private fd: number;
  private offset = 0;
  private entries: Entry[] = [];
  private closed = false;

  constructor(file: string) {
    this.fd = fs.openSync(file, 'w');
  }

  get count(): number {
    return this.entries.length;
  }

  get bytes(): number {
    return this.offset;
  }

  private put(buf: Buffer): void {
    fs.writeSync(this.fd, buf);
    this.offset += buf.length;
  }

  /** Add one file. `name` uses forward slashes; `when` is its modified time. */
  add(name: string, data: Buffer | string, when: Date = new Date()): void {
    if (this.closed) throw new Error('The archive is already closed.');
    const raw = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
    const clean = name.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!clean || clean.split('/').includes('..')) throw new Error(`Not a usable archive path: ${name}`);
    if (this.entries.length >= MAX_ENTRIES) throw new Error('Too many files for one archive.');

    let method = 8;
    let body = STORED.test(clean) || raw.length === 0 ? raw : zlib.deflateRawSync(raw, { level: 6 });
    if (body === raw || body.length >= raw.length) {
      method = 0;
      body = raw;
    }
    if (this.offset + body.length + 30 + clean.length > MAX_BYTES) throw new Error('The archive would be larger than a zip can hold.');

    const nameBuf = Buffer.from(clean, 'utf8');
    const y = Math.max(1980, when.getFullYear());
    const e: Entry = {
      name: nameBuf,
      crc: crc32(raw),
      packed: body.length,
      size: raw.length,
      offset: this.offset,
      method,
      time: (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1),
      date: ((y - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate(),
    };

    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(0x0800, 6); // names are UTF-8
    h.writeUInt16LE(e.method, 8);
    h.writeUInt16LE(e.time, 10);
    h.writeUInt16LE(e.date, 12);
    h.writeUInt32LE(e.crc, 14);
    h.writeUInt32LE(e.packed, 18);
    h.writeUInt32LE(e.size, 22);
    h.writeUInt16LE(nameBuf.length, 26);
    h.writeUInt16LE(0, 28);
    this.put(h);
    this.put(nameBuf);
    this.put(body);
    this.entries.push(e);
  }

  /** Add a file from disk, or only its last `tailBytes`. False when it could not be read. */
  addFile(name: string, file: string, tailBytes = 0): boolean {
    try {
      const st = fs.statSync(file);
      if (!st.isFile()) return false;
      let data: Buffer;
      if (tailBytes > 0 && st.size > tailBytes) {
        const fd = fs.openSync(file, 'r');
        try {
          data = Buffer.alloc(tailBytes);
          fs.readSync(fd, data, 0, tailBytes, st.size - tailBytes);
        } finally {
          fs.closeSync(fd);
        }
        // Start on a line boundary, so a truncated JSONL or log still parses.
        const nl = data.indexOf(0x0a);
        if (nl >= 0 && nl < data.length - 1) data = data.subarray(nl + 1);
      } else {
        data = fs.readFileSync(file);
      }
      this.add(name, data, st.mtime);
      return true;
    } catch {
      return false;
    }
  }

  close(): { files: number; bytes: number } {
    if (this.closed) return { files: this.entries.length, bytes: this.offset };
    const start = this.offset;
    for (const e of this.entries) {
      const c = Buffer.alloc(46);
      c.writeUInt32LE(0x02014b50, 0);
      c.writeUInt16LE(20, 4);
      c.writeUInt16LE(20, 6);
      c.writeUInt16LE(0x0800, 8);
      c.writeUInt16LE(e.method, 10);
      c.writeUInt16LE(e.time, 12);
      c.writeUInt16LE(e.date, 14);
      c.writeUInt32LE(e.crc, 16);
      c.writeUInt32LE(e.packed, 20);
      c.writeUInt32LE(e.size, 24);
      c.writeUInt16LE(e.name.length, 28);
      c.writeUInt32LE(e.offset, 42);
      this.put(c);
      this.put(e.name);
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(this.entries.length, 8);
    end.writeUInt16LE(this.entries.length, 10);
    end.writeUInt32LE(this.offset - start, 12);
    end.writeUInt32LE(start, 16);
    this.put(end);
    fs.closeSync(this.fd);
    this.closed = true;
    return { files: this.entries.length, bytes: this.offset };
  }

  /** Give up: close the handle without finishing the archive. */
  abort(): void {
    if (this.closed) return;
    try {
      fs.closeSync(this.fd);
    } catch {
      /* already gone */
    }
    this.closed = true;
  }
}
