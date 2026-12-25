// Design guard (docs/fase-4/PLAN.md, 4.0B). Static: it reads the source text and never renders a screen.
//   - No new colour literals in src/. The existing ones are listed per file in helpers/colorLiteralBaseline.json, a list
//     that only shrinks: removing a literal from the code requires removing it from the list too. Adding a
//     literal together with its entry passes: only the review of that file's diff catches it. src/shared/theme/ is
//     excluded, because it is where the colour tokens live (stage 4.4).
//   - The contrast function, with seeded cases, and the contrast of the tokens of src/shared/theme/ (stage 4.4A).
import { colors, motion, typography, type ColorTokens } from '../src/shared/theme';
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

type Role = keyof ColorTokens;
type Pair = [foreground: Role, surface: Role, minimum: number];

const TEXT = 4.5;
const LARGE_TEXT_OR_ICON = 3;
const surfaces: Role[] = ['surface', 'surfaceContainer', 'surfaceContainerHigh'];
const textOnSurfaces: Role[] = ['onSurface', 'onSurfaceVariant', 'primary', 'tertiary', 'error'];

// Same pairs as the design system skill (references/tokens.md). The suite sees a role left out, not a pair: removing one
// from here, or a role from glassLabels, is only caught by the review of this diff.
const pairs: Pair[] = [
  ...textOnSurfaces.flatMap(role => surfaces.map((surface): Pair => [role, surface, TEXT])),
  ...surfaces.map((surface): Pair => ['outline', surface, LARGE_TEXT_OR_ICON]),
  ['onPrimary', 'primary', TEXT],
  ['onPrimaryContainer', 'primaryContainer', TEXT],
  ['onPrimaryContainerVariant', 'primaryContainer', TEXT],
  ['onDebtContainer', 'debtContainer', TEXT],
  ['onError', 'error', TEXT],
];
const glassLabels: Role[] = ['primary', 'onSurface'];
// No minimum: they carry no text and never identify a control on their own.
const decorative: Role[] = ['outlineVariant', 'scrim', 'glassOutline'];

function failures(tokens: ColorTokens): string[] {
  return pairs
    .filter(([foreground, surface, minimum]) => contrastRatio(tokens[foreground], tokens[surface]) < minimum)
    .map(([foreground, surface]) => `${foreground} on ${surface}`);
}

// Every grey, not only black and white: the worst backdrop is an end of the range only while the label stays on one side of it.
function worstOnGlass(label: string, glass: string): number {
  return Math.min(
    ...Array.from({ length: 256 }, (_, grey) => contrastRatio(label, glass, `rgb(${grey}, ${grey}, ${grey})`)),
  );
}

describe('theme tokens', () => {
  test.each(['light', 'dark'] as const)('%s: every pair of roles reaches its minimum', theme => {
    expect(failures(colors[theme])).toEqual([]);
  });

  test.each(['light', 'dark'] as const)('%s: active and inactive labels read on glass over any backdrop', theme => {
    for (const role of glassLabels) {
      expect(worstOnGlass(colors[theme][role], colors[theme].glass)).toBeGreaterThanOrEqual(TEXT);
    }
  });

  test('every role is measured or listed as decorative', () => {
    const covered = new Set<Role>([...pairs.flatMap(([a, b]) => [a, b]), ...glassLabels, 'glass', ...decorative]);
    for (const theme of [colors.light, colors.dark]) {
      expect(Object.keys(theme).sort()).toEqual([...covered].sort());
    }
  });

  test('seeded: the old green and a thinner glass are rejected', () => {
    expect(failures({ ...colors.light, tertiary: '#00e475' })).toEqual(surfaces.map(role => `tertiary on ${role}`));
    expect(worstOnGlass(colors.light.primary, 'rgba(255, 255, 255, 0.84)')).toBeLessThan(TEXT);
    expect(worstOnGlass(colors.dark.primary, 'rgba(28, 29, 37, 0.76)')).toBeLessThan(TEXT);
  });

  test('springs carry the damping coefficient of Animated, not the Material ratio', () => {
    for (const [springs, ratio] of [[motion.spatial, 0.9], [motion.effects, 1]] as const) {
      for (const { damping, mass, stiffness } of Object.values(springs)) {
        expect(damping / (2 * Math.sqrt(stiffness * mass))).toBeCloseTo(ratio, 10);
      }
    }
  });

  test('every font family has its file: Android falls back to the system font without warning', () => {
    const fonts: string[] = fs.readdirSync(path.join(root, 'android/app/src/main/assets/fonts'));
    for (const { fontFamily } of Object.values(typography)) {
      expect(fonts).toContain(`${fontFamily}.ttf`);
    }
  });
});
