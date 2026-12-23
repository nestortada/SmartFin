/** WCAG 2.x contrast between the colour strings the app uses: #rgb, #rrggbb, #rrggbbaa and rgb()/rgba(). */
type Rgba = [red: number, green: number, blue: number, alpha: number];

export function parseColor(color: string): Rgba {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(color)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map(digit => digit + digit).join('') : hex;
    const channel = (start: number) => parseInt(full.slice(start, start + 2), 16);
    return [channel(0), channel(2), channel(4), full.length === 8 ? channel(6) / 255 : 1];
  }
  const channels = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(\d*\.?\d+)\s*)?\)$/i.exec(color);
  if (!channels) {
    throw new Error(`Unsupported colour: ${color}`);
  }
  const rgba: Rgba = [Number(channels[1]), Number(channels[2]), Number(channels[3]), Number(channels[4] ?? 1)];
  if (rgba[0] > 255 || rgba[1] > 255 || rgba[2] > 255 || rgba[3] > 1) {
    throw new Error(`Colour out of range: ${color}`);
  }
  return rgba;
}

function over(top: Rgba, bottom: Rgba): Rgba {
  const mix = (a: number, b: number) => a * top[3] + b * (1 - top[3]);
  return [mix(top[0], bottom[0]), mix(top[1], bottom[1]), mix(top[2], bottom[2]), 1];
}

/** Opaque colour of translucent layers, from the top one to the opaque one at the bottom. */
export function flattenColors(layers: string[]): string {
  const [bottom, ...rest] = layers.map(parseColor).reverse();
  if (!bottom || bottom[3] < 1) {
    throw new Error(`The last layer must be opaque: ${layers.join(' / ')}`);
  }
  const [red, green, blue] = rest.reduce((below, layer) => over(layer, below), bottom).map(Math.round);
  return `rgb(${red}, ${green}, ${blue})`;
}

function luminance([red, green, blue]: Rgba): number {
  const linear = (value: number) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

/**
 * Contrast ratio (1–21) of `foreground` on `surface`. A translucent surface has no contrast of its own: it needs the
 * opaque `backdrop` behind it (for glass, the worst one: black under a light tint, white under a dark one).
 */
export function contrastRatio(foreground: string, surface: string, backdrop?: string): number {
  let base = parseColor(surface);
  if (base[3] < 1) {
    const behind = backdrop === undefined ? undefined : parseColor(backdrop);
    if (!behind || behind[3] < 1) {
      throw new Error(`Translucent surface ${surface} needs an opaque backdrop`);
    }
    base = over(base, behind);
  }
  const a = luminance(over(parseColor(foreground), base));
  const b = luminance(base);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
