export type NativeCapability = 'biometrics' | 'secure-storage';
// getGeminiApiKey is deliberately not exported here: only the AI controller imports it, by path.
export { clearGeminiApiKey, hasGeminiApiKey, saveGeminiApiKey } from './geminiApiKey';
export {
  RNSpeechRecognitionModule,
  useSpeechRecognitionEvent,
  type RNSpeechRecognitionErrorEvent,
  type RNSpeechRecognitionResultEvent,
} from './speechRecognition';
