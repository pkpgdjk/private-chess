import { AppCard } from '@/components/web/cards/AppCard';
import { openingMap } from '@/constants/openings';
import { qualityLabel } from '@/constants/quality';

import styles from './page.module.css';

const tacticLanes = [
  {
    body: 'Find checks, captures, and threats before touching a piece.',
    label: qualityLabel.good,
    title: 'Candidate scan',
  },
  {
    body: 'Spot undefended pieces once the opening structure is settled.',
    label: qualityLabel.excellent,
    title: 'Loose piece check',
  },
  {
    body: 'Compare your forcing instinct with a calmer developing move.',
    label: qualityLabel.inaccuracy,
    title: 'Tempo choice',
  },
] as const;

const openingPrompts = [
  'Name the pawn break this setup invites.',
  'Choose the piece that should improve first.',
  'Find the square your opponent wants next.',
  'Mark the safest castling plan.',
  'Look for the first tactical contact.',
  'Pick the move that completes development.',
] as const;

const openingCards = Object.entries(openingMap).map(([moves, name], index) => ({
  moves,
  name,
  prompt: openingPrompts[index % openingPrompts.length],
}));

export default function TacticsPage() {
  return (
    <section className={styles.tactics} aria-labelledby="tactics-title">
      <header className={styles.header}>
        <h1 id="tactics-title">Tactics &amp; opening habits</h1>
        <p className={styles.summary}>
          Short calculation prompts for board awareness, piece safety, and opening plans.
        </p>
      </header>

      <div className={styles.sectionHeader}>
        <h2>Focus habits</h2>
        <span>{tacticLanes.length} drills</span>
      </div>
      <div className={styles.laneGrid} aria-label="Tactic focus lanes">
        {tacticLanes.map((lane) => (
          <AppCard className={styles.laneCard} key={lane.title}>
            <div className={styles.cardTop}>
              <h3>{lane.title}</h3>
              <span className={styles.badge}>{lane.label}</span>
            </div>
            <p className={styles.body}>{lane.body}</p>
          </AppCard>
        ))}
      </div>

      <div className={styles.sectionHeader}>
        <h2>Opening library</h2>
        <span>{openingCards.length} openings</span>
      </div>
      <div className={styles.openingGrid} aria-label="Opening practice cards">
        {openingCards.map((opening) => (
          <AppCard className={styles.openingCard} key={opening.moves}>
            <div className={styles.cardTop}>
              <h3>{opening.name}</h3>
            </div>
            <p className={styles.moves}>{opening.moves}</p>
            <p className={styles.prompt}>{opening.prompt}</p>
          </AppCard>
        ))}
      </div>
    </section>
  );
}
