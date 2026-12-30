import React, { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';

import { useScreenNavigation } from '../../../../shared/hooks';
import {
  GlassButton,
  SettingsRow,
  SettingsSection,
  type SettingsPalette,
} from './primitives';

type SecuritySectionProps = {
  disabled?: boolean;
  biometricsEnabled: boolean;
  localCredentialEnabled: boolean;
  palette: SettingsPalette;
  /** Resolves to true only when the PIN was saved. */
  onSaveCredential: (secret: string) => Promise<boolean | void>;
  onToggleBiometrics: (enabled: boolean) => Promise<void>;
  onToggleLocalCredential: (enabled: boolean) => Promise<void>;
};

export function SecuritySection({
  disabled = false,
  biometricsEnabled,
  localCredentialEnabled,
  palette,
  onSaveCredential,
  onToggleBiometrics,
  onToggleLocalCredential,
}: SecuritySectionProps) {
  const [credentialDraft, setCredentialDraft] = useState('');
  const [showEditor, setShowEditor] = useState(false);
  useScreenNavigation({ hasDraft: showEditor && credentialDraft !== '' });
  const [showCredential, setShowCredential] = useState(false);

  const saveCredential = () => {
    void onSaveCredential(credentialDraft).then(saved => {
      setShowCredential(false);
      if (!saved) return;
      setCredentialDraft('');
      setShowEditor(false);
    });
  };

  const disableCredential = () => {
    setCredentialDraft('');
    setShowCredential(false);
    setShowEditor(false);
    void onToggleLocalCredential(false);
  };

  return (
    <SettingsSection palette={palette} title="Seguridad">
      <SettingsRow
        icon={<MaterialIcons name="fingerprint" size={24} color={palette.muted} />}
        label="Biometría"
        palette={palette}
        trailing={
          <Switch
            disabled={disabled}
            ios_backgroundColor="rgba(120, 120, 130, 0.2)"
            onValueChange={onToggleBiometrics}
            thumbColor={biometricsEnabled ? palette.background : palette.muted}
            trackColor={{
              false: palette.border,
              true: palette.primary,
            }}
            value={biometricsEnabled}
          />
        }
      />

      <View style={styles.divider} />

      <SettingsRow
        icon={<MaterialIcons name="lock-open" size={24} color={palette.muted} />}
        label="PIN de acceso"
        palette={palette}
        supportingText={
          localCredentialEnabled
            ? 'Activo. Puedes cambiarlo o desactivarlo.'
            : 'Desactivado'
        }
        trailing={
          <Switch
            disabled={disabled}
            ios_backgroundColor="rgba(120, 120, 130, 0.2)"
            onValueChange={enabled => {
              if (enabled) {
                setShowEditor(true);
              } else {
                disableCredential();
              }
            }}
            thumbColor={localCredentialEnabled ? palette.background : palette.muted}
            trackColor={{
              false: palette.border,
              true: palette.primary,
            }}
            value={localCredentialEnabled}
          />
        }
      />

      <View style={styles.pinActions}>
        <Pressable
          disabled={disabled}
          onPress={() => setShowEditor(value => !value)}
          style={[styles.inlineButton, { borderColor: palette.border }]}>
          <Text style={[styles.inlineButtonText, { color: palette.primary }]}>
            {localCredentialEnabled ? 'Cambiar PIN' : 'Crear PIN'}
          </Text>
        </Pressable>
      </View>

      {showEditor ? (
        <View
          style={[
            styles.credentialPanel,
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}>
          <TextInput
            onChangeText={setCredentialDraft}
            placeholder="Minimo 4 caracteres"
            placeholderTextColor={palette.muted}
            secureTextEntry={!showCredential}
            style={[
              styles.credentialInput,
              { borderColor: palette.border, color: palette.text },
            ]}
            value={credentialDraft}
          />
          <Pressable
            accessibilityLabel={showCredential ? 'Ocultar PIN' : 'Ver PIN'}
            onPress={() => setShowCredential(value => !value)}
            style={[styles.eyeButton, { borderColor: palette.border }]}>
            <Text style={[styles.eyeButtonText, { color: palette.muted }]}>
              {showCredential ? 'Ocultar' : 'Ver'}
            </Text>
          </Pressable>
          <GlassButton
            disabled={disabled}
            label={localCredentialEnabled ? 'Cambiar' : 'Guardar'}
            onPress={saveCredential}
            palette={palette}
            variant="filled"
          />
        </View>
      ) : null}

      <View style={styles.divider} />

      <SettingsRow
        icon="LOCK"
        label="Bloqueo automatico"
        palette={palette}
        trailing={
          <Text style={[styles.trailingLabel, { color: palette.primary }]}>
            Inmediato
          </Text>
        }
      />
    </SettingsSection>
  );
}

const styles = StyleSheet.create({
  credentialInput: {
    borderRadius: 12,
    borderWidth: 1,
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    minHeight: 44,
    minWidth: 0,
    paddingHorizontal: 14,
  },
  credentialPanel: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 10,
    marginHorizontal: 10,
    marginVertical: 6,
    padding: 10,
  },
  divider: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    height: 1,
  },
  eyeButton: {
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  eyeButtonText: {
    fontSize: 12,
    fontWeight: '900',
  },
  inlineButton: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: 999,
    borderWidth: 1,
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  inlineButtonText: {
    fontSize: 12,
    fontWeight: '900',
  },
  pinActions: {
    paddingBottom: 12,
    paddingHorizontal: 64,
  },
  trailingLabel: {
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
});
