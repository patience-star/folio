import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  BookOpen,
  CalendarCheck,
  Compass,
  GraduationCap,
  Layers,
  Loader2,
  Network,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { CoachMessage, CoachMode, Flashcard, StudyItem } from '../types';
import { MarkdownView } from './MarkdownView';

interface CoachViewProps {
  items: StudyItem[];
  flashcards: Flashcard[];
  dueCount: number;
  messages: CoachMessage[];
  busy: boolean;
  error: string | null;
  providerLabel: string;
  onSend: (prompt: string, mode: CoachMode, scopedItemIds: string[]) => Promise<void>;
  onClearHistory: () => Promise<void>;
  onSaveAsFlashcard: (question: string, answer: string) => Promise<void>;
  onJumpToReview: () => void;
  onOpenItem: (itemId: string) => void;
}

const MODE_META: Array<{
  id: CoachMode;
  label: string;
  desc: string;
}> = [
  {
    id: 'socratic',
    label: '苏格拉底引导',
    desc: '不直接灌答案，用循序渐进的追问引导你自己想通底层原理',
  },
  {
    id: 'feynman',
    label: '费曼抽查官',
    desc: '邀请你用大白话复述知识点，家教帮你找逻辑漏洞并打分补漏',
  },
  {
    id: 'exam',
    label: '综合考官',
    desc: '结合库内多篇资料出应用/公式推导题，提交回答后逐条批改',
  },
];

export function CoachView({
  items,
  flashcards,
  dueCount,
  messages,
  busy,
  error,
  providerLabel,
  onSend,
  onClearHistory,
  onSaveAsFlashcard,
  onJumpToReview,
  onOpenItem,
}: CoachViewProps) {
  const [mode, setMode] = useState<CoachMode>('socratic');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [input, setInput] = useState('');
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});
  const streamRef = useRef<HTMLDivElement>(null);

  const inboxCount = items.filter((i) => i.status === 'inbox').length;
  const activeModeMeta = MODE_META.find((m) => m.id === mode) || MODE_META[0];

  useEffect(() => {
    const el = streamRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, busy]);

  const toggleItemScope = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const triggerPrompt = async (prompt: string, overrideMode?: CoachMode) => {
    const text = prompt.trim();
    if (!text || busy) return;
    if (overrideMode) setMode(overrideMode);
    setInput('');
    await onSend(text, overrideMode || mode, selectedIds);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void triggerPrompt(input);
  };

  const findPrecedingPrompt = (idx: number): string => {
    for (let i = idx - 1; i >= 0; i--) {
      if (messages[i].role === 'user') return messages[i].content;
    }
    return 'AI 家教重点辅导笔记';
  };

  return (
    <div className="coach-shell">
      <div className="coach-container">
        {/* Header + Live Study Pulse */}
        <header className="coach-header">
          <div className="coach-header-top">
            <div>
              <h1 className="editorial-page-title" style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                <GraduationCap size={24} strokeWidth={1.8} />
                <span>AI 辅导家教</span>
              </h1>
              <p className="settings-desc" style={{ marginTop: 3 }}>
                跨资料知识串联 · 每日复习规划 · 苏格拉底启发追问与费曼抽查
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="mode-chip">{providerLabel}</span>
              {messages.length > 0 && (
                <button
                  type="button"
                  className="icon-btn danger"
                  onClick={() => void onClearHistory()}
                  title="清空家教对话"
                  aria-label="清空家教对话"
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          </div>

          {/* Live Study Metrics Strip */}
          <div className="coach-pulse-row">
            <div className="pulse-stat">
              <BookOpen size={14} />
              <span>知识库 <strong>{items.length}</strong> 份</span>
            </div>
            <button
              type="button"
              className="pulse-stat is-link"
              onClick={() => {
                const firstInbox = items.find((i) => i.status === 'inbox') || items[0];
                if (firstInbox) onOpenItem(firstInbox.id);
              }}
            >
              <Sparkles size={14} />
              <span>待整理 <strong>{inboxCount}</strong> 份</span>
            </button>
            <button type="button" className="pulse-stat is-link" onClick={onJumpToReview}>
              <Layers size={14} />
              <span>到期闪卡 <strong>{dueCount}</strong> / {flashcards.length}</span>
            </button>
          </div>
        </header>

        {/* Control Deck: Scope + Mode + Quick Actions */}
        <section className="coach-controls" aria-label="家教模式与资料范围">
          {/* Teaching Mode Switcher */}
          <div className="coach-mode-row">
            <div className="segmented" role="tablist" aria-label="家教风格">
              {MODE_META.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={mode === m.id}
                  className={`segmented-btn ${mode === m.id ? 'active' : ''}`}
                  onClick={() => setMode(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <div className="coach-mode-desc">{activeModeMeta.desc}</div>
          </div>

          {/* Material Scope Picker */}
          {items.length > 0 && (
            <div className="coach-scope-row">
              <span className="coach-scope-label">辅导范围：</span>
              <button
                type="button"
                className={`scope-pill ${selectedIds.length === 0 ? 'active' : ''}`}
                onClick={() => setSelectedIds([])}
              >
                全部资料（{items.length}）
              </button>
              {items.slice(0, 6).map((item) => {
                const active = selectedIds.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`scope-pill ${active ? 'active' : ''}`}
                    onClick={() => toggleItemScope(item.id)}
                    title={item.title}
                  >
                    {item.title.slice(0, 14)}
                    {item.title.length > 14 ? '…' : ''}
                  </button>
                );
              })}
            </div>
          )}

          {/* 3 One-Tap Coach Workflows — Full cards before chat starts, compact strip during conversation */}
          {messages.length === 0 ? (
            <div className="coach-actions-grid">
              <button
                type="button"
                className="coach-action-card"
                disabled={busy}
                onClick={() =>
                  void triggerPrompt(
                    '请诊断我当前的知识库与闪卡进度，为我制定一份 25 分钟的今日学习与复习计划。',
                    'socratic'
                  )
                }
              >
                <CalendarCheck size={16} />
                <div>
                  <div className="coach-action-title">规划今日学习</div>
                  <div className="coach-action-sub">结合待整理与到期闪卡排期</div>
                </div>
              </button>

              <button
                type="button"
                className="coach-action-card"
                disabled={busy}
                onClick={() =>
                  void triggerPrompt(
                    '请帮我跨资料串联选中学习资料之间的底层联系，提炼一个统一的心智模型。',
                    'socratic'
                  )
                }
              >
                <Network size={16} />
                <div>
                  <div className="coach-action-title">串联跨资料知识</div>
                  <div className="coach-action-sub">打通不同笔记间的底层关联</div>
                </div>
              </button>

              <button
                type="button"
                className="coach-action-card"
                disabled={busy}
                onClick={() =>
                  void triggerPrompt(
                    mode === 'feynman'
                      ? '请挑一个我最容易混淆的核心概念，让我用费曼大白话讲给你听并帮我纠偏。'
                      : '请结合我的资料出一道有深度的综合思考或公式推导题，考考我是否真懂了。',
                    mode === 'feynman' ? 'feynman' : 'exam'
                  )
                }
              >
                <Compass size={16} />
                <div>
                  <div className="coach-action-title">
                    {mode === 'feynman' ? '开始费曼口头抽查' : '发起综合追问测验'}
                  </div>
                  <div className="coach-action-sub">
                    {mode === 'feynman' ? '你来讲、家教点评漏洞并打分' : '做完由家教批改并存错题卡'}
                  </div>
                </div>
              </button>
            </div>
          ) : (
            <div className="qa-quick-bar">
              <button
                type="button"
                className="qa-mini-pill"
                disabled={busy}
                onClick={() =>
                  void triggerPrompt(
                    '请诊断我当前的知识库与闪卡进度，为我制定一份 25 分钟的今日学习与复习计划。',
                    'socratic'
                  )
                }
              >
                规划今日学习
              </button>
              <button
                type="button"
                className="qa-mini-pill"
                disabled={busy}
                onClick={() =>
                  void triggerPrompt(
                    '请帮我跨资料串联选中学习资料之间的底层联系，提炼一个统一的心智模型。',
                    'socratic'
                  )
                }
              >
                串联跨资料知识
              </button>
              <button
                type="button"
                className="qa-mini-pill"
                disabled={busy}
                onClick={() =>
                  void triggerPrompt(
                    mode === 'feynman'
                      ? '请挑一个我最容易混淆的核心概念，让我用费曼大白话讲给你听并帮我纠偏。'
                      : '请结合我的资料出一道有深度的综合思考或公式推导题，考考我是否真懂了。',
                    mode === 'feynman' ? 'feynman' : 'exam'
                  )
                }
              >
                {mode === 'feynman' ? '费曼口头抽查' : '综合追问测验'}
              </button>
            </div>
          )}
        </section>

        {/* Tutoring Conversation Stream */}
        <section ref={streamRef} className="coach-stream" aria-label="AI 辅导对话区">
          {messages.length === 0 ? (
            <div className="coach-empty">
              <GraduationCap size={28} strokeWidth={1.5} color="var(--ink-primary)" />
              <h3>你的专属学习私教已就位</h3>
              <p>
                点上方任意快捷任务开启今天的辅导，或者直接把你学到模糊的地方、刚写完的解题思路发给我，我会按「{activeModeMeta.label}」方式一步步带你弄透。
              </p>
            </div>
          ) : (
            messages.map((msg, idx) => (
              <div key={msg.id} className={`qa-bubble-row is-${msg.role}`}>
                <div className={`qa-bubble is-${msg.role}`}>
                  {msg.role === 'user' ? (
                    <span>{msg.content}</span>
                  ) : (
                    <>
                      <div className="coach-msg-badge">
                        {MODE_META.find((m) => m.id === msg.mode)?.label || 'AI 家教'}
                      </div>
                      <MarkdownView content={msg.content} />
                      <div className="qa-bubble-actions">
                        <button
                          type="button"
                          className="qa-card-save-btn"
                          disabled={Boolean(savedIds[msg.id])}
                          onClick={async () => {
                            await onSaveAsFlashcard(findPrecedingPrompt(idx), msg.content);
                            setSavedIds((prev) => ({ ...prev, [msg.id]: true }));
                          }}
                        >
                          <BookmarkPlus size={13} />
                          <span>{savedIds[msg.id] ? '已存为错题闪卡' : '存为错题闪卡'}</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            ))
          )}

          {busy && (
            <div className="qa-bubble-row is-assistant">
              <div className="qa-bubble is-assistant qa-thinking">
                <Loader2 size={14} className="spin" />
                <span>家教正在翻阅你的资料库并组织辅导思路…</span>
              </div>
            </div>
          )}

          {error && <div className="notice-banner error">{error}</div>}
        </section>

        {/* Bottom Composer */}
        <form className="coach-composer" onSubmit={handleSubmit}>
          <input
            type="text"
            className="qa-input"
            placeholder={
              mode === 'feynman'
                ? '试着用自己的大白话复述一个概念，让家教帮你挑漏洞…'
                : mode === 'exam'
                  ? '输入你的解题思路，或指定主题让家教出综合题…'
                  : '告诉我你哪里卡住了，家教会一步步启发你…'
            }
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={busy}
          />
          <button
            type="submit"
            className="qa-send-btn"
            disabled={!input.trim() || busy}
            aria-label="发送给 AI 家教"
          >
            {busy ? <Loader2 size={16} className="spin" /> : <Send size={16} />}
          </button>
        </form>
      </div>
    </div>
  );
}
