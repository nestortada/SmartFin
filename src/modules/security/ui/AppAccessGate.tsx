import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Modal, ScrollView, StyleSheet, View } from 'react-native';

import { Button, Card, Text, TextField } from '../../../shared/components';
import { colors, spacing, typography } from '../../../shared/theme';
import type { AppTheme, SettingsState } from '../../settings';
import type { SecurityService } from '../services';
import { authenticateAppAccess } from '../useCases';

type AppAccessGateProps = {
  colorScheme: AppTheme;
  isVisible: boolean;
  securityService: SecurityService;
  settings: SettingsState;
  onUnlocked: () => void;
};

/** Back does not close it: without `onRequestClose` Android ignores the button. */
export function AppAccessGate({ isVisible, ...form }: AppAccessGateProps) {
  return (
    <Modal animationType="fade" transparent={false} visible={isVisible}>
      {/* A hidden Modal unmounts its content, so every lock starts with an empty and hidden PIN. */}
      <AccessForm {...form} />
    </Modal>
  );
}

function AccessForm({ colorScheme, securityService, settings, onUnlocked }: Omit<AppAccessGateProps, 'isVisible'>) {
  const theme = colors[colorScheme];
  const [pinDraft, setPinDraft] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [failure, setFailure] = useState<{ method: 'fingerprint' | 'pin'; message: string }>();
  const [checking, setChecking] = useState({ fingerprint: false, pin: false });
  // The refs block a second attempt that arrives before the render. One each: a prompt that never answers must not block the PIN.
  const running = useRef({ fingerprint: false, pin: false });
  const mounted = useRef(false);

  const unlock = async (method: 'fingerprint' | 'pin', rejected: string, failed: string, secret?: string) => {
    if (running.current[method]) return;
    running.current[method] = true;
    setChecking(current => ({ ...current, [method]: true }));
    setFailure(undefined);

    let message: string | undefined;
    try {
      if (!await authenticateAppAccess(securityService, settings, secret)) message = rejected;
    } catch (error) {
      message = error instanceof Error ? error.message : failed;
    }

    running.current[method] = false;
    // An answer for an earlier lock must not open this one.
    if (!mounted.current) return;
    setChecking(current => ({ ...current, [method]: false }));
    if (message === undefined) {
      onUnlocked();
      return;
    }
    setFailure({ method, message });
    AccessibilityInfo.announceForAccessibility(message);
  };

  const tryFingerprint = () => unlock('fingerprint', 'No se pudo abrir o validar la huella.', 'No se pudo validar la biometria.');
  const verifyPin = () => unlock('pin', 'PIN incorrecto.', 'No se pudo validar el PIN.', pinDraft);

  useEffect(() => {
    mounted.current = true;
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'background') return;
      setPinDraft('');
      setShowPin(false);
      setFailure(undefined);
    });
    return () => {
      mounted.current = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!settings.biometricsEnabled) return;
    const timeoutId = setTimeout(() => { void tryFingerprint(); }, 350);
    return () => clearTimeout(timeoutId);
    // Authentication must run only when the gate opens or settings change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.biometricsEnabled, settings.localCredentialEnabled]);

  const failureOf = (method: 'fingerprint' | 'pin') => failure?.method === method
    ? <Text style={[styles.message, { color: theme.error }]}>{failure.message}</Text>
    : null;

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: theme.surface }}>
      <View style={styles.panel}>
        <Card colorScheme={colorScheme}>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.onSurface }]}>SmartFin bloqueado</Text>
          <Text style={[styles.message, { color: theme.onSurfaceVariant }]}>Valida tu acceso para entrar a tus finanzas.</Text>
          {settings.biometricsEnabled ? (
            <Button busy={checking.fingerprint} colorScheme={colorScheme} icon="fingerprint" label="Usar huella" onPress={tryFingerprint} />
          ) : null}
          {failureOf('fingerprint')}
          {settings.localCredentialEnabled ? (
            <>
              <TextField
                colorScheme={colorScheme}
                keyboardType="number-pad"
                label="PIN de acceso"
                onChangeText={setPinDraft}
                onSubmitEditing={verifyPin}
                secureTextEntry={!showPin}
                value={pinDraft}
              />
              <Button
                colorScheme={colorScheme}
                icon={showPin ? 'visibility-off' : 'visibility'}
                label={showPin ? 'Ocultar PIN' : 'Ver PIN'}
                onPress={() => setShowPin(value => !value)}
                variant="text"
              />
              {failureOf('pin')}
              <Button
                busy={checking.pin}
                colorScheme={colorScheme}
                label="Entrar con PIN"
                onPress={verifyPin}
                variant={settings.biometricsEnabled ? 'secondary' : 'primary'}
              />
            </>
          ) : null}
        </Card>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { alignItems: 'center', flexGrow: 1, justifyContent: 'center', padding: spacing.lg },
  message: { ...typography.bodyMedium, textAlign: 'center' },
  panel: { maxWidth: 420, width: '100%' },
  title: { ...typography.titleLarge, textAlign: 'center' },
});
