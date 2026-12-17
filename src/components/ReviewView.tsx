import { useMemo, useState } from 'react';
import { CheckCircle2, Eye, ExternalLink, HelpCircle, RotateCcw } from 'lucide-react';
import type { Flashcard, ReviewRating } from '../types';
import { calculateSM2 } from '../lib/sm2';
import { InlineRichText, MarkdownView } from './MarkdownView';

interface ReviewViewProps {
  allCards: Flashcard[];
  nowMs: number;
  onRateCard: (card: Flashcard, rating: ReviewRating) => Promise<void>;
  onOpenItem: (itemId: string) => void;
  onPracticeAll: () => void;
}

export function ReviewView({
  allCards,
  nowMs,
  onRateCard,
  onOpenItem,
  onPracticeAll,
}: ReviewViewProps) {
  const [revealed, setRevealed] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [sessionDoneCount, setSessionDoneCount] = useState(0);

  const dueCards = useMemo(
    () =>
      allCards
        .filter((c) => c.nextReviewAt <= nowMs)
        .sort((a, b) => a.nextReviewAt - b.nextReviewAt),
    [allCards, nowMs]
  );

  const currentCard = dueCards[0];
  const totalInSession = sessionDoneCount + dueCards.length;
  const progressPct = totalInSession > 0 ? Math.round((sessionDoneCount / totalInSession) * 100) : 100;

  const previews = useMemo(() => {
    if (!currentCard) return null;
    return {
      1: calculateSM2(currentCard, 1).label,
      2: calculateSM2(currentCard, 2).label,
      3: calculateSM2(currentCard, 3).label,
      4: calculateSM2(currentCard, 4).label,
    };
  }, [currentCard]);

  const handleRate = async (rating: ReviewRating) => {
    if (!currentCard) return;
    await onRateCard(currentCard, rating);
    setRevealed(false);
    setShowHint(false);
    if (rating !== 1) {
      setSessionDoneCount((n) => n + 1);
    }
  };

  return (
    <div className="page-scroll">
      <div className="page-container">
        <div className="review-stats-bar">
          <div>
            <h1 className="editorial-page-title">每日间隔复习</h1>
            <p className="settings-desc" style={{ marginTop: 3 }}>
              SM-2 遗忘曲线调度 · 题库共 {allCards.length} 张卡片
            </p>
          </div>
          <span className="mode-chip">待复习 {dueCards.length}</span>
        </div>

        <div className="progress-track" aria-label="今日复习进度">
          <div className="progress-fill" style={{ width: `${progressPct}%` }} />
        </div>

        {!currentCard ? (
          <div className="settings-card empty-state" style={{ minHeight: 320 }}>
            <CheckCircle2 size={36} strokeWidth={1.5} color="var(--ink-primary)" />
            <h3>{allCards.length === 0 ? '还没有复习闪卡' : '今日复习已全部清空'}</h3>
            <p>
              {allCards.length === 0
                ? '在收集箱打开任意资料，点一下「复习闪卡」，AI 会自动生成高质量复习卡片。'
                : '本轮到期卡片已全部巩固完毕，系统会在下次即将遗忘的临界点提醒你回来。'}
            </p>
            {allCards.length > 0 && (
              <button
                type="button"
                className="secondary-btn"
                style={{ marginTop: 8 }}
                onClick={() => {
                  setSessionDoneCount(0);
                  onPracticeAll();
                }}
              >
                <RotateCcw size={14} />
                <span>提前再刷一轮全部卡片</span>
              </button>
            )}
          </div>
        ) : (
          <div className="study-card-stack">
            <article className="study-card">
              <div className="study-card-source">
                <span
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {currentCard.itemTitle}
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ minHeight: 28, padding: '0 8px', fontSize: 12 }}
                  onClick={() => onOpenItem(currentCard.itemId)}
                >
                  <span>原资料</span>
                  <ExternalLink size={12} />
                </button>
              </div>

              <div className="study-card-body">
                <div className="study-card-front">
                  <InlineRichText text={currentCard.front} />
                </div>

                {currentCard.hint && !revealed && (
                  showHint ? (
                    <div className="study-card-hint">
                      提示：<InlineRichText text={currentCard.hint} />
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="secondary-btn"
                      style={{ alignSelf: 'flex-start', minHeight: 34, fontSize: 12.5 }}
                      onClick={() => setShowHint(true)}
                    >
                      <HelpCircle size={13} />
                      <span>看一点提示</span>
                    </button>
                  )
                )}

                {revealed && (
                  <div className="study-card-back">
                    <MarkdownView content={currentCard.back} />
                  </div>
                )}
              </div>

              {!revealed ? (
                <button
                  type="button"
                  className="primary-btn"
                  style={{ width: '100%' }}
                  onClick={() => setRevealed(true)}
                >
                  <Eye size={16} />
                  <span>先在脑中回想，点击揭晓答案</span>
                </button>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontSize: 12, color: 'var(--ink-muted)', textAlign: 'center' }}>
                    刚才回忆起来有多顺畅？
                  </div>
                  <div className="rating-grid">
                    {(
                      [
                        [1, '重来', false],
                        [2, '困难', false],
                        [3, '记得', true],
                        [4, '简单', false],
                      ] as const
                    ).map(([rating, label, isPrimary]) => (
                      <button
                        key={rating}
                        type="button"
                        className={`rating-btn ${isPrimary ? 'is-good' : ''}`}
                        onClick={() => handleRate(rating)}
                      >
                        <span className="rating-label">{label}</span>
                        <span className="rating-interval">{previews?.[rating]}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </article>
          </div>
        )}
      </div>
    </div>
  );
}
