import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Loader2,
  MessageCircleQuestion,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { QAMessage, StudyItem } from '../types';
import { MarkdownView } from './MarkdownView';

interface AskAIDrawerProps {
  item: StudyItem;
  messages: QAMessage[];
  asking: boolean;
  error: string | null;
  providerLabel: string;
  onAsk: (question: string) => Promise<void>;
  onClearHistory: () => Promise<void>;
  onSaveAsFlashcard: (question: string, answer: string) => Promise<void>;
  onClose: () => void;
}

const STARTER_PROMPTS = [
  '用生活中的例子再讲一遍核心概念',
  '把里面的核心公式拆开推导给我看',
  '出 1 道小测验考考我是否真的懂了',
];

export function AskAIDrawer({
  item,
  messages,
  asking,
  error,
  providerLabel,
  onAsk,
  onClearHistory,
  onSaveAsFlashcard,
  onClose,
}: AskAIDrawerProps) {
  const [input, setInput] = useState('');
  const [savedMsgIds, setSavedMsgIds] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, asking]);

  const submitQuestion = async (text: string) => {
    const q = text.trim();
    if (!q || asking) return;
    setInput('');
    await onAsk(q);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitQuestion(input);
  };

  const findPrecedingQuestion = (idx: number): string => {
    for (let i = idx - 1; i >= 0; i--) {
      if (messages[i].role === 'user') return messages[i].content;
    }
    return `关于「${item.title}」的重点问答`;
  };

  return (
    <div
      className="qa-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="随手问 AI 学习助教"
    >
      <aside className="qa-drawer" onClick={(e) => e.stopPropagation()}>
        <header className="qa-header">
          <div className="qa-header-left">
            <div className="qa-title-row">
              <MessageCircleQuestion size={17} />
              <h2>AI 随手问</h2>
              <span className="mode-chip" style={{ padding: '2px 8px', fontSize: 11 }}>
                {providerLabel}
              </span>
            </div>
            <div className="qa-context-sub">正在围绕：《{item.title}》</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            {messages.length > 0 && (
              <button
                type="button"
                className="icon-btn danger"
                onClick={() => void onClearHistory()}
                title="清空本篇问答记录"
                aria-label="清空本篇问答记录"
              >
                <Trash2 size={15} />
              </button>
            )}
            <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭问答">
              <X size={17} />
            </button>
          </div>
        </header>

        <div ref={scrollRef} className="qa-messages">
          {messages.length === 0 ? (
            <div className="qa-welcome">
              <div className="qa-welcome-icon">
                <Sparkles size={18} />
              </div>
              <h3>读到卡壳的地方，随时问我</h3>
              <p>
                我已经读过当前资料的正文、公式与笔记。你可以直接追问任何概念、符号含义或让我出题抽查你。
              </p>
              <div className="qa-starter-list">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="qa-starter-chip"
                    disabled={asking}
                    onClick={() => void submitQuestion(prompt)}
                  >
                    <span>{prompt}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, idx) => (
              <div key={msg.id} className={`qa-bubble-row is-${msg.role}`}>
                <div className={`qa-bubble is-${msg.role}`}>
                  {msg.role === 'user' ? (
                    <span>{msg.content}</span>
                  ) : (
                    <>
                      <MarkdownView content={msg.content} />
                      <div className="qa-bubble-actions">
                        <button
                          type="button"
                          className="qa-card-save-btn"
                          disabled={Boolean(savedMsgIds[msg.id])}
                          onClick={async () => {
                            await onSaveAsFlashcard(findPrecedingQuestion(idx), msg.content);
                            setSavedMsgIds((prev) => ({ ...prev, [msg.id]: true }));
                          }}
                        >
                          <BookmarkPlus size={13} />
                          <span>{savedMsgIds[msg.id] ? '已存为复习闪卡' : '存为复习闪卡'}</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            ))
          )}

          {asking && (
            <div className="qa-bubble-row is-assistant">
              <div className="qa-bubble is-assistant qa-thinking">
                <Loader2 size={14} className="spin" />
                <span>正在结合当前资料思考解答…</span>
              </div>
            </div>
          )}

          {error && <div className="notice-banner error">{error}</div>}
        </div>

        <div className="qa-footer">
          {messages.length > 0 && (
            <div className="qa-quick-bar">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="qa-mini-pill"
                  disabled={asking}
                  onClick={() => void submitQuestion(prompt)}
                >
                  {prompt.slice(0, 10)}…
                </button>
              ))}
            </div>
          )}
          <form className="qa-form" onSubmit={handleSubmit}>
            <input
              type="text"
              className="qa-input"
              placeholder="输入你没看懂的概念、公式或追问…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={asking}
            />
            <button
              type="submit"
              className="qa-send-btn"
              disabled={!input.trim() || asking}
              aria-label="发送提问"
            >
              {asking ? <Loader2 size={16} className="spin" /> : <Send size={16} />}
            </button>
          </form>
        </div>
      </aside>
    </div>
  );
}
