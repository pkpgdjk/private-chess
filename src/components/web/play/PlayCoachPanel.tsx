'use client';

import Image from 'next/image';
import type { FormEvent } from 'react';

import type { CoachModel, MoveQuality, Settings } from '@/types/chess';

export type CoachLanguage = Settings['coachLanguage'];
export type RoutedTier = 'fast' | 'critical' | 'deep';

export type CoachInsight = {
  status: 'idle' | 'loading' | 'streaming' | 'ready' | 'error';
  quality: MoveQuality | null;
  routedTier: RoutedTier | null;
  routedModel: CoachModel | null;
  whatHappened: string;
  fullExplanation: string | null;
  warning: string | null;
  betterMoveExplanation: string | null;
  enemyIdea: string;
  thinkingCue: string;
  focusSquares: string[];
  errorMessage: string | null;
};

export function coachUiCopy(status: CoachInsight['status'], language: CoachLanguage) {
  if (language === 'th') {
    return {
      title: 'โค้ช AI',
      status: {
        idle: 'รอตาเดิน',
        loading: 'กำลังวิเคราะห์…',
        streaming: 'กำลังอธิบาย…',
        ready: 'คิดก่อนเดิน',
        error: 'โค้ชในเครื่อง',
      }[status],
      warning: 'จุดต้องระวัง',
      whatHappened: 'เกิดอะไรขึ้น',
      deepButton: 'อธิบายละเอียด',
      deepLoading: 'กำลังวิเคราะห์เชิงลึก…',
      more: 'คำอธิบายละเอียด',
      betterPlan: 'แผนที่น่าจะดีกว่า',
      enemyIdea: 'แผนของบอท',
      thinkingCue: 'วิธีคิด',
      askTitle: 'ถามโค้ชเพิ่ม',
      askPlaceholder: 'ถามโค้ชเกี่ยวกับตำแหน่งนี้…',
      askButton: 'ถาม',
      askingButton: 'กำลังคิด…',
      expandMore: 'รายละเอียด & ถามโค้ช',
      collapseLess: 'ย่อ',
    };
  }

  return {
    title: 'AI Coach',
    status: {
      idle: 'Waiting',
      loading: 'Analyzing…',
      streaming: 'Streaming…',
      ready: 'Think first',
      error: 'Local guide',
    }[status],
    warning: 'Watch out',
    whatHappened: 'What happened',
    deepButton: 'Deep explanation',
    deepLoading: 'Deep analyzing…',
    more: 'Detailed explanation',
    betterPlan: 'Stronger plan',
    enemyIdea: 'Opponent idea',
    thinkingCue: 'How to think',
    askTitle: 'Ask coach',
    askPlaceholder: 'Ask coach about this position…',
    askButton: 'Ask',
    askingButton: 'Thinking…',
    expandMore: 'Details & Ask',
    collapseLess: 'Compact',
  };
}

const QUICK_ASK_CHIPS: Record<CoachLanguage, string[]> = {
  th: ['แผนต่อไป?', 'บอทจะทำอะไร?', 'มีตาดีกว่านี้ไหม?'],
  en: ["What's the plan?", 'What is the threat?', 'Any better idea?'],
};

type PlayCoachPanelProps = {
  language: CoachLanguage;
  coachCopy: ReturnType<typeof coachUiCopy>;
  coachInsight: CoachInsight;
  qualityLabel: string | null;
  activeTierLabel: string;
  isCoachLive: boolean;
  mobileCoachExpanded: boolean;
  onToggleMobileExpand: () => void;
  canRequestDeep: boolean;
  isLoadingDeep: boolean;
  providerHasKey: boolean;
  onRequestDeep: () => void;
  followUpQuestion: string;
  onChangeFollowUpQuestion: (value: string) => void;
  isAskingFollowUp: boolean;
  visibleFollowUpError: string | null;
  visibleFollowUpReply: string | null;
  onSubmitFollowUp: (event: FormEvent<HTMLFormElement>) => void;
  onQuickAsk: (question: string) => void;
};

export function PlayCoachPanel({
  language,
  coachCopy,
  coachInsight,
  qualityLabel,
  activeTierLabel,
  isCoachLive,
  mobileCoachExpanded,
  onToggleMobileExpand,
  canRequestDeep,
  isLoadingDeep,
  providerHasKey,
  onRequestDeep,
  followUpQuestion,
  onChangeFollowUpQuestion,
  isAskingFollowUp,
  visibleFollowUpError,
  visibleFollowUpReply,
  onSubmitFollowUp,
  onQuickAsk,
}: PlayCoachPanelProps) {
  const quickChips = QUICK_ASK_CHIPS[language];

  return (
    <aside
      aria-label="AI coach"
      className="play-coach"
      data-expanded={mobileCoachExpanded ? 'true' : undefined}
    >
      <div className="play-coach__header">
        <Image
          alt=""
          aria-hidden="true"
          height={491}
          src="/assets/coach-icon-v3.webp"
          unoptimized
          width={320}
        />
        <div className="play-coach__title-group">
          <h2>{coachCopy.title}</h2>
          <div className="play-coach__badges">
            <span className="play-coach__status">
              {isCoachLive ? <i aria-hidden="true" className="play-coach__pulse" /> : null}
              {coachCopy.status}
            </span>
            {qualityLabel ? (
              <span
                className="play-coach__quality"
                data-quality={coachInsight.quality ?? undefined}
              >
                {qualityLabel}
              </span>
            ) : null}
            <span className="play-coach__tier">{activeTierLabel}</span>
          </div>
        </div>
        <button
          aria-expanded={mobileCoachExpanded}
          className="play-coach__toggle"
          onClick={onToggleMobileExpand}
          type="button"
        >
          {mobileCoachExpanded ? `${coachCopy.collapseLess} ▴` : `${coachCopy.expandMore} ▾`}
        </button>
      </div>

      {coachInsight.warning ? (
        <div className="play-coach__card play-coach__warning" role="status">
          <strong>{coachCopy.warning}</strong>
          <p>{coachInsight.warning}</p>
        </div>
      ) : null}

      <div className="play-coach__card">
        <strong>{coachCopy.whatHappened}</strong>
        <p>{coachInsight.whatHappened}</p>

        {(canRequestDeep || isLoadingDeep) && providerHasKey && !coachInsight.fullExplanation ? (
          <button
            className="play-coach__deep-btn"
            disabled={isLoadingDeep || (isCoachLive && !isLoadingDeep)}
            onClick={onRequestDeep}
            type="button"
          >
            {isLoadingDeep ? coachCopy.deepLoading : coachCopy.deepButton}
          </button>
        ) : null}

        {coachInsight.fullExplanation || coachInsight.betterMoveExplanation ? (
          <details className="play-coach__details" open={Boolean(coachInsight.fullExplanation)}>
            <summary>{coachCopy.more}</summary>
            {coachInsight.fullExplanation ? <p>{coachInsight.fullExplanation}</p> : null}
            {coachInsight.betterMoveExplanation ? (
              <p>
                <strong>{coachCopy.betterPlan}: </strong>
                {coachInsight.betterMoveExplanation}
              </p>
            ) : null}
          </details>
        ) : null}
      </div>

      <div className="play-coach__body">
        <div className="play-coach__card">
          <strong>{coachCopy.enemyIdea}</strong>
          <p>{coachInsight.enemyIdea}</p>
        </div>

        <div className="play-coach__card">
          <strong>{coachCopy.thinkingCue}</strong>
          <p>{coachInsight.thinkingCue}</p>
        </div>

        {coachInsight.errorMessage ? (
          <p className="play-coach__error" role="alert">
            {coachInsight.errorMessage}
          </p>
        ) : null}

        <form className="play-coach__ask" onSubmit={onSubmitFollowUp}>
          <label htmlFor="play-coach-follow-up">{coachCopy.askTitle}</label>
          <div className="play-coach__chips" aria-label="Quick coach prompts">
            {quickChips.map((chip) => (
              <button
                className="play-coach__chip"
                disabled={!providerHasKey || isAskingFollowUp}
                key={chip}
                onClick={() => onQuickAsk(chip)}
                type="button"
              >
                {chip}
              </button>
            ))}
          </div>
          <div className="play-coach__ask-row">
            <input
              disabled={!providerHasKey || isAskingFollowUp}
              id="play-coach-follow-up"
              maxLength={400}
              onChange={(event) => onChangeFollowUpQuestion(event.currentTarget.value)}
              placeholder={coachCopy.askPlaceholder}
              type="text"
              value={followUpQuestion}
            />
            <button
              disabled={!providerHasKey || isAskingFollowUp || !followUpQuestion.trim()}
              type="submit"
            >
              {isAskingFollowUp ? coachCopy.askingButton : coachCopy.askButton}
            </button>
          </div>
          {visibleFollowUpError ? (
            <p className="play-coach__error" role="alert">
              {visibleFollowUpError}
            </p>
          ) : null}
          {visibleFollowUpReply ? (
            <div className="play-coach__answer">
              <p>{visibleFollowUpReply}</p>
            </div>
          ) : null}
        </form>
      </div>
    </aside>
  );
}
