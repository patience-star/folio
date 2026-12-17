import type { Flashcard, ReviewRating } from '../types';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

export interface ScheduleResult {
  easeFactor: number;
  interval: number; // in days (0 means short intraday re-learn)
  repetitions: number;
  nextReviewAt: number;
  label: string;
}

/**
 * Classic SM-2 spaced repetition adapted with 4 ergonomic mobile ratings:
 * 1 = Again (重来), 2 = Hard (困难), 3 = Good (记得), 4 = Easy (简单)
 */
export function calculateSM2(
  card: Pick<Flashcard, 'easeFactor' | 'interval' | 'repetitions'>,
  rating: ReviewRating,
  now = Date.now()
): ScheduleResult {
  let ef = card.easeFactor || 2.5;
  let reps = card.repetitions || 0;
  let interval = card.interval || 0;

  if (rating === 1) {
    // Forgot — relearn in 10 minutes
    reps = 0;
    interval = 0;
    ef = Math.max(1.3, ef - 0.2);
    return {
      easeFactor: round2(ef),
      interval,
      repetitions: reps,
      nextReviewAt: now + 10 * MINUTE,
      label: '10 分钟后',
    };
  }

  if (rating === 2) {
    // Hard
    ef = Math.max(1.3, ef - 0.15);
    interval = reps === 0 ? 1 : Math.max(1, Math.round(interval * 1.2));
    reps = Math.max(1, reps + 1);
  } else if (rating === 3) {
    // Good
    if (reps === 0) {
      interval = 1;
    } else if (reps === 1) {
      interval = 6;
    } else {
      interval = Math.max(1, Math.round(interval * ef));
    }
    reps += 1;
  } else {
    // Easy
    ef = Math.min(3.0, ef + 0.15);
    if (reps === 0) {
      interval = 4;
    } else if (reps === 1) {
      interval = 8;
    } else {
      interval = Math.max(2, Math.round(interval * ef * 1.3));
    }
    reps += 1;
  }

  return {
    easeFactor: round2(ef),
    interval,
    repetitions: reps,
    nextReviewAt: now + interval * DAY,
    label: formatIntervalDays(interval),
  };
}

export function formatIntervalDays(days: number): string {
  if (days <= 0) return '10 分钟后';
  if (days === 1) return '1 天后';
  if (days < 30) return `${days} 天后`;
  const months = Math.round(days / 30);
  return `${months} 个月后`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
