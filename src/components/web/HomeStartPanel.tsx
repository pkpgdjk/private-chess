'use client';

import Link from 'next/link';

import {
  KnightTierIcon,
  PawnTierIcon,
  PlayIcon,
  QueenTierIcon,
  RookTierIcon,
} from '@/components/web/ClubIcons';
import type { Settings } from '@/types/chess';

import styles from './HomeStartPanel.module.css';

type SettingsPatch = Pick<Settings, 'botStrength' | 'playerColor'>;

type HomeStartPanelProps = {
  settings: Settings;
  isLoading: boolean;
  onPatch: (patch: Partial<SettingsPatch>) => void | Promise<void>;
  onStart: () => void;
};

const botLevelPresets = [
  { detail: 'Depth 4', Icon: PawnTierIcon, label: 'Easy', value: 4 },
  { detail: 'Depth 10', Icon: KnightTierIcon, label: 'Club', value: 10 },
  { detail: 'Depth 15', Icon: RookTierIcon, label: 'Strong', value: 15 },
  { detail: 'Depth 20', Icon: QueenTierIcon, label: 'Master', value: 20 },
] as const;

export function HomeStartPanel({
  settings,
  isLoading,
  onPatch,
  onStart,
}: HomeStartPanelProps) {
  return (
    <section className={styles.panel} aria-labelledby="start-setup-title">
      <div className={styles.header}>
        <h2 id="start-setup-title">Match setup</h2>
        <span>{isLoading ? 'Syncing…' : `Engine Level ${settings.botStrength}`}</span>
      </div>

      <div className={styles.sideGroup} role="group" aria-label="Play as">
        <button
          aria-pressed={settings.playerColor === 'w'}
          onClick={() => onPatch({ playerColor: 'w' })}
          type="button"
        >
          <span className={styles.swatchWhite} aria-hidden="true" />
          White
        </button>
        <button
          aria-pressed={settings.playerColor === 'b'}
          onClick={() => onPatch({ playerColor: 'b' })}
          type="button"
        >
          <span className={styles.swatchBlack} aria-hidden="true" />
          Black
        </button>
      </div>

      <div className={styles.presets} role="group" aria-label="AI opponent strength">
        {botLevelPresets.map(({ detail, Icon, label, value }) => (
          <button
            aria-pressed={settings.botStrength === value}
            key={value}
            onClick={() => onPatch({ botStrength: value })}
            type="button"
          >
            <span className={styles.presetIcon} aria-hidden="true">
              <Icon height={17} width={17} />
            </span>
            <strong>{label}</strong>
            <small>{detail}</small>
          </button>
        ))}
      </div>

      <div className={styles.actions}>
        <button className={styles.startButton} onClick={onStart} type="button">
          <PlayIcon height={15} width={15} />
          <span>Start new match</span>
        </button>
        <Link className={styles.resumeLink} href="/play">
          Resume board
        </Link>
      </div>
    </section>
  );
}
