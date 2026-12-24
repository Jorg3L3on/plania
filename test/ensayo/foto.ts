// PLA-I125-2: reads a photo the way a case states it: which colour is where, in CSS pixels.
import assert from "node:assert/strict";
import sharp from "sharp";

const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

export class Foto {
  private constructor(
    private readonly data: Buffer,
    readonly width: number,
    readonly height: number,
    private readonly scale: number,
  ) {}
  static async de(png: Buffer, scale = 1): Promise<Foto> {
    const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    return new Foto(data, info.width / scale, info.height / scale, scale);
  }
  at(x: number, y: number): [number, number, number] {
    const w = this.width * this.scale;
    const i = (Math.floor(y * this.scale) * w + Math.floor(x * this.scale)) * 3;
    return [this.data[i]!, this.data[i + 1]!, this.data[i + 2]!];
  }
  is(x: number, y: number, hex: string, off = 6): boolean {
    const want = rgb(hex);
    return this.at(x, y).every((v, i) => Math.abs(v - want[i]!) <= off);
  }
  /** Where a colour shows down the column x: each unbroken run as [from, to). */
  runs(x: number, hex: string): [number, number][] {
    const out: [number, number][] = [];
    for (let y = 0; y < this.height; y++) {
      if (!this.is(x, y, hex)) continue;
      const last = out.at(-1);
      if (last && last[1] === y) last[1] = y + 1;
      else out.push([y, y + 1]);
    }
    return out;
  }
  shows(x: number, y: number, hex: string, what: string): void {
    assert.ok(this.is(x, y, hex), `${what}: at ${x},${y} there is rgb(${this.at(x, y).join(" ")}), not ${hex}`);
  }
}
