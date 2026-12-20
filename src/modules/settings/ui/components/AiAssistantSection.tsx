import React, { useState } from 'react';
import { Switch, View } from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';

import { AiDisclosureModal } from './AiDisclosureModal';
import { GlassButton, SettingsRow, SettingsSection, type SettingsPalette } from './primitives';

export function AiAssistantSection({ aiEnabled, disabled = false, onAiConsentChange, palette }: {
  aiEnabled: boolean;
  disabled?: boolean;
  onAiConsentChange: (enabled: boolean) => Promise<void>;
  palette: SettingsPalette;
}) {
  // 'consent' asks [Activar]/[Ahora no]; 'info' only shows what is sent.
  const [modal, setModal] = useState<'consent' | 'info'>();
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
            thumbColor={aiEnabled ? '#ffffff' : '#f4f2f8'}
            trackColor={{ false: 'rgba(255, 255, 255, 0.12)', true: palette.primary }}
            value={aiEnabled}
          />
        }
      />
      <View style={{ paddingBottom: 14, paddingHorizontal: 64 }}>
        <GlassButton label="Qué se envía" onPress={() => setModal('info')} palette={palette} />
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
