export type ServiceBoundary = 'local-device' | 'external-provider';
export {
  AI_ASSISTANT_DISABLED_MESSAGE,
  buildGeminiPrompt,
  buildGeminiRevisionPrompt,
  createGeminiCommandService,
  type GeminiCatalog,
  type GeminiInterpretationInput,
  type GeminiRevisionInput,
} from './geminiCommandService';
