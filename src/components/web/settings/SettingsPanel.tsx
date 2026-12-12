'use client';

import type { FormEvent } from 'react';

import {
  COACH_MODEL_OPTIONS,
  COACH_PROVIDER_OPTIONS,
  getCoachModelNormalizationPatch,
  getCompatibleCoachModel,
  getProviderApiKeyField,
  getProviderLabel,
  hasProviderApiKey,
  type CoachOption,
} from '@/constants/coach';
import type { CoachEffort, CoachProvider, Settings } from '@/types/chess';

import styles from './SettingsPanel.module.css';

export { getCoachModelNormalizationPatch, getCompatibleCoachModel };

type SettingsPatch = Partial<Settings> & {
  geminiApiKey?: string;
  anthropicApiKey?: string;
  openaiApiKey?: string;
};

export type CoachMemoryItem = {
  id: string;
  label: string;
  detail: string;
  severity: 'low' | 'medium' | 'high';
  count: number;
  lastSeen: number;
};

type SettingsPanelProps = {
  settings: Settings;
  isLoading: boolean;
  error: string | null;
  coachMemory?: CoachMemoryItem[];
  isClearingMemory?: boolean;
  onClearCoachMemory?: () => void | Promise<void>;
  onPatch: (patch: SettingsPatch) => void | Promise<void>;
};

const effortOptions: CoachOption<CoachEffort>[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

const levelOptions: CoachOption<Settings['coachLevel']>[] = [
  { value: 'beginner', label: 'Beginner' },
  { value: 'intermediate', label: 'Steady' },
  { value: 'advanced', label: 'Sharp' },
];

const languageOptions: CoachOption<Settings['coachLanguage']>[] = [
  { value: 'en', label: 'English' },
  { value: 'th', label: 'Thai' },
];

const inputModeOptions: CoachOption<Settings['pieceDragOrTap']>[] = [
  { value: 'drag', label: 'Drag & Tap' },
  { value: 'tap', label: 'Tap squares only' },
];

const boardThemeOptions: CoachOption<Settings['boardTheme']>[] = [
  { value: 'classic', label: 'Purrmate Lavender' },
  { value: 'dark', label: 'Midnight Slate' },
  { value: 'marble', label: 'Mint Marble' },
];

const pieceSetOptions: CoachOption<Settings['pieceSet']>[] = [
  { value: 'unicode', label: 'Purrmate Cute' },
  { value: 'svg', label: 'Classic Staunton' },
];

function patchSetting<K extends keyof Settings>(
  onPatch: SettingsPanelProps['onPatch'],
  key: K,
  value: Settings[K],
) {
  void onPatch({ [key]: value } as Partial<Settings>);
}

function SelectControl<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: CoachOption<T>[];
  onChange: (value: T) => void;
}) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <select
        className={styles.select}
        onChange={(event) => onChange(event.currentTarget.value as T)}
        value={value}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function ToggleControl({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={styles.toggle}>
      <span>{label}</span>
      <input
        checked={checked}
        onChange={(event) => onChange(event.currentTarget.checked)}
        type="checkbox"
      />
    </label>
  );
}

function RangeControl({
  label,
  max,
  min,
  step = 1,
  suffix,
  value,
  onChange,
}: {
  label: string;
  max: number;
  min: number;
  step?: number;
  suffix?: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className={styles.range}>
      <span className={styles.rangeHeader}>
        <span>{label}</span>
        <strong>
          {value}
          {suffix}
        </strong>
      </span>
      <input
        max={max}
        min={min}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
        step={step}
        type="range"
        value={value}
      />
    </label>
  );
}

function ApiKeyControl({
  provider,
  saved,
  onPatch,
}: {
  provider: CoachProvider;
  saved: boolean;
  onPatch: SettingsPanelProps['onPatch'];
}) {
  const label = `${getProviderLabel(provider)} API key`;
  const patchKey = getProviderApiKeyField(provider);
  const inputId = `api-key-${provider}`;

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const value = formData.get('apiKey');
    const trimmed = typeof value === 'string' ? value.trim() : '';

    if (!trimmed) {
      return;
    }

    void onPatch({ [patchKey]: trimmed });
    form.reset();
  };

  return (
    <div className={styles.secretField}>
      <span className={styles.secretHeader}>
        <label htmlFor={inputId}>{label}</label>
        <strong className={styles.secretBadge} data-saved={saved ? 'true' : 'false'}>
          {saved ? 'Saved' : 'Not saved'}
        </strong>
      </span>
      <form className={styles.secretInputRow} onSubmit={save}>
        <input
          autoComplete="off"
          id={inputId}
          name="apiKey"
          placeholder={saved ? 'Replace saved key…' : 'Paste API key…'}
          type="password"
        />
        <button type="submit">Save key</button>
      </form>
    </div>
  );
}

export function SettingsPanel({
  settings,
  isLoading,
  error,
  coachMemory = [],
  isClearingMemory = false,
  onClearCoachMemory,
  onPatch,
}: SettingsPanelProps) {
  const providerModels = COACH_MODEL_OPTIONS[settings.coachProvider];
  const coachModel = getCompatibleCoachModel(settings);
  const hasSelectedProviderKey = hasProviderApiKey(settings);

  const updateProvider = (provider: CoachProvider) => {
    const firstModel = COACH_MODEL_OPTIONS[provider][0].value;
    void onPatch({ coachProvider: provider, coachModel: firstModel });
  };

  return (
    <section className={styles.page} aria-labelledby="settings-title">
      <header className={styles.header}>
        <div>
          <h1 id="settings-title">Settings</h1>
          <p className={styles.subtitle}>
            Configure your AI coach model, API key, and study board preferences.
          </p>
        </div>
        <span className={styles.status}>
          {isLoading ? 'Syncing…' : 'Auto-saved'}
        </span>
      </header>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      <div className={styles.grid}>
        <section className={styles.card} aria-labelledby="settings-coach">
          <div className={styles.cardHeader}>
            <h2 id="settings-coach">AI Coach</h2>
            <p>Provider, reasoning depth, and encrypted personal API key.</p>
          </div>

          <div className={styles.fields}>
            <SelectControl
              label="Provider"
              onChange={updateProvider}
              options={COACH_PROVIDER_OPTIONS}
              value={settings.coachProvider}
            />
            <SelectControl
              label="Model"
              onChange={(value) => patchSetting(onPatch, 'coachModel', value)}
              options={providerModels}
              value={coachModel}
            />
            <SelectControl
              label="Thinking effort"
              onChange={(value) => patchSetting(onPatch, 'coachEffort', value)}
              options={effortOptions}
              value={settings.coachEffort}
            />
            <SelectControl
              label="Coach level"
              onChange={(value) => patchSetting(onPatch, 'coachLevel', value)}
              options={levelOptions}
              value={settings.coachLevel}
            />
            <SelectControl
              label="Language"
              onChange={(value) =>
                patchSetting(onPatch, 'coachLanguage', value)
              }
              options={languageOptions}
              value={settings.coachLanguage}
            />
            <ApiKeyControl
              onPatch={onPatch}
              provider={settings.coachProvider}
              saved={hasSelectedProviderKey}
            />
          </div>

          {settings.coachProvider === 'gemini' ? (
            <p className={styles.helperNote}>
              <strong>Hybrid Auto-Speed:</strong> routine moves auto-run on{' '}
              <code>Gemini 3.5 Flash-Lite</code> (~1s with Stockfish eval), while critical turns
              and the Deep explanation button switch to your selected model.
            </p>
          ) : null}

          <div className={styles.toggles}>
            <ToggleControl
              checked={settings.realTimeCoach}
              label="Real-time coach"
              onChange={(checked) =>
                patchSetting(onPatch, 'realTimeCoach', checked)
              }
            />
            <ToggleControl
              checked={settings.criticalMomentsOnly}
              label="Critical moments only"
              onChange={(checked) =>
                patchSetting(onPatch, 'criticalMomentsOnly', checked)
              }
            />
            <ToggleControl
              checked={settings.threatIndicator}
              label="Threat indicator"
              onChange={(checked) =>
                patchSetting(onPatch, 'threatIndicator', checked)
              }
            />
            <ToggleControl
              checked={settings.showOpeningName}
              label="Opening name"
              onChange={(checked) =>
                patchSetting(onPatch, 'showOpeningName', checked)
              }
            />
            <ToggleControl
              checked={settings.autoSaveGames}
              label="Auto-save matches"
              onChange={(checked) =>
                patchSetting(onPatch, 'autoSaveGames', checked)
              }
            />
            <ToggleControl
              checked={settings.blunderShield}
              label="Blunder shield"
              onChange={(checked) =>
                patchSetting(onPatch, 'blunderShield', checked)
              }
            />
            <ToggleControl
              checked={settings.showEvalBar}
              label="Eval bar"
              onChange={(checked) => patchSetting(onPatch, 'showEvalBar', checked)}
            />
            <ToggleControl
              checked={settings.showArrows}
              label="Coach arrows"
              onChange={(checked) => patchSetting(onPatch, 'showArrows', checked)}
            />
            <ToggleControl
              checked={settings.aiVoice}
              label="AI voice readout"
              onChange={(checked) => patchSetting(onPatch, 'aiVoice', checked)}
            />
          </div>
        </section>

        <section className={styles.card} aria-labelledby="settings-gameplay">
          <div className={styles.cardHeader}>
            <h2 id="settings-gameplay">Board &amp; Engine</h2>
            <p>Board finish, piece styling, orientation, and Stockfish strength.</p>
          </div>

          <div className={styles.segmented} role="group" aria-label="Default side">
            <button
              aria-pressed={settings.playerColor === 'w'}
              onClick={() => patchSetting(onPatch, 'playerColor', 'w')}
              type="button"
            >
              White
            </button>
            <button
              aria-pressed={settings.playerColor === 'b'}
              onClick={() => patchSetting(onPatch, 'playerColor', 'b')}
              type="button"
            >
              Black
            </button>
          </div>

          <div className={styles.fields}>
            <SelectControl
              label="Board theme"
              onChange={(value) => patchSetting(onPatch, 'boardTheme', value)}
              options={boardThemeOptions}
              value={settings.boardTheme}
            />
            <SelectControl
              label="Piece set"
              onChange={(value) => patchSetting(onPatch, 'pieceSet', value)}
              options={pieceSetOptions}
              value={settings.pieceSet}
            />
            <SelectControl
              label="Input mode"
              onChange={(value) =>
                patchSetting(onPatch, 'pieceDragOrTap', value)
              }
              options={inputModeOptions}
              value={settings.pieceDragOrTap}
            />
          </div>

          <RangeControl
            label="Engine strength"
            max={20}
            min={1}
            onChange={(value) => patchSetting(onPatch, 'botStrength', value)}
            value={settings.botStrength}
          />
          <RangeControl
            label="Engine think budget"
            max={10000}
            min={100}
            onChange={(value) => patchSetting(onPatch, 'botTimeMs', value)}
            step={100}
            suffix=" ms"
            value={settings.botTimeMs}
          />

          <div className={styles.toggles}>
            <ToggleControl
              checked={settings.legalMoveOverlay}
              label="Legal move indicators"
              onChange={(checked) =>
                patchSetting(onPatch, 'legalMoveOverlay', checked)
              }
            />
            <ToggleControl
              checked={settings.boardCoordinates}
              label="Board coordinates"
              onChange={(checked) =>
                patchSetting(onPatch, 'boardCoordinates', checked)
              }
            />
            <ToggleControl
              checked={settings.showCapturedPieces}
              label="Captured pieces &amp; advantage"
              onChange={(checked) =>
                patchSetting(onPatch, 'showCapturedPieces', checked)
              }
            />
            <ToggleControl
              checked={settings.flipBoard}
              label="Flip board perspective"
              onChange={(checked) => patchSetting(onPatch, 'flipBoard', checked)}
            />
            <ToggleControl
              checked={settings.allowUndo}
              label="Allow undo"
              onChange={(checked) => patchSetting(onPatch, 'allowUndo', checked)}
            />
            <ToggleControl
              checked={settings.autoQueenPromotion}
              label="Auto-queen promotion"
              onChange={(checked) =>
                patchSetting(onPatch, 'autoQueenPromotion', checked)
              }
            />
            <ToggleControl
              checked={settings.moveConfirmation}
              label="Confirm moves"
              onChange={(checked) =>
                patchSetting(onPatch, 'moveConfirmation', checked)
              }
            />
            <ToggleControl
              checked={settings.hintButton}
              label="Hint button"
              onChange={(checked) => patchSetting(onPatch, 'hintButton', checked)}
            />
            <ToggleControl
              checked={settings.soundEffects}
              label="Sound effects"
              onChange={(checked) =>
                patchSetting(onPatch, 'soundEffects', checked)
              }
            />
            <ToggleControl
              checked={settings.hapticFeedback}
              label="Haptic feedback"
              onChange={(checked) =>
                patchSetting(onPatch, 'hapticFeedback', checked)
              }
            />
            <ToggleControl
              checked={settings.zenMode}
              label="Zen mode"
              onChange={(checked) => patchSetting(onPatch, 'zenMode', checked)}
            />
          </div>
        </section>

        <section className={styles.card} aria-labelledby="settings-memory">
          <div className={styles.memoryHeader}>
            <div className={styles.cardHeader}>
              <h2 id="settings-memory">Coach Memory</h2>
              <p>Recurring patterns learned from your finished matches and fed to Gemini.</p>
            </div>
            {coachMemory.length > 0 && onClearCoachMemory ? (
              <button
                className={styles.memoryClearBtn}
                disabled={isClearingMemory}
                onClick={() => void onClearCoachMemory()}
                type="button"
              >
                {isClearingMemory ? 'Clearing…' : 'Clear memory'}
              </button>
            ) : null}
          </div>

          {coachMemory.length > 0 ? (
            <div className={styles.memoryList}>
              {coachMemory.slice(0, 6).map((item) => (
                <article
                  className={styles.memoryItem}
                  data-severity={item.severity}
                  key={item.id}
                >
                  <div>
                    <strong>{item.label}</strong>
                    <span>{item.count}x</span>
                  </div>
                  <p>{item.detail}</p>
                </article>
              ))}
            </div>
          ) : (
            <p className={styles.helperNote}>
              No recurring patterns stored yet. Completed games automatically update Coach Memory.
            </p>
          )}
        </section>
      </div>
    </section>
  );
}
