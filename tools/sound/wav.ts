import { readFileSync, writeFileSync } from 'node:fs';

export const RATE = 48000;

/** 16-bit mono. WAV has no padding at the ends, so loops stay seamless. */
export function writeWav(file: string, samples: Float32Array, rate = RATE): number {
  const data = Buffer.alloc(44 + samples.length * 2);
  data.write('RIFF', 0); data.writeUInt32LE(36 + samples.length * 2, 4); data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24); data.writeUInt32LE(rate * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
  data.write('data', 36); data.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i]!)) * 32767), 44 + i * 2);
  writeFileSync(file, data);
  return data.length;
}

/** Reads 16 or 24-bit PCM, first channel only. */
export function readWav(file: string): { samples: Float32Array; rate: number } {
  const data = readFileSync(file);
  if (data.toString('latin1', 0, 4) !== 'RIFF') throw new Error(`${file} is not a WAV file.`);
  let rate = 0; let channels = 1; let bits = 16;
  for (let at = 12; at + 8 <= data.length;) {
    const id = data.toString('latin1', at, at + 4);
    const size = data.readUInt32LE(at + 4);
    if (id === 'fmt ') {
      channels = data.readUInt16LE(at + 10); rate = data.readUInt32LE(at + 12); bits = data.readUInt16LE(at + 22);
    } else if (id === 'data') {
      if (bits !== 16 && bits !== 24) throw new Error(`${file} is ${bits}-bit. Save it as 16 or 24-bit.`);
      const bytes = bits / 8;
      const samples = new Float32Array(Math.floor(size / bytes / channels));
      for (let i = 0; i < samples.length; i++) samples[i] = data.readIntLE(at + 8 + i * bytes * channels, bytes) / 2 ** (bits - 1);
      return { samples, rate };
    }
    at += 8 + size + (size % 2);
  }
  throw new Error(`${file} holds no sound.`);
}
