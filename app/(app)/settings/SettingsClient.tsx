'use client';

import { useEffect, useState } from 'react';

import { apiJson } from '@/client/api';
import { useSettingsStore } from '@/client/stores/settingsStore';
import {
  type CoachMemoryItem,
  getCoachModelNormalizationPatch,
  SettingsPanel,
} from '@/components/web/settings/SettingsPanel';

export function SettingsClient() {
  const settings = useSettingsStore((state) => state.settings);
  const isLoading = useSettingsStore((state) => state.isLoading);
  const error = useSettingsStore((state) => state.error);
  const loadSettings = useSettingsStore((state) => state.loadSettings);
  const updateSettings = useSettingsStore((state) => state.updateSettings);
  const { coachModel, coachProvider } = settings;

  const [coachMemory, setCoachMemory] = useState<CoachMemoryItem[]>([]);
  const [isClearingMemory, setIsClearingMemory] = useState(false);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    let isMounted = true;
    void apiJson<{ coachMemory: CoachMemoryItem[] }>('/api/coach-memory')
      .then((res) => {
        if (isMounted && Array.isArray(res.coachMemory)) {
          setCoachMemory(res.coachMemory);
        }
      })
      .catch(() => undefined);

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    const patch = getCoachModelNormalizationPatch({
      coachModel,
      coachProvider,
    });

    if (patch) {
      void updateSettings(patch);
    }
  }, [coachModel, coachProvider, updateSettings]);

  const handleClearMemory = async () => {
    if (isClearingMemory) {
      return;
    }
    setIsClearingMemory(true);
    try {
      await apiJson<{ ok: boolean }>('/api/coach-memory', { method: 'DELETE' });
      setCoachMemory([]);
    } finally {
      setIsClearingMemory(false);
    }
  };

  return (
    <SettingsPanel
      coachMemory={coachMemory}
      error={error}
      isClearingMemory={isClearingMemory}
      isLoading={isLoading}
      onClearCoachMemory={handleClearMemory}
      onPatch={updateSettings}
      settings={settings}
    />
  );
}
