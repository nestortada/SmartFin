// Design guard (docs/fase-4/PLAN.md, 4.0B). Static: it reads the source text and never renders a screen.
//   - No new colour literals in src/. The existing ones are listed per file in helpers/colorLiteralBaseline.json, a list
//     that only shrinks: removing a literal from the code requires removing it from the list too. Adding a
//     literal together with its entry passes: only the review of that file's diff catches it. src/shared/theme/ is
//     excluded, because it is where the colour tokens live (stage 4.4).
//   - The contrast function, with seeded cases. The contrast of the tokens is measured in 4.4, when they exist.
import { contrastRatio, parseColor } from './helpers/contrast';

const fs = require('node:fs');
const path = require('node:path');

type Literals = Record<string, number>;
const baseline: Record<string, Literals> = require('./helpers/colorLiteralBaseline.json');
const root = path.resolve();

// Quoted hex (help text such as «o #3b82f6» is not a colour), rgb()/rgba()/hsl()/hsla() calls and quoted basic colour names.
// shortcut: rarer CSS names ('tomato') and strings built from pieces (`${color}33`) are not seen; add them if they appear.
const COLOR_LITERAL =
  /(["'`])#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\1|\b(?:rgb|hsl)a?\([^)]*\)|(["'`])(?:white|black|gr[ae]y|silver|red|maroon|green|lime|olive|blue|navy|teal|aqua|cyan|yellow|gold|orange|purple|fuchsia|magenta|pink|brown)\2/gi;

function colorLiterals(source: string): Literals {
  const found: Literals = {};
  for (const match of source.match(COLOR_LITERAL) ?? []) {
    const literal = match.replace(/["'`\s]/g, '').toLowerCase();
    found[literal] = (found[literal] ?? 0) + 1;
  }
  return found;
}

function compare(file: string, current: Literals, allowed: Literals): string[] {
  return [...new Set([...Object.keys(current), ...Object.keys(allowed)])].flatMap(literal => {
    const now = current[literal] ?? 0;
    const listed = allowed[literal] ?? 0;
    if (now > listed) {
      return [`${file}: new colour literal ${literal} (${now}, ${listed} allowed). Use a theme colour instead.`];
    }
    return now < listed
      ? [`${file}: ${literal} is used ${now} times but ${listed} are listed. Lower it in colorLiteralBaseline.json.`]
      : [];
  });
}

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(
    (entry: { name: string; isDirectory: () => boolean }) => {
      const file = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        return file === 'src/shared/theme' ? [] : sourceFiles(file);
      }
      return /\.[jt]sx?$/.test(entry.name) ? [file] : [];
    },
  );
}

describe('colour literals', () => {
  test('src/ has exactly the listed literals: none new, and none listed that is already gone', () => {
    const files = sourceFiles('src');
    expect(files.length).toBeGreaterThan(100);
    const problems = [...new Set([...files, ...Object.keys(baseline)])].flatMap(file =>
      compare(
        file,
        files.includes(file) ? colorLiterals(fs.readFileSync(path.join(root, file), 'utf8')) : {},
        baseline[file] ?? {},
      ),
    );
    expect(problems).toEqual([]);
  });

  test.each([
    ['a hex colour', "color: '#ABCDEF'", '#abcdef'],
    ['a short hex colour', 'fill="#fff"', '#fff'],
    ['a hex colour with alpha', 'const tint = `#11223344`', '#11223344'],
    ['rgba with any spacing', "backgroundColor: 'rgba(1, 2,3, 0.5)'", 'rgba(1,2,3,0.5)'],
    ['a colour name', "color: isDark ? 'white' : theme.text", 'white'],
    ['hsl', "color: 'hsl(120, 50%, 50%)'", 'hsl(120,50%,50%)'],
  ])('seeded: %s is reported as new', (_name, source, literal) => {
    expect(compare('seeded.tsx', colorLiterals(source), {})).toEqual([
      expect.stringContaining(`new colour literal ${literal}`),
    ]);
  });

  test('seeded: swapping one colour for another, or adding one more use, is not hidden by the totals', () => {
    const allowed = { '#111111': 1, '#222222': 1 };
    expect(compare('seeded.tsx', colorLiterals("['#111111', '#333333']"), allowed)).toHaveLength(2);
    expect(compare('seeded.tsx', colorLiterals("['#111111', '#111111', '#222222']"), allowed)).toHaveLength(1);
    expect(compare('seeded.tsx', colorLiterals("['#222222', '#111111']"), allowed)).toEqual([]);
  });

  test('seeded: a removed literal must leave the list, and text that is not a colour is ignored', () => {
    expect(compare('seeded.tsx', {}, { '#111111': 1 })).toEqual([expect.stringContaining('Lower it')]);
    expect(colorLiterals("'Ej.: azul o #3b82f6'; '#12'; 'transparent'; theme.primary")).toEqual({});
  });
});

describe('contrastRatio', () => {
  test('matches the WCAG reference values, in either order', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#fff', '#000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#2848ee', '#2848ee')).toBe(1);
  });

  test('separates the greys on each side of the 4.5:1 limit on white', () => {
    expect(contrastRatio('#767676', '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#777777', '#ffffff')).toBeLessThan(4.5);
  });

  test('measures glass over its worst backdrop: minimum tint of 85 % in light and 73 % in dark', () => {
    expect(contrastRatio('#2848ee', 'rgba(255, 255, 255, 0.85)', '#000000')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#2848ee', 'rgba(255, 255, 255, 0.84)', '#000000')).toBeLessThan(4.5);
    expect(contrastRatio('#bbc3ff', 'rgba(18, 18, 26, 0.73)', '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#bbc3ff', 'rgba(18, 18, 26, 0.72)', '#ffffff')).toBeLessThan(4.5);
  });

  test('blends a translucent text colour with its surface', () => {
    expect(contrastRatio('rgba(0, 0, 0, 0.5)', '#ffffff')).toBeCloseTo(contrastRatio('#808080', '#ffffff'), 1);
    expect(contrastRatio('#00000000', '#ffffff')).toBe(1);
  });

  test('refuses what it cannot measure instead of returning a number', () => {
    expect(() => contrastRatio('#000000', 'rgba(255, 255, 255, 0.5)')).toThrow('opaque backdrop');
    expect(() => contrastRatio('#000000', 'rgba(255, 255, 255, 0.5)', '#ffffff80')).toThrow('opaque backdrop');
    for (const color of ['red', '#12', '#12345', 'rgb(300, 0, 0)', 'rgba(0, 0, 0, 2)', '']) {
      expect(() => parseColor(color)).toThrow();
    }
  });
});
