import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useWriteGuard } from '../../../../shared/hooks';

import type { Category } from '../../../categories/types';
import type { Transaction } from '../../types';
import { transactionDateKey } from '../../../../shared/utils/transactionDate';
import { formatCOP } from '../transactionsScreenFormatters';

const GRID_GAP = 12;
const SHEET_HORIZONTAL_PADDING = 20;
const SHEET_MAX_WIDTH = 520;

type ThemeColors = {
  background: string;
  border: string;
  card: string;
  danger: string;
  glassBorder: string;
  muted: string;
  primary: string;
  tertiary: string;
  text: string;
};

type CategorizationModalProps = {
  visible: boolean;
  onClose: () => void;
  tx: Transaction | null;
  /** «Origen → Destino» of a transfer: it has no category, and is deleted with its other side and its tax. */
  transferRoute?: string;
  isDark: boolean;
  themeColors: ThemeColors;
  categories: Category[];
  onSelectCategory: (categoryId: string, applyToFuture: boolean) => Promise<boolean | void>;
  /** Both answer false if nothing was saved: the sheet stays open. */
  onDeleteTransaction: (id: string) => Promise<boolean | void>;
  onCreateCategory: (name: string, color: string, type?: 'income' | 'expense') => Promise<Category | null>;
  onEditTransaction: (tx: Transaction) => void;
};

const paletteColors = [
  '#bbc3ff',
  '#cdbdff',
  '#8ea2ff',
  '#d7b7ff',
  '#ffb4ab',
  '#8fd8ff',
  '#62ff96',
  '#ffd062',
];

const quickCategorySpecs = [
  { key: 'education', macro: 'education', name: 'Universidad', icon: 'ED', color: '#bbc3ff' },
  { key: 'food', macro: 'food', name: 'Restaurantes', icon: 'FO', color: '#cdbdff' },
  { key: 'transport', macro: 'transport', name: 'Transporte', icon: 'TR', color: '#8ea2ff' },
  { key: 'shopping', macro: 'shopping', name: 'Compras', icon: 'CO', color: '#d7b7ff' },
  { key: 'entertainment', macro: 'entertainment', name: 'Entretenimiento', icon: 'EN', color: '#ffb4ab' },
];

export function CategorizationModal({
  visible,
  onClose,
  tx,
  transferRoute,
  isDark,
  themeColors,
  categories,
  onSelectCategory,
  onDeleteTransaction,
  onCreateCategory,
  onEditTransaction,
}: CategorizationModalProps) {
  const { width: windowWidth } = useWindowDimensions();
  const [applyToFuture, setApplyToFuture] = useState(false);
  const [showAllCategories, setShowAllCategories] = useState(false);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>();
  const [newCatName, setNewCatName] = useState('');
  const [selectedColor, setSelectedColor] = useState(paletteColors[0] ?? '#cdbdff');
  const guard = useWriteGuard();
  const close = () => guard.leave(selectedCategoryId !== tx?.categoryId || applyToFuture || newCatName.trim() !== '', onClose);
  const isIncome = Boolean(tx && (tx.direction === 'inflow' || tx.type === 'income'));
  const compatibleCategories = useMemo(
    () => categories.filter(category => isIncome ? category.type === 'income' : category.type !== 'income'),
    [categories, isIncome],
  );

  useEffect(() => {
    if (visible) {
      setApplyToFuture(false);
      setShowAllCategories(false);
      setNewCatName('');
      setSelectedColor(paletteColors[0] ?? '#cdbdff');
      setSelectedCategoryId(tx?.categoryId);
    }
  }, [tx?.categoryId, visible]);

  const quickCategories = useMemo(() => {
    if (isIncome) {
      return compatibleCategories.slice(0, 4).map((category, index) => ({
        color: category.color,
        icon: quickCategorySpecs[index]?.icon ?? '$',
        id: category.id,
        key: category.id,
        name: category.name,
      }));
    }
    return quickCategorySpecs.map(spec => {
      const dbCategory =
        compatibleCategories.find(category => category.name.toLowerCase().includes(spec.name.toLowerCase())) ??
        compatibleCategories.find(category => category.macroCategory === spec.macro) ??
        compatibleCategories.find(category => {
          if (spec.macro === 'shopping') {
            return ['other', 'utilities'].includes(category.macroCategory);
          }
          if (spec.macro === 'education') {
            return category.macroCategory === 'other';
          }
          return false;
        });

      return {
        id: dbCategory?.id ?? spec.name,
        key: spec.key,
        color: dbCategory?.color ?? spec.color,
        icon: spec.icon,
        name: dbCategory?.name ?? spec.name,
      };
    });
  }, [compatibleCategories, isIncome]);

  if (!tx) {
    return null;
  }

  const selectedCategory = categories.find(category => category.id === selectedCategoryId);
  const merchantName = tx.merchantName || tx.description;
  const sheetWidth = Math.min(windowWidth, SHEET_MAX_WIDTH);
  const contentWidth = Math.max(sheetWidth - SHEET_HORIZONTAL_PADDING * 2, 0);
  const categoryTileWidth = Math.floor((contentWidth - GRID_GAP) / 2);

  const formatDate = (dateStr: string) => {
    const parts = dateStr.slice(0, 10).split('-');
    if (parts.length !== 3) {
      return dateStr;
    }

    const [year, month, day] = parts;
    const monthsSpanish = [
      'Enero',
      'Febrero',
      'Marzo',
      'Abril',
      'Mayo',
      'Junio',
      'Julio',
      'Agosto',
      'Septiembre',
      'Octubre',
      'Noviembre',
      'Diciembre',
    ];
    const monthName = monthsSpanish[Number(month) - 1] ?? 'Enero';
    return `${Number(day)} de ${monthName} de ${year}`;
  };

  const confirmCategory = async () => {
    if (guard.isRunning()) return;
    if (!selectedCategoryId) {
      Alert.alert('SmartFin', 'Selecciona una categoria para continuar.');
      return;
    }
    if (!categories.some(category => category.id === selectedCategoryId)) {
      setShowAllCategories(true);
      Alert.alert('SmartFin', 'Selecciona una categoria existente o crea una nueva.');
      return;
    }

    if (await onSelectCategory(selectedCategoryId, applyToFuture) !== false) onClose();
  };

  const handleCreateAndSelectCategory = async () => {
    const categoryName = newCatName.trim();
    if (!categoryName) {
      Alert.alert('SmartFin', 'Ingresa un nombre para la categoria.');
      return;
    }

    const newCategory = await onCreateCategory(categoryName, selectedColor, isIncome ? 'income' : 'expense');
    if (newCategory) {
      setSelectedCategoryId(newCategory.id);
      setShowAllCategories(false);
      setNewCatName('');
    }
  };

  const handleDeletePress = () => {
    if (guard.isRunning()) return;
    Alert.alert(
      'Eliminar transaccion',
      transferRoute
        ? `${transferRoute}. Se borrarán la salida, la entrada y el 4x1000 si lo tiene, y cambiarán los saldos de las dos cuentas. No se podrá deshacer.`
        : 'Esta accion eliminara el registro local y no se podra deshacer.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          onPress: async () => {
            if (await onDeleteTransaction(tx.id) !== false) onClose();
          },
          style: 'destructive',
          text: 'Eliminar',
        },
      ],
    );
  };

  // With a write running it only says that it is saving: the form would open a movement that is changing or gone.
  const handleEditPress = () => guard.leave(false, () => {
    onClose();
    onEditTransaction(tx);
  });

  return (
    <Modal animationType="slide" onRequestClose={close} transparent visible={visible}>
      <View style={styles.modalOverlay}>
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: isDark ? '#131314' : themeColors.background,
              borderColor: themeColors.border,
              maxWidth: SHEET_MAX_WIDTH,
            },
          ]}>
          <View style={styles.modalHeader}>
            <View style={styles.headerIndicator} />
            <Pressable
              onPress={close}
              style={[styles.closeButton, { backgroundColor: themeColors.card }]}>
              <Text style={[styles.closeText, { color: themeColors.text }]}>x</Text>
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}>
            <View
              style={[
                styles.heroCard,
                { backgroundColor: themeColors.card, borderColor: themeColors.border },
              ]}>
              <View style={[styles.heroIcon, { borderColor: themeColors.border }]}>
                <Text style={[styles.heroIconText, { color: themeColors.primary }]}>
                  {transferRoute ? 'TR' : isIncome ? '$' : 'ED'}
                </Text>
              </View>
              <Text style={[styles.heroEyebrow, { color: themeColors.muted }]}>
                {transferRoute ? 'TRANSFERENCIA' : isIncome ? 'INGRESO DETECTADO' : 'GASTO DETECTADO'}
              </Text>
              <Text numberOfLines={2} style={[styles.heroTitle, { color: themeColors.text }]}>
                {merchantName.toUpperCase()}
              </Text>
              <Text style={[styles.heroAmount, { color: isIncome ? themeColors.tertiary : themeColors.primary }]}>
                {formatCOP(tx.amount)}
              </Text>
              {transferRoute ? (
                <Text accessibilityLabel={`De ${transferRoute.replace(' → ', ' a ')}`} style={[styles.heroDate, { color: themeColors.text }]}>
                  {transferRoute}
                </Text>
              ) : null}
              <Text style={[styles.heroDate, { color: themeColors.muted }]}>
                {transferRoute ? 'Transferido' : 'Pago procesado'} el {formatDate(transactionDateKey(tx))}
              </Text>
            </View>

            {transferRoute ? null : <View style={styles.instructionBlock}>
              <Text style={[styles.instructionTitle, { color: themeColors.text }]}>
                A que subcategoria pertenece?
              </Text>
              <Text style={[styles.instructionBody, { color: themeColors.muted }]}>
                Tu organizacion ayuda a nuestra IA local a entenderte mejor.
              </Text>
            </View>}

            {transferRoute ? null : !showAllCategories ? (
              <View style={styles.quickGrid}>
                {quickCategories.map(category => (
                  <CategoryTile
                    key={category.key}
                    active={selectedCategoryId === category.id}
                    color={category.color}
                    icon={category.icon}
                    label={category.name}
                    onPress={() => setSelectedCategoryId(category.id)}
                    palette={themeColors}
                    tileWidth={categoryTileWidth}
                  />
                ))}
                <CategoryTile
                  active={false}
                  color={themeColors.muted}
                  icon="..."
                  label="Otros"
                  onPress={() => setShowAllCategories(true)}
                  palette={themeColors}
                  tileWidth={categoryTileWidth}
                />
              </View>
            ) : (
              <View style={styles.othersContainer}>
                <Pressable onPress={() => setShowAllCategories(false)} style={styles.backButton}>
                  <Text style={[styles.backButtonText, { color: themeColors.primary }]}>
                    Volver a categorias rapidas
                  </Text>
                </Pressable>

                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  {compatibleCategories.map(category => (
                    <Pressable
                      key={category.id}
                      onPress={() => {
                        setSelectedCategoryId(category.id);
                        setShowAllCategories(false);
                      }}
                      style={[
                        styles.fullCategoryChip,
                        {
                          backgroundColor: `${category.color}22`,
                          borderColor: category.color,
                        },
                      ]}>
                      <Text style={[styles.fullCategoryText, { color: themeColors.text }]}>
                        {category.name}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>

                <View style={[styles.createForm, { borderColor: themeColors.border }]}>
                  <Text style={[styles.createTitle, { color: themeColors.text }]}>Crear nueva categoria</Text>
                  <TextInput
                    onChangeText={setNewCatName}
                    placeholder="Ej. Universidad, Mascotas, Regalos"
                    placeholderTextColor={themeColors.muted}
                    style={[
                      styles.createInput,
                      {
                        backgroundColor: themeColors.card,
                        borderColor: themeColors.border,
                        color: themeColors.text,
                      },
                    ]}
                    value={newCatName}
                  />
                  <View style={styles.paletteRow}>
                    {paletteColors.map(color => (
                      <Pressable
                        key={color}
                        onPress={() => setSelectedColor(color)}
                        style={[
                          styles.colorCircle,
                          { backgroundColor: color },
                          selectedColor === color && [styles.colorCircleActive, { borderColor: themeColors.text }],
                        ]}
                      />
                    ))}
                  </View>
                  <Pressable
                    onPress={handleCreateAndSelectCategory}
                    style={[styles.secondaryActionButton, { borderColor: themeColors.border }]}>
                    <Text style={[styles.secondaryActionText, { color: themeColors.text }]}>
                      Crear y seleccionar
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}

            {transferRoute ? null : <Pressable
              onPress={() => setApplyToFuture(current => !current)}
              style={[styles.ruleCard, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
              <View style={styles.ruleLeft}>
                <View style={[styles.ruleIcon, { backgroundColor: 'rgba(0, 228, 117, 0.12)' }]}>
                  <Text style={[styles.ruleIconText, { color: themeColors.text }]}>AI</Text>
                </View>
                <View style={styles.ruleText}>
                  <Text style={[styles.ruleTitle, { color: themeColors.text }]}>Guardar regla automática</Text>
                  <Text style={[styles.ruleSubtitle, { color: themeColors.muted }]}>Solo para los próximos movimientos</Text>
                </View>
              </View>
              <Switch
                accessibilityLabel="Guardar regla automática, solo para los próximos movimientos"
                onValueChange={setApplyToFuture}
                thumbColor={applyToFuture ? themeColors.background : themeColors.muted}
                trackColor={{ false: themeColors.border, true: themeColors.primary }}
                value={applyToFuture}
              />
            </Pressable>}

            {transferRoute ? null : <Pressable
              onPress={confirmCategory}
              style={[styles.primaryButton, { backgroundColor: themeColors.primary }]}>
              <Text style={[styles.primaryButtonText, { color: themeColors.background }]}>
                {selectedCategory ? `Confirmar ${selectedCategory.name}` : 'Confirmar Seleccion'}
              </Text>
            </Pressable>}

            <Pressable
              onPress={handleEditPress}
              style={[styles.editButton, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
              <Text style={[styles.editButtonText, { color: themeColors.muted }]}>Editar Detalles</Text>
            </Pressable>

            <Pressable
              onPress={handleDeletePress}
              style={[styles.deleteButton, { backgroundColor: isDark ? 'rgba(255, 180, 171, 0.10)' : 'rgba(186, 26, 26, 0.06)', borderColor: themeColors.danger }]}>
              <Text style={[styles.deleteButtonText, { color: themeColors.danger }]}>Eliminar Transaccion</Text>
            </Pressable>

            {applyToFuture ? (
              <Text style={[styles.footerHint, { color: themeColors.muted }]}>
                La próxima vez te propondremos esta categoría
              </Text>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function CategoryTile({
  active,
  color,
  icon,
  label,
  onPress,
  palette,
  tileWidth,
}: {
  active: boolean;
  color: string;
  icon: string;
  label: string;
  onPress: () => void;
  palette: ThemeColors;
  tileWidth: number;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.categoryTile,
        {
          backgroundColor: palette.card,
          borderColor: active ? palette.primary : palette.border,
          borderWidth: active ? 2 : 1,
          width: tileWidth,
        },
      ]}>
      <Text style={[styles.categoryIcon, { color: active ? palette.primary : color }]}>{icon}</Text>
      <Text
        numberOfLines={1}
        style={[styles.categoryText, { color: active ? palette.primary : palette.muted }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backButton: {
    paddingVertical: 4,
  },
  backButtonText: {
    fontSize: 13,
    fontWeight: '900',
  },
  categoryIcon: {
    fontSize: 18,
    fontWeight: '900',
  },
  categoryText: {
    fontSize: 13,
    fontWeight: '900',
    maxWidth: '100%',
  },
  categoryTile: {
    alignItems: 'center',
    borderRadius: 18,
    gap: 8,
    height: 86,
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  closeButton: {
    alignItems: 'center',
    borderRadius: 16,
    height: 32,
    justifyContent: 'center',
    position: 'absolute',
    right: 0,
    width: 32,
  },
  closeText: {
    fontSize: 14,
    fontWeight: '900',
  },
  colorCircle: {
    borderRadius: 14,
    height: 28,
    width: 28,
  },
  colorCircleActive: {
    borderWidth: 2,
    transform: [{ scale: 1.14 }],
  },
  createForm: {
    borderRadius: 18,
    borderWidth: 1,
    gap: 12,
    padding: 14,
  },
  createInput: {
    borderRadius: 12,
    borderWidth: 1,
    fontSize: 14,
    fontWeight: '700',
    minHeight: 44,
    paddingHorizontal: 12,
  },
  createTitle: {
    fontSize: 14,
    fontWeight: '900',
  },
  deleteButton: {
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1,
    minHeight: 58,
    justifyContent: 'center',
  },
  deleteButtonText: {
    fontSize: 18,
    fontWeight: '900',
  },
  editButton: {
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1,
    minHeight: 58,
    justifyContent: 'center',
  },
  editButtonText: {
    fontSize: 20,
    fontWeight: '900',
  },
  footerHint: {
    fontSize: 12,
    fontWeight: '900',
    textAlign: 'center',
  },
  fullCategoryChip: {
    borderRadius: 16,
    borderWidth: 1,
    marginRight: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  fullCategoryText: {
    fontSize: 13,
    fontWeight: '800',
  },
  headerIndicator: {
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderRadius: 3,
    height: 5,
    width: 48,
  },
  heroAmount: {
    fontSize: 36,
    fontWeight: '900',
    lineHeight: 44,
  },
  heroCard: {
    alignItems: 'center',
    borderRadius: 26,
    borderWidth: 1,
    gap: 8,
    overflow: 'hidden',
    padding: 22,
  },
  heroDate: {
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  heroEyebrow: {
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 1,
  },
  heroIcon: {
    alignItems: 'center',
    backgroundColor: 'rgba(187, 195, 255, 0.12)',
    borderRadius: 18,
    borderWidth: 1,
    height: 66,
    justifyContent: 'center',
    marginBottom: 8,
    width: 66,
  },
  heroIconText: {
    fontSize: 18,
    fontWeight: '900',
  },
  heroTitle: {
    fontSize: 20,
    fontWeight: '900',
    textAlign: 'center',
  },
  instructionBlock: {
    alignItems: 'center',
    gap: 6,
  },
  instructionBody: {
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
    textAlign: 'center',
  },
  instructionTitle: {
    fontSize: 22,
    fontWeight: '900',
    textAlign: 'center',
  },
  modalHeader: {
    alignItems: 'center',
    height: 38,
    justifyContent: 'center',
  },
  modalOverlay: {
    backgroundColor: 'rgba(5, 4, 8, 0.78)',
    flex: 1,
    justifyContent: 'flex-end',
  },
  othersContainer: {
    gap: 14,
  },
  paletteRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: GRID_GAP,
  },
  primaryButton: {
    alignItems: 'center',
    borderRadius: 18,
    minHeight: 64,
    justifyContent: 'center',
  },
  primaryButtonText: {
    fontSize: 20,
    fontWeight: '900',
  },
  quickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: GRID_GAP,
  },
  ruleCard: {
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  ruleIcon: {
    alignItems: 'center',
    borderRadius: 20,
    height: 42,
    justifyContent: 'center',
    width: 42,
  },
  ruleIconText: {
    fontSize: 13,
    fontWeight: '900',
  },
  ruleLeft: {
    alignItems: 'center',
    flexDirection: 'row',
    flex: 1,
    gap: 12,
  },
  ruleSubtitle: {
    fontSize: 10,
    fontWeight: '900',
  },
  ruleText: {
    flex: 1,
  },
  ruleTitle: {
    fontSize: 15,
    fontWeight: '900',
  },
  scrollContent: {
    gap: 20,
    paddingBottom: 42,
    paddingTop: 8,
  },
  secondaryActionButton: {
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 44,
  },
  secondaryActionText: {
    fontSize: 14,
    fontWeight: '900',
  },
  sheet: {
    alignSelf: 'center',
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    borderWidth: 1,
    maxHeight: '94%',
    paddingHorizontal: 20,
    paddingTop: 12,
    width: '100%',
  },
});
