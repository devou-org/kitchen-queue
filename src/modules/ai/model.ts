import { createGoogleGenerativeAI } from '@ai-sdk/google';
import type { LanguageModel } from 'ai';

export type SupportedAIProvider = 'google';

export interface AIModelConfig {
  provider: SupportedAIProvider;
  modelId: string;
}

const DEFAULT_GOOGLE_MODEL = 'gemini-3.5-flash-lite';

export function resolveAIModelConfig(overrideModel?: string): AIModelConfig {
  const provider = (process.env.AI_PROVIDER as SupportedAIProvider) || 'google';
  const rawModel = (overrideModel || process.env.AI_MODEL || DEFAULT_GOOGLE_MODEL).trim();
  const modelId = rawModel.replace(/^models\//, '');
  return { provider, modelId };
}

/**
 * Single multi-provider model factory for Vercel AI SDK.
 * Currently wired to @ai-sdk/google; additional providers can be added here
 * without changing any agent or route handler code.
 */
export function getAIModel(overrideModel?: string): { model: LanguageModel; modelId: string } {
  const { provider, modelId } = resolveAIModelConfig(overrideModel);

  switch (provider) {
    case 'google':
    default: {
      const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
      if (!apiKey) {
        throw new Error('GEMINI_API_KEY environment variable is not configured.');
      }
      const google = createGoogleGenerativeAI({ apiKey });
      return {
        model: google(modelId),
        modelId,
      };
    }
  }
}

