import type { CoachModel, CoachProvider, MoveQuality, Settings } from '@/types/chess';

export type CoachOption<T extends string> = {
  value: T;
  label: string;
};

export const COACH_PROVIDER_OPTIONS: CoachOption<CoachProvider>[] = [
  { value: 'gemini', label: 'Gemini' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'openai', label: 'OpenAI' },
];

export const COACH_MODEL_OPTIONS: Record<CoachProvider, CoachOption<CoachModel>[]> = {
  gemini: [
    { value: 'gemini-hydrogen', label: 'Gemini 4 Hydrogen (Balanced)' },
    { value: 'gemini-neon', label: 'Gemini 4 Neon (Deep)' },
    { value: 'gemini-flash', label: 'Gemini 3.8 Flash (Fast)' },
    { value: 'gemini-flash-lite', label: 'Gemini 3.5 Flash-Lite (Ultra Fast)' },
  ],
  anthropic: [
    { value: 'haiku', label: 'Haiku' },
    { value: 'sonnet', label: 'Sonnet' },
  ],
  openai: [
    { value: 'gpt-mini', label: 'GPT mini' },
    { value: 'gpt', label: 'GPT' },
  ],
};

type ProviderKeyStatus = Pick<
  Settings,
  'coachProvider' | 'hasGeminiKey' | 'hasOpenAIKey' | 'hasAnthropicKey'
>;

type CoachModelSettings = Pick<Settings, 'coachProvider' | 'coachModel'>;

const PROVIDER_LABELS: Record<CoachProvider, string> = {
  gemini: 'Gemini',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
};

const PROVIDER_KEY_FIELDS: Record<
  CoachProvider,
  'geminiApiKey' | 'openaiApiKey' | 'anthropicApiKey'
> = {
  gemini: 'geminiApiKey',
  openai: 'openaiApiKey',
  anthropic: 'anthropicApiKey',
};

const MOVE_QUALITY_LABELS: Record<MoveQuality, { en: string; th: string }> = {
  brilliant: { en: 'Brilliant', th: 'ยอดเยี่ยม' },
  excellent: { en: 'Excellent', th: 'ดีมาก' },
  good: { en: 'Good', th: 'ดี' },
  inaccuracy: { en: 'Inaccuracy', th: 'คลาดเคลื่อน' },
  mistake: { en: 'Mistake', th: 'พลาด' },
  blunder: { en: 'Blunder', th: 'พลาดหนัก' },
};

export function hasProviderApiKey(settings: ProviderKeyStatus): boolean {
  switch (settings.coachProvider) {
    case 'gemini':
      return settings.hasGeminiKey;
    case 'openai':
      return settings.hasOpenAIKey;
    case 'anthropic':
      return settings.hasAnthropicKey;
  }
}

export function getCompatibleCoachModel(settings: CoachModelSettings): CoachModel {
  const providerModels = COACH_MODEL_OPTIONS[settings.coachProvider];
  const modelIsAvailable = providerModels.some(
    (option) => option.value === settings.coachModel,
  );

  return modelIsAvailable ? settings.coachModel : providerModels[0].value;
}

export function getCoachModelNormalizationPatch(
  settings: CoachModelSettings,
): { coachModel: CoachModel } | null {
  const coachModel = getCompatibleCoachModel(settings);

  return coachModel === settings.coachModel ? null : { coachModel };
}

export function getProviderApiKeyField(
  provider: CoachProvider,
): 'geminiApiKey' | 'openaiApiKey' | 'anthropicApiKey' {
  return PROVIDER_KEY_FIELDS[provider];
}

export function getProviderLabel(provider: CoachProvider): string {
  return PROVIDER_LABELS[provider];
}

export function getMoveQualityLabel(
  quality: MoveQuality,
  language: 'en' | 'th' = 'en',
): string {
  return MOVE_QUALITY_LABELS[quality][language];
}
