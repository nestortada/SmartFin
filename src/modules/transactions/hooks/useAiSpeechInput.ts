import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import {
  RNSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from '../../../native';

export const SPEECH_NEEDS_AI_MESSAGE = 'El dictado solo funciona con el asistente de IA activo.';
export const SPEECH_NETWORK_MESSAGE = 'El dictado necesita conexión. Escribe tu solicitud.';

/** D-G5 (fase 3): the transcript only feeds the assistant, so dictation needs the AI consent too. */
export function useAiSpeechInput(onTranscript: (text: string) => void, aiEnabled: boolean, accessLocked = false) {
  const [error, setError] = useState<string>();
  const [listening, setListening] = useState(false);
  const aiEnabledNow = useRef(aiEnabled);
  aiEnabledNow.current = aiEnabled;
  const accessLockedNow = useRef(accessLocked);
  accessLockedNow.current = accessLocked;

  useSpeechRecognitionEvent('start', () => {
    setError(undefined);
    setListening(true);
  });
  useSpeechRecognitionEvent('end', () => setListening(false));
  useSpeechRecognitionEvent('result', event => {
    const transcript = event.results[0]?.transcript;
    if (transcript && !accessLockedNow.current) onTranscript(transcript);
  });
  useSpeechRecognitionEvent('error', event => {
    setListening(false);
    if (event.error !== 'aborted') {
      setError(event.error === 'not-allowed'
        ? 'Activa el permiso de microfono para dictar.'
        : event.error === 'network'
          ? SPEECH_NETWORK_MESSAGE
          : 'No se pudo reconocer la voz. Puedes continuar escribiendo.');
    }
  });

  // Revoking the consent while dictating stops the recognizer.
  useEffect(() => {
    if (!aiEnabled && listening) RNSpeechRecognitionModule.stop();
  }, [aiEnabled, listening]);

  // Risk 32 (fase 3): nothing listens behind the access lock. `listening` covers a start reported after locking.
  useEffect(() => {
    if (accessLocked) RNSpeechRecognitionModule.abort();
  }, [accessLocked, listening]);

  // Leaving the screen or the app ends the dictation. abort(), not stop(): nobody is left to receive a final result.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const listener = AppState.addEventListener('change', state => {
      if (state === 'background') RNSpeechRecognitionModule.abort();
    });
    return () => {
      mounted.current = false;
      listener.remove();
      RNSpeechRecognitionModule.abort();
    };
  }, []);

  const toggleListening = useCallback(async () => {
    if (listening) {
      RNSpeechRecognitionModule.stop();
      return;
    }
    if (!aiEnabled) {
      setError(SPEECH_NEEDS_AI_MESSAGE);
      return;
    }
    if (!RNSpeechRecognitionModule.isRecognitionAvailable()) {
      setError('El reconocimiento de voz no esta disponible en este dispositivo.');
      return;
    }
    const permission = await RNSpeechRecognitionModule.requestPermissionsAsync();
    if (!permission.granted) {
      setError('Activa el permiso de microfono para dictar.');
      return;
    }
    // The consent may have been revoked, the screen left or the app locked while the permission dialog was open.
    if (!aiEnabledNow.current || !mounted.current || accessLockedNow.current) return;
    RNSpeechRecognitionModule.start({
      addsPunctuation: true,
      continuous: false,
      interimResults: true,
      lang: 'es-CO',
      maxAlternatives: 1,
      recordingOptions: { persist: false },
    });
  }, [aiEnabled, listening]);

  return { error, listening, toggleListening };
}
