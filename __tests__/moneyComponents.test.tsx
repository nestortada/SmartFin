// Phase 4, stage 4.4B2: MoneyText, MoneyField and the fit they share. Real components with react-test-renderer. The widths are
// simulated (`textWidth`), because Jest measures no text: the real font is only checked on a device.
import React, { Profiler, useState } from 'react';
import { AccessibilityInfo, StyleSheet, Text, TextInput, View } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { MoneyField, MoneyText, type MoneyKind } from '../src/shared/components';
import { fitMoney } from '../src/shared/hooks/useMoneyFit';
import { colors } from '../src/shared/theme';
import { parseCopAmountText } from '../src/shared/utils/copAmountInput';
import { TOO_MANY_DECIMALS_MESSAGE } from '../src/shared/utils/copAmountValidation';
import { formatCurrency } from '../src/shared/utils/formatCurrency';
import { contrastRatio } from './helpers/contrast';

jest.mock('react-native-vector-icons/MaterialIcons', () => 'MaterialIcon');

const THEMES = ['light', 'dark'] as const;
const KINDS: MoneyKind[] = ['neutral', 'income', 'expense', 'debt'];
const cop = (amount: number) => ({ amount, currency: 'COP' as const });
const plain = (text: string) => text.replace(/\u00a0/g, ' ');
const styleOf = (node: ReactTestInstance) => StyleSheet.flatten(node.props.style) ?? {};

let announce: jest.SpyInstance;
beforeEach(() => { announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined); });
afterEach(() => { announce.mockRestore(); });

async function render(element: React.ReactElement): Promise<ReactTestRenderer> {
  let view!: ReactTestRenderer;
  await act(async () => { view = create(element); });
  return view;
}

/** Android 14+ scales large text less than small text: at double size, 12 sp doubles and 57 sp does not. */
const nonLinear = (size: number) => size * (2 - (size - 12) / 60);
const textWidth = (text: string, scaled: number) => text.length * scaled * 0.6;

/** Plays the part of the native side: answers every text with its width until nothing changes. Returns the rounds used. */
async function layOut(view: ReactTestRenderer, row: number, scale = (size: number) => size, limit = 12): Promise<number> {
  const seen = new Map<unknown, string>();
  for (let round = 1; round <= limit; round++) {
    const measured = view.root.findAllByType(Text).filter(node => node.props.onTextLayout);
    // As native does: a text that did not change sends no new event.
    const pending = measured.filter(node => seen.get(node.instance ?? node) !== `${node.props.children}|${styleOf(node).fontSize}`);
    const rows = view.root.findAllByType(View).filter(node => node.props.onLayout);
    const before = JSON.stringify(view.toJSON());
    await act(async () => {
      rows.forEach(node => node.props.onLayout({ nativeEvent: { layout: { width: row } } }));
      pending.forEach(node => node.props.onTextLayout({
        nativeEvent: { lines: [{ width: textWidth(node.props.children, scale(styleOf(node).fontSize as number)) }] },
      }));
    });
    if (JSON.stringify(view.toJSON()) === before) return round;
  }
  throw new Error('the layout does not settle');
}

const amountOf = (view: ReactTestRenderer) => view.root.findAllByType(Text).at(-1)!;
const rowOf = (view: ReactTestRenderer) => view.root.findAllByType(View).find(node => node.props.accessibilityLabel)!;

describe('MoneyText: sign and TalkBack label', () => {
  test.each([
    // kind, amount, shown, spoken
    ['neutral', 1500.5, '$ 1.500,50', '1.500,50 pesos'],
    ['income', 1500.5, '+$ 1.500,50', 'más 1.500,50 pesos'],
    ['expense', 1500.5, '-$ 1.500,50', 'menos 1.500,50 pesos'],
    ['debt', 1500.5, '$ 1.500,50', '1.500,50 pesos'],
    ['neutral', -1500, '-$ 1.500', 'menos 1.500 pesos'],
    ['income', -1500, '-$ 1.500', 'menos 1.500 pesos'],
    ['expense', -1500, '-$ 1.500', 'menos 1.500 pesos'],
    ['debt', -1500, '-$ 1.500', 'menos 1.500 pesos'],
    ['neutral', 0.4, '$ 0,40', '0,40 pesos'],
    ['income', 0.4, '+$ 0,40', 'más 0,40 pesos'],
    ['expense', 0.4, '-$ 0,40', 'menos 0,40 pesos'],
    ['debt', 0.4, '$ 0,40', '0,40 pesos'],
    ['neutral', 0.001, '< $ 0,01', 'menos de 0,01 pesos'],
    ['income', 0.001, '< +$ 0,01', 'menos de 0,01 pesos, positivo'],
    ['expense', 0.001, '> -$ 0,01', 'menos de 0,01 pesos, negativo'],
    ['debt', 0.001, '< $ 0,01', 'menos de 0,01 pesos'],
    ...KINDS.map(kind => [kind, -0.001, '> -$ 0,01', 'menos de 0,01 pesos, negativo'] as const),
    ...KINDS.flatMap(kind => [0, -0].map(zero => [kind, zero, '$ 0', '0 pesos'] as const)),
    ['neutral', 1, '$ 1', '1 peso'],
    ['neutral', -1, '-$ 1', 'menos 1 peso'],
  ] as const)('%s %d shows «%s» and says «%s»', async (kind, amount, shown, spoken) => {
    const view = await render(<MoneyText colorScheme="light" kind={kind} label="Total" money={cop(amount)} />);
    const text = plain(amountOf(view).props.children);
    expect(text).toBe(shown);
    expect((text.match(/[+-]/g) ?? []).length).toBeLessThanOrEqual(1);
    expect(rowOf(view).props).toMatchObject({ accessible: true, accessibilityLabel: `Total, ${spoken}` });
  });

  test('neutral is exactly the text of formatCurrency', async () => {
    for (const amount of [154320.5, -154320.5, 14421650, 0.001, -0.001, 0, -0, 301.00000000000006]) {
      const view = await render(<MoneyText colorScheme="dark" label="Saldo" money={cop(amount)} />);
      expect(amountOf(view).props.children).toBe(formatCurrency(amount, 'COP'));
    }
  });

  test('an amount that is not a number is read as shown', async () => {
    for (const amount of [NaN, Infinity]) {
      const view = await render(<MoneyText colorScheme="dark" kind="income" label="Saldo" money={cop(amount)} />);
      expect(rowOf(view).props.accessibilityLabel).toBe(`Saldo, ${amountOf(view).props.children}`);
    }
  });

  test('a hidden label is still read', async () => {
    const view = await render(<MoneyText colorScheme="dark" label="Deuda total" labelHidden money={cop(120000)} />);
    expect(view.root.findAllByType(Text)).toHaveLength(1);
    expect(rowOf(view).props.accessibilityLabel).toBe('Deuda total, 120.000 pesos');
  });
});

describe.each(THEMES)('%s: contrast', colorScheme => {
  const theme = colors[colorScheme];
  test.each([
    ['neutral', [theme.surface, theme.surfaceContainer, theme.surfaceContainerHigh]],
    ['primary', [theme.primaryContainer]],
    ['debt', [theme.debtContainer]],
  ] as const)('MoneyText on %s', async (tone, surfaces) => {
    for (const kind of KINDS) {
      const view = await render(<MoneyText colorScheme={colorScheme} kind={kind} label="Total" money={cop(50)} tone={tone} />);
      for (const node of view.root.findAllByType(Text)) {
        for (const surface of surfaces) expect(contrastRatio(styleOf(node).color as string, surface)).toBeGreaterThanOrEqual(4.5);
      }
      const green = styleOf(amountOf(view)).color === theme.tertiary;
      expect(green).toBe(kind === 'income' && tone === 'neutral');
    }
    const negative = await render(<MoneyText colorScheme={colorScheme} kind="income" label="Total" money={cop(-50)} tone={tone} />);
    expect(styleOf(amountOf(negative)).color).not.toBe(theme.tertiary);
  });

  test.each([{}, { disabled: true }, { error: 'Falta el importe' }])('MoneyField %j', async props => {
    const view = await render(<MoneyField colorScheme={colorScheme} label="Monto" onChangeText={jest.fn()} value="1" {...props} />);
    const field = view.root.findAllByType(View).map(styleOf).find(style => style.borderWidth)!;
    const fill = field.backgroundColor as string;
    expect(fill).toMatch(/^#[0-9a-f]{6}$/);
    expect(contrastRatio(field.borderColor as string, fill)).toBeGreaterThanOrEqual(3);
    const input = view.root.findByType(TextInput);
    expect(contrastRatio(styleOf(input).color as string, fill)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(input.props.placeholderTextColor, fill)).toBeGreaterThanOrEqual(4.5);
    expect(styleOf(input).minHeight).toBeGreaterThanOrEqual(48);
    expect(styleOf(input).height).toBeUndefined();
    expect(input.props).toMatchObject({ accessibilityLabel: 'Monto', editable: !('disabled' in props) });
    expect(input.props.accessibilityState).toEqual({ disabled: 'disabled' in props });
  });
});

describe('fit of an amount', () => {
  const BIG = cop(114421650.5);

  test('the three steps: next to the label down to 16 sp, own line, and 12 sp only if it still does not fit', () => {
    const at = (perSp: number) => Object.fromEntries(Array.from({ length: 60 }, (_, size) => [size, size * perSp]));
    expect(fitMoney(22, 300, 400, at(10))).toEqual({ size: 22, ownLine: false, settled: true });
    expect(fitMoney(22, 162, 400, at(10))).toEqual({ size: 16, ownLine: false, settled: true });
    expect(fitMoney(22, 161, 400, at(10))).toEqual({ size: 22, ownLine: true, settled: true });
    expect(fitMoney(22, 50, 152, at(10))).toEqual({ size: 15, ownLine: true, settled: true });
    expect(fitMoney(22, 50, 122, at(10))).toEqual({ size: 12, ownLine: true, settled: true });
    expect(fitMoney(22, 50, 60, at(10))).toEqual({ size: 12, ownLine: true, settled: true });
  });

  test('an amount that fits is rendered at its size and never rendered again by its own layout', async () => {
    let commits = 0;
    const view = await render(
      <Profiler id="money" onRender={() => { commits++; }}>
        <MoneyText colorScheme="light" label="Saldo" money={BIG} />
      </Profiler>,
    );
    const before = JSON.stringify(view.toJSON());
    await layOut(view, 600);
    expect(JSON.stringify(view.toJSON())).toBe(before);
    const settled = commits;
    expect(settled).toBeLessThanOrEqual(2);
    await layOut(view, 600);
    expect(commits).toBe(settled);
  });

  test.each([['linear', (size: number) => size], ['Android 14 at double size', nonLinear]] as const)(
    '%s: at any width it settles, never below 12 sp nor truncated, and keeps 16 sp next to the label',
    async (_name, scale) => {
      for (const variant of ['displayLarge', 'titleLarge', 'bodyMedium'] as const) {
        for (let row = 40; row <= 1200; row += 40) {
          const view = await render(<MoneyText colorScheme="light" label="Deuda total" money={BIG} variant={variant} />);
          await layOut(view, row, scale);
          const amount = amountOf(view);
          const size = styleOf(amount).fontSize as number;
          const stacked = styleOf(rowOf(view)).flexDirection === 'column';
          const width = textWidth(amount.props.children, scale(size));
          expect(size).toBeGreaterThanOrEqual(12);
          if (!stacked && variant !== 'bodyMedium') expect(size).toBeGreaterThanOrEqual(16);
          const besideLabel = stacked ? 0 : textWidth('Deuda total', scale(14)) + 8;
          if (size > 12) expect(besideLabel + width).toBeLessThan(row);
          expect(amount.props.numberOfLines).toBeUndefined();
          expect(amount.props.adjustsFontSizeToFit).toBeUndefined();
          await act(async () => view.unmount());
        }
      }
    },
  );

  test('it adjusts only when label, gap and amount do not fit together, to the dp', async () => {
    // 42 (label) + 8 (gap) + 211.2 (amount) + 2 (margin) = 263.2
    for (const [row, fits] of [[264, true], [263, false]] as const) {
      const view = await render(<MoneyText colorScheme="light" label="Saldo" money={BIG} />);
      await layOut(view, row);
      expect(styleOf(amountOf(view)).fontSize === 22).toBe(fits);
      expect(styleOf(rowOf(view)).flexDirection).toBe('row');
    }
  });

  test('a new text or size is a new native text, so a late event of the old one is lost', async () => {
    const view = await render(<MoneyText colorScheme="light" label="Saldo" money={BIG} />);
    const first = amountOf(view);
    await layOut(view, 200);
    const resized = amountOf(view);
    expect(resized).not.toBe(first);
    await act(async () => { view.update(<MoneyText colorScheme="light" label="Saldo" money={cop(5)} />); });
    expect(amountOf(view)).not.toBe(resized);
    expect(() => resized.props).toThrow();
  });

  test('a wider row or a shorter amount gives the size back', async () => {
    const view = await render(<MoneyText colorScheme="light" label="Saldo" money={BIG} />);
    await layOut(view, 150);
    expect(styleOf(amountOf(view)).fontSize).toBeLessThan(22);
    await layOut(view, 600);
    expect(styleOf(amountOf(view)).fontSize).toBe(22);
    await layOut(view, 150);
    await act(async () => { view.update(<MoneyText colorScheme="light" label="Saldo" money={cop(5)} />); });
    await layOut(view, 150);
    expect(styleOf(amountOf(view)).fontSize).toBe(22);
  });
});

describe('MoneyField', () => {
  function Form({ initial = '', onValue = () => {} }: { initial?: string; onValue?: (value: string) => void }) {
    const [value, setValue] = useState(initial);
    return <MoneyField colorScheme="light" label="Monto" onChangeText={text => { setValue(text); onValue(text); }} value={value} />;
  }
  const input = (view: ReactTestRenderer) => view.root.findByType(TextInput);

  test.each([
    // name, start, texts sent by the keyboard, shown, amount
    ['a dot as decimal', '', ['1', '15', '150', '1500', '1.500.', '1.500,7', '1.500,75'], '1.500,75', 1500.75],
    ['a comma as decimal', '', ['1', '1,', '1,5'], '1,5', 1.5],
    ['cents', '', ['0', '0.', '0,4', '0,40'], '0,40', 0.4],
    ['a paste with thousands dots', '', ['$ 1.234.567,89'], '1.234.567,89', 1234567.89],
    ['a paste with a decimal dot', '', ['1500.75'], '1.500,75', 1500.75],
    ['a paste over another amount', '12.000', ['12.50'], '12,50', 12.5],
    ['a negative paste', '', ['-1500.75'], '-1.500,75', -1500.75],
    ['a dot in the middle, ignored', '1.500', ['1.5.00'], '1.500', 1500],
  ])('%s', async (_name, initial, texts, shown, amount) => {
    const view = await render(<Form initial={initial} />);
    for (const text of texts) await act(async () => { input(view).props.onChangeText(text); });
    expect(input(view).props.value).toBe(shown);
    expect(parseCopAmountText(input(view).props.value)).toBe(amount);
  });

  test('several texts before a render are edited in order', async () => {
    const view = await render(<Form initial="1.500" />);
    await act(async () => {
      const { onChangeText } = input(view).props;
      onChangeText('1.500.');
      onChangeText('1.500.7');
    });
    expect(input(view).props.value).toBe('1.500,7');
  });

  test('a third decimal stays in sight, with its message shown, hinted and announced over the error of the screen', async () => {
    const view = await render(
      <MoneyField colorScheme="light" error="otro" label="Monto" onChangeText={jest.fn()} value="1.500,755" />,
    );
    expect(input(view).props).toMatchObject({ value: '1.500,755', accessibilityHint: TOO_MANY_DECIMALS_MESSAGE });
    expect(amountOf(view).props.children).toBe(TOO_MANY_DECIMALS_MESSAGE);
    expect(announce).toHaveBeenCalledWith(TOO_MANY_DECIMALS_MESSAGE);
    expect(parseCopAmountText('1.500,755')).toBeUndefined();
  });

  test('a long amount shrinks down to 12 sp and no further, without jumping while the next text is measured', async () => {
    const size = (view: ReactTestRenderer) => styleOf(input(view)).fontSize as number;
    const view = await render(<Form initial="114.421.650,5" />);
    expect(size(view)).toBe(24);
    await layOut(view, 150);
    const shrunk = size(view);
    expect(shrunk).toBeLessThan(24);
    expect(shrunk).toBeGreaterThanOrEqual(12);
    await act(async () => { input(view).props.onChangeText('114.421.650,50'); });
    expect(size(view)).toBe(shrunk);
    await layOut(view, 60);
    expect(size(view)).toBe(12);
    await act(async () => { input(view).props.onChangeText(''); });
    expect(size(view)).toBe(24);
  });
});
