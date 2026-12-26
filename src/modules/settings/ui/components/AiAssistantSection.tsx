import React, { useRef, useState } from 'react';
import { Switch, Text, TextInput, View } from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';

import { useScreenNavigation } from '../../../../shared/hooks';
import { useGeminiApiKey, type GeminiKeyStatus } from '../../hooks/useGeminiApiKey';
import { AiDisclosureModal } from './AiDisclosureModal';
import { GlassButton, SettingsRow, SettingsSection, type SettingsPalette } from './primitives';

const KEY_STATUS_TEXT: Record<GeminiKeyStatus, string> = {
  checking: 'Comprobando…',
  stored: 'Guardada y cifrada en este dispositivo.',
  missing: 'Sin configurar. El asistente la necesita para enviar solicitudes.',
  unreadable: 'No se pudo comprobar la clave. Puedes quitarla o guardar una nueva.',
};

export function AiAssistantSection({ aiEnabled, disabled = false, onAiConsentChange, palette }: {
  aiEnabled: boolean;
  disabled?: boolean;
  onAiConsentChange: (enabled: boolean) => Promise<void>;
  palette: SettingsPalette;
}) {
  // 'consent' asks [Activar]/[Ahora no]; 'info' only shows what is sent.
  const [modal, setModal] = useState<'consent' | 'info'>();
  const { clearKey, keyStatus, saveKey } = useGeminiApiKey();
  const hasKey = keyStatus === 'stored';
  // The typed key lives only in this draft until it is saved; it is never shown back.
  const [keyDraft, setKeyDraft] = useState('');
  useScreenNavigation({ hasDraft: keyDraft.trim() !== '' });
  const [keyBusy, setKeyBusy] = useState(false);
  // A ref, not the state: two taps before the next render would both see keyBusy === false.
  const keyTaskRunning = useRef(false);
  const [keyMessage, setKeyMessage] = useState<string>();
  const runKeyTask = async (task: () => Promise<void>, done: string, clearDraft: boolean) => {
    if (keyTaskRunning.current) return;
    keyTaskRunning.current = true;
    setKeyBusy(true);
    setKeyMessage(undefined);
    try {
      await task();
      // Only a save empties the field: «Quitar» must not drop a new key being typed.
      if (clearDraft) setKeyDraft('');
      setKeyMessage(done);
    } catch (error) {
      setKeyMessage(error instanceof Error ? error.message : 'No se pudo completar la operación.');
    } finally {
      keyTaskRunning.current = false;
      setKeyBusy(false);
    }
  };
  const keyLocked = disabled || keyBusy;
  const colors = { border: palette.border, card: palette.background, muted: palette.muted,
    onPrimary: palette.inverseText, primary: palette.primary, text: palette.text };

  return (
    <SettingsSection palette={palette} title="Asistente de IA">
      <SettingsRow
        icon={<MaterialIcons name="auto-awesome" size={24} color={palette.muted} />}
        label="Asistente de IA"
        palette={palette}
        supportingText={aiEnabled ? 'Activo. Lo que pidas se envía a Google (Gemini).' : 'Desactivado. No se envía nada.'}
        trailing={
          <Switch
            accessibilityLabel="Asistente de IA"
            disabled={disabled}
            onValueChange={enabled => { if (enabled) setModal('consent'); else void onAiConsentChange(false); }}
            thumbColor={aiEnabled ? palette.background : palette.muted}
            trackColor={{ false: palette.border, true: palette.primary }}
            value={aiEnabled}
          />
        }
      />
      <View style={{ paddingBottom: 14, paddingHorizontal: 64 }}>
        <GlassButton label="Qué se envía" onPress={() => setModal('info')} palette={palette} />
      </View>
      <SettingsRow
        icon={<MaterialIcons name="vpn-key" size={24} color={palette.muted} />}
        label="Clave de Gemini"
        palette={palette}
        supportingText={KEY_STATUS_TEXT[keyStatus]}
        trailing={null}
      />
      <View style={{ gap: 8, paddingBottom: 14, paddingHorizontal: 64 }}>
        <TextInput
          accessibilityLabel="Clave de Gemini"
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect={false}
          editable={!keyLocked}
          importantForAutofill="no"
          onChangeText={setKeyDraft}
          placeholder={hasKey ? 'Escribe una clave nueva para reemplazarla' : 'Pega tu clave de Gemini API'}
          placeholderTextColor={palette.muted}
          secureTextEntry
          style={{ borderColor: palette.border, borderRadius: 12, borderWidth: 1, color: palette.text, minHeight: 48, paddingHorizontal: 12 }}
          value={keyDraft}
        />
        <GlassButton
          disabled={keyLocked || !keyDraft.trim()}
          label="Guardar clave de Gemini"
          onPress={() => runKeyTask(() => saveKey(keyDraft), 'Clave guardada.', true)}
          palette={palette}
          variant="filled"
        />
        {/* Also offered when the status is unreadable: clearing needs no decryption. */}
        {hasKey || keyStatus === 'unreadable' ? (
          <GlassButton disabled={keyLocked} label="Quitar clave de Gemini" onPress={() => runKeyTask(clearKey, 'Clave quitada.', false)} palette={palette} />
        ) : null}
        {/* Always mounted: TalkBack announces content changes of an existing live region more reliably. */}
        <Text accessibilityLiveRegion="polite" style={{ color: palette.muted }}>{keyMessage ?? ''}</Text>
      </View>
      <AiDisclosureModal
        colors={colors}
        onAccept={modal === 'consent' ? () => { setModal(undefined); void onAiConsentChange(true); } : undefined}
        onClose={() => setModal(undefined)}
        visible={modal !== undefined}
      />
    </SettingsSection>
  );
}
