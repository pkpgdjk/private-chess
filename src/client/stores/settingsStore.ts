'use client';

import { create } from 'zustand';

import { apiJson } from '@/client/api';
import { defaultSettings } from '@/constants/settings';
import type { Settings } from '@/types/chess';

type SettingsResponse = {
  settings: Settings;
};

export type SettingsPatch = Partial<Settings> & {
  geminiApiKey?: string;
  anthropicApiKey?: string;
  openaiApiKey?: string;
};

type SettingsStore = {
  settings: Settings;
  hasLoaded: boolean;
  isLoading: boolean;
  error: string | null;
  loadSettings: (force?: boolean) => Promise<void>;
  updateSettings: (patch: SettingsPatch) => Promise<void>;
};

let inFlightLoad: Promise<void> | null = null;

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  settings: defaultSettings,
  hasLoaded: false,
  isLoading: false,
  error: null,

  loadSettings: async (force = false) => {
    if (get().hasLoaded && !force) {
      return;
    }

    if (inFlightLoad) {
      return inFlightLoad;
    }

    set({ isLoading: true, error: null });

    inFlightLoad = (async () => {
      try {
        const { settings } = await apiJson<SettingsResponse>('/api/settings');
        set({ settings, isLoading: false, hasLoaded: true });
      } catch (error) {
        set({
          error: error instanceof Error ? error.message : 'Failed to load settings',
          isLoading: false,
        });
      } finally {
        inFlightLoad = null;
      }
    })();

    return inFlightLoad;
  },

  updateSettings: async (patch) => {
    const previous = get().settings;
    const {
      geminiApiKey: _geminiApiKey,
      anthropicApiKey: _anthropicApiKey,
      openaiApiKey: _openaiApiKey,
      ...settingsPatch
    } = patch;
    const nextSettings = { ...previous, ...settingsPatch };
    set({ settings: nextSettings, error: null });

    try {
      const { settings } = await apiJson<SettingsResponse>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      set({ settings, hasLoaded: true });
    } catch (error) {
      set({
        settings: previous,
        error: error instanceof Error ? error.message : 'Failed to save settings',
      });
    }
  },
}));
