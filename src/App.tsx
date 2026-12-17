import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Camera,
  FileText,
  Globe,
  GraduationCap,
  Inbox,
  Layers,
  Plus,
  Search,
  Settings,
  Sparkles,
  Star,
  Type,
  X,
} from 'lucide-react';
import type {
  AISettings,
  AITemplate,
  CoachMessage,
  CoachMode,
  Flashcard,
  MainTab,
  QAMessage,
  ReviewRating,
  SourceType,
  StudyItem,
  StudyOutput,
  TypographySettings,
} from './types';
import {
  db,
  deleteItemCascade,
  initializeDatabase,
  loadAISettings,
  saveAISettings,
  uid,
} from './lib/db';
import { askItemQuestion, organizeWithAI, runAICoach } from './lib/ai';
import { calculateSM2 } from './lib/sm2';
import {
  applyTypography,
  FONT_PRESETS,
  loadTypographySettings,
  saveTypographySettings,
} from './lib/typography';
import { BrandIcon } from './components/BrandIcon';
import { CaptureModal } from './components/CaptureModal';
import { ItemDetail } from './components/ItemDetail';
import { ReviewView } from './components/ReviewView';
import { CoachView } from './components/CoachView';
import { SettingsView } from './components/SettingsView';
import { FontPopover } from './components/FontPopover';
import { AskAIDrawer } from './components/AskAIDrawer';

type InboxFilter = 'all' | 'inbox' | 'organized' | 'starred';

const SOURCE_META: Record<SourceType, { label: string; Icon: typeof Type }> = {
  text: { label: '文字', Icon: Type },
  url: { label: '链接', Icon: Globe },
  image: { label: '图片', Icon: Camera },
  pdf: { label: 'PDF', Icon: FileText },
};

export function App() {
  const [ready, setReady] = useState(false);
  const [activeTab, setActiveTab] = useState<MainTab>('inbox');
  const [items, setItems] = useState<StudyItem[]>([]);
  const [outputs, setOutputs] = useState<StudyOutput[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [templates, setTemplates] = useState<AITemplate[]>([]);
  const [qaMessages, setQaMessages] = useState<QAMessage[]>([]);
  const [coachMessages, setCoachMessages] = useState<CoachMessage[]>([]);
  const [settings, setSettings] = useState<AISettings>(() => loadAISettings());
  const [typography, setTypography] = useState<TypographySettings>(() => loadTypographySettings());

  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [fontMenuOpen, setFontMenuOpen] = useState(false);
  const [qaOpen, setQaOpen] = useState(false);

  const [filter, setFilter] = useState<InboxFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [organizingTemplateId, setOrganizingTemplateId] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [askingQA, setAskingQA] = useState(false);
  const [qaError, setQaError] = useState<string | null>(null);
  const [coachBusy, setCoachBusy] = useState(false);
  const [coachError, setCoachError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 2600);
  }, []);

  useEffect(() => {
    applyTypography(typography);
  }, [typography]);

  const refreshAll = useCallback(async () => {
    const [allItems, allOutputs, allCards, allTemplates, allQA, allCoach] = await Promise.all([
      db.items.orderBy('updatedAt').reverse().toArray(),
      db.outputs.toArray(),
      db.flashcards.toArray(),
      db.templates.orderBy('createdAt').toArray(),
      db.qaMessages.orderBy('createdAt').toArray(),
      db.coachMessages.orderBy('createdAt').toArray(),
    ]);
    setItems(allItems);
    setOutputs(allOutputs);
    setFlashcards(allCards);
    setTemplates(allTemplates);
    setQaMessages(allQA);
    setCoachMessages(allCoach);
    setNowMs(Date.now());
    setSelectedItemId((prev) => {
      if (prev && allItems.some((i) => i.id === prev)) return prev;
      return allItems[0]?.id ?? null;
    });
  }, []);

  useEffect(() => {
    let active = true;
    initializeDatabase()
      .then(() => refreshAll())
      .then(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, [refreshAll]);

  const dueCount = useMemo(() => {
    return flashcards.filter((c) => c.nextReviewAt <= nowMs).length;
  }, [flashcards, nowMs]);

  const counts = useMemo(() => {
    return {
      all: items.length,
      inbox: items.filter((i) => i.status === 'inbox').length,
      organized: items.filter((i) => i.status === 'organized').length,
      starred: items.filter((i) => i.starred).length,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === 'inbox' && item.status !== 'inbox') return false;
      if (filter === 'organized' && item.status !== 'organized') return false;
      if (filter === 'starred' && !item.starred) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.rawContent.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [items, filter, searchQuery]);

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedItemId) ?? null,
    [items, selectedItemId]
  );

  const selectedOutputs = useMemo(
    () =>
      selectedItem
        ? outputs
            .filter((o) => o.itemId === selectedItem.id)
            .sort((a, b) => b.updatedAt - a.updatedAt)
        : [],
    [outputs, selectedItem]
  );

  const selectedCards = useMemo(
    () => (selectedItem ? flashcards.filter((c) => c.itemId === selectedItem.id) : []),
    [flashcards, selectedItem]
  );

  const selectedQAMessages = useMemo(
    () => (selectedItem ? qaMessages.filter((m) => m.itemId === selectedItem.id) : []),
    [qaMessages, selectedItem]
  );

  const handleRunTemplate = useCallback(
    async (item: StudyItem, template: AITemplate) => {
      setAiError(null);
      setOrganizingTemplateId(template.id);
      try {
        const result = await organizeWithAI(item, template, settings);
        const now = Date.now();

        const existingOutput = await db.outputs
          .where('itemId')
          .equals(item.id)
          .filter((o) => o.templateId === template.id)
          .first();

        const outputRecord: StudyOutput = {
          id: existingOutput?.id || uid('out'),
          itemId: item.id,
          templateId: template.id,
          templateName: template.name,
          format: template.format,
          markdown: result.markdown,
          checklist: result.checklist,
          terms: result.terms,
          cardCount: result.flashcards?.length,
          summary: result.summary,
          createdAt: existingOutput?.createdAt || now,
          updatedAt: now,
        };

        await db.transaction('rw', db.items, db.outputs, db.flashcards, async () => {
          await db.outputs.put(outputRecord);

          const mergedTags = Array.from(
            new Set([
              ...item.tags.filter((t) => t !== '待整理'),
              ...(settings.autoTag ? result.tags : []),
            ])
          ).slice(0, 5);

          await db.items.update(item.id, {
            status: 'organized',
            tags: mergedTags.length ? mergedTags : item.tags,
            updatedAt: now,
          });

          if (template.format === 'flashcards' && result.flashcards?.length) {
            await db.flashcards.where('itemId').equals(item.id).delete();
            const newCards: Flashcard[] = result.flashcards.map((draft, i) => ({
              id: uid('card'),
              itemId: item.id,
              itemTitle: item.title,
              front: draft.front,
              back: draft.back,
              hint: draft.hint,
              easeFactor: 2.5,
              interval: 0,
              repetitions: 0,
              nextReviewAt: now - (result.flashcards!.length - i) * 1000,
              createdAt: now,
            }));
            await db.flashcards.bulkPut(newCards);
          }
        });

        await refreshAll();
        showToast(`已通过 ${result.usedProvider} 生成「${template.shortName}」`);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'AI 整理失败，请稍后重试';
        setAiError(message);
      } finally {
        setOrganizingTemplateId(null);
      }
    },
    [refreshAll, settings, showToast]
  );

  const handleAskQuestion = async (question: string) => {
    if (!selectedItem) return;
    setQaError(null);
    setAskingQA(true);

    const userMsg: QAMessage = {
      id: uid('qa'),
      itemId: selectedItem.id,
      role: 'user',
      content: question,
      createdAt: Date.now(),
    };
    await db.qaMessages.put(userMsg);
    await refreshAll();

    try {
      const answer = await askItemQuestion(
        selectedItem,
        selectedOutputs,
        [...selectedQAMessages, userMsg],
        question,
        settings
      );
      const assistantMsg: QAMessage = {
        id: uid('qa'),
        itemId: selectedItem.id,
        role: 'assistant',
        content: answer,
        createdAt: Date.now(),
      };
      await db.qaMessages.put(assistantMsg);
      await refreshAll();
    } catch (err) {
      setQaError(err instanceof Error ? err.message : 'AI 回答失败，请稍后重试');
    } finally {
      setAskingQA(false);
    }
  };

  const handleClearQA = async () => {
    if (!selectedItem) return;
    await db.qaMessages.where('itemId').equals(selectedItem.id).delete();
    await refreshAll();
    showToast('已清空本篇问答记录');
  };

  const handleSendCoach = async (prompt: string, mode: CoachMode, scopedItemIds: string[]) => {
    setCoachError(null);
    setCoachBusy(true);

    const userMsg: CoachMessage = {
      id: uid('coach'),
      role: 'user',
      mode,
      content: prompt,
      createdAt: Date.now(),
    };
    await db.coachMessages.put(userMsg);
    await refreshAll();

    try {
      const reply = await runAICoach({
        items,
        outputs,
        flashcards,
        history: [...coachMessages, userMsg],
        userPrompt: prompt,
        mode,
        scopedItemIds,
        settings,
      });
      const assistantMsg: CoachMessage = {
        id: uid('coach'),
        role: 'assistant',
        mode,
        content: reply,
        createdAt: Date.now(),
      };
      await db.coachMessages.put(assistantMsg);
      await refreshAll();
    } catch (err) {
      setCoachError(err instanceof Error ? err.message : 'AI 家教辅导失败，请稍后重试');
    } finally {
      setCoachBusy(false);
    }
  };

  const handleClearCoach = async () => {
    await db.coachMessages.clear();
    await refreshAll();
    showToast('已清空 AI 家教对话记录');
  };

  const handleSaveFlashcardFromChat = async (
    question: string,
    answer: string,
    itemId?: string,
    itemTitle?: string
  ) => {
    const now = Date.now();
    const fallbackItem = items[0];
    const card: Flashcard = {
      id: uid('card'),
      itemId: itemId || fallbackItem?.id || 'coach-note',
      itemTitle: itemTitle || 'AI 辅导家教 · 错题与重点',
      front: question,
      back: answer,
      easeFactor: 2.5,
      interval: 0,
      repetitions: 0,
      nextReviewAt: now - 1000,
      createdAt: now,
    };
    await db.flashcards.put(card);
    await refreshAll();
    showToast('已加入每日间隔复习闪卡');
  };

  const handleSaveNewItem = async (item: StudyItem, immediateTemplateId?: string) => {
    await db.items.put(item);
    await refreshAll();
    setActiveTab('inbox');
    setSelectedItemId(item.id);
    setMobileDetailOpen(true);

    if (immediateTemplateId) {
      const tpl = templates.find((t) => t.id === immediateTemplateId) || templates[0];
      if (tpl) {
        void handleRunTemplate(item, tpl);
      }
    } else {
      showToast('已收入收集箱');
    }
  };

  const handleToggleStar = async (item: StudyItem) => {
    await db.items.update(item.id, { starred: !item.starred });
    await refreshAll();
  };

  const handleDeleteItem = async (itemId: string) => {
    await deleteItemCascade(itemId);
    setMobileDetailOpen(false);
    setQaOpen(false);
    await refreshAll();
    showToast('已删除资料');
  };

  const handleToggleChecklist = async (output: StudyOutput, entryId: string) => {
    if (!output.checklist) return;
    const nextList = output.checklist.map((entry) =>
      entry.id === entryId ? { ...entry, done: !entry.done } : entry
    );
    await db.outputs.update(output.id, { checklist: nextList, updatedAt: Date.now() });
    await refreshAll();
  };

  const handleRateCard = async (card: Flashcard, rating: ReviewRating) => {
    const next = calculateSM2(card, rating);
    await db.flashcards.update(card.id, {
      easeFactor: next.easeFactor,
      interval: next.interval,
      repetitions: next.repetitions,
      nextReviewAt: next.nextReviewAt,
      lastReviewedAt: Date.now(),
    });
    await refreshAll();
    showToast(`下次复习：${next.label}`);
  };

  const handlePracticeAll = async () => {
    const now = Date.now() - 1000;
    await db.flashcards.toCollection().modify({ nextReviewAt: now });
    await refreshAll();
    showToast('已将全部闪卡加入本轮练习');
  };

  const handleSaveSettings = (next: AISettings) => {
    setSettings(next);
    saveAISettings(next);
  };

  const handleChangeTypography = (next: TypographySettings) => {
    setTypography(next);
    saveTypographySettings(next);
    const meta = FONT_PRESETS.find((p) => p.id === next.fontPreset);
    if (meta && next.fontPreset !== typography.fontPreset) {
      showToast(`已切换字体：${meta.name}`);
    }
  };

  const handleAddTemplate = async (tpl: AITemplate) => {
    await db.templates.put(tpl);
    await refreshAll();
    showToast(`已新增自定义模板「${tpl.name}」`);
  };

  const handleDeleteTemplate = async (id: string) => {
    await db.templates.delete(id);
    await refreshAll();
    showToast('已删除自定义模板');
  };

  const providerChipText =
    settings.provider === 'demo'
      ? '演示模式'
      : settings.provider === 'gemini'
        ? 'Gemini'
        : 'OpenAI 兼容';

  if (!ready) {
    return (
      <div className="empty-state" style={{ height: '100dvh' }}>
        <BrandIcon size={42} />
        <p>正在加载本地知识库…</p>
      </div>
    );
  }

  return (
    <div className="app-shell">
      {/* Unified Minimalist Top Navigation Bar */}
      <header className="top-bar" aria-label="顶部主导航">
        <div className="top-bar-row">
          <div className="top-bar-left">
            <BrandIcon size={28} />
            <span className="brand-wordmark">Folio</span>
            <span className="brand-sub-tag">折页</span>
          </div>

          <nav className="top-nav-pills" role="tablist" aria-label="视图切换">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'inbox'}
              className={`top-nav-btn ${activeTab === 'inbox' ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('inbox');
                setMobileDetailOpen(false);
              }}
            >
              <Inbox size={14} />
              <span>收集箱</span>
              <span className="nav-muted-count">{items.length}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'review'}
              className={`top-nav-btn ${activeTab === 'review' ? 'active' : ''}`}
              onClick={() => setActiveTab('review')}
            >
              <Layers size={14} />
              <span>复习</span>
              {dueCount > 0 && <span className="nav-due-badge">{dueCount}</span>}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'coach'}
              className={`top-nav-btn ${activeTab === 'coach' ? 'active' : ''}`}
              onClick={() => setActiveTab('coach')}
            >
              <GraduationCap size={14} />
              <span>AI 家教</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'settings'}
              className={`top-nav-btn ${activeTab === 'settings' ? 'active' : ''}`}
              onClick={() => setActiveTab('settings')}
            >
              <Settings size={14} />
              <span>设置</span>
            </button>
          </nav>

          <div className="top-bar-right">
            <div className="font-menu-anchor">
              <button
                type="button"
                className={`aa-btn ${fontMenuOpen ? 'active' : ''}`}
                onClick={() => setFontMenuOpen((v) => !v)}
                aria-label="选择阅读字体与字号"
                title="切换标题与正文字体"
              >
                Aa
              </button>
              {fontMenuOpen && (
                <FontPopover
                  typography={typography}
                  onChange={handleChangeTypography}
                  onClose={() => setFontMenuOpen(false)}
                />
              )}
            </div>

            <button
              type="button"
              className={`mode-chip desktop-only-chip ${settings.provider !== 'demo' ? 'is-live' : ''}`}
              onClick={() => setActiveTab('settings')}
              title="点击切换 AI 接口或配置 API Key"
            >
              {providerChipText}
            </button>

            <button
              type="button"
              className="top-capture-btn"
              onClick={() => setCaptureOpen(true)}
              aria-label="快速收集资料"
            >
              <Plus size={16} strokeWidth={2.2} />
              <span>收集</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="main-area">
        {activeTab === 'inbox' && (
          <div className={`inbox-layout ${mobileDetailOpen ? 'has-mobile-detail' : ''}`}>
            {/* Inbox List Pane */}
            <section className="inbox-list-pane" aria-label="学习收集箱列表">
              <div className="search-row">
                <div className="search-box">
                  <Search size={15} color="var(--ink-muted)" />
                  <input
                    type="search"
                    placeholder="搜索标题、正文或标签…"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    aria-label="搜索学习资料"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="清空搜索"
                      style={{ color: 'var(--ink-muted)', display: 'flex' }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>

              <div className="filter-strip" role="tablist" aria-label="按状态筛选">
                {(
                  [
                    ['all', '全部', counts.all],
                    ['inbox', '待整理', counts.inbox],
                    ['organized', '已整理', counts.organized],
                    ['starred', '星标', counts.starred],
                  ] as const
                ).map(([key, label, count]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={filter === key}
                    className={`filter-pill ${filter === key ? 'active' : ''}`}
                    onClick={() => setFilter(key)}
                  >
                    <span>{label}</span>
                    <span className="filter-count">{count}</span>
                  </button>
                ))}
              </div>

              <div className="item-scroll">
                {filteredItems.length === 0 ? (
                  <div className="empty-state">
                    <Sparkles size={26} strokeWidth={1.5} />
                    <h3>还没有匹配的资料</h3>
                    <p>点击右上角「+ 收集」，随手放入文章链接、课堂笔记、书页照片或 PDF。</p>
                  </div>
                ) : (
                  filteredItems.map((item) => {
                    const meta = SOURCE_META[item.sourceType];
                    const SourceIcon = meta.Icon;
                    const itemOutputs = outputs.filter((o) => o.itemId === item.id);
                    const itemCards = flashcards.filter((c) => c.itemId === item.id);
                    const isSelected = selectedItemId === item.id;

                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`item-card ${isSelected ? 'selected' : ''}`}
                        onClick={() => {
                          setSelectedItemId(item.id);
                          setMobileDetailOpen(true);
                          setAiError(null);
                          setQaError(null);
                        }}
                      >
                        <div className="item-card-top">
                          <div className="item-title">{item.title}</div>
                          {item.starred && (
                            <Star
                              size={13}
                              fill="#18181B"
                              color="#18181B"
                              style={{ flexShrink: 0, marginTop: 4 }}
                            />
                          )}
                        </div>

                        {item.rawContent && (
                          <div className="item-preview">
                            {item.rawContent.replace(/\$\$[\s\S]*?\$\$/g, '[公式]').replace(/\$/g, '')}
                          </div>
                        )}

                        <div className="item-meta-row">
                          <span className="source-badge">
                            <SourceIcon size={11} />
                            {meta.label}
                          </span>
                          <span className={`status-dot-tag ${item.status}`}>
                            {item.status === 'organized'
                              ? `已整理 · ${itemOutputs.length}`
                              : '待整理'}
                          </span>
                          {itemCards.length > 0 && (
                            <span className="source-badge">{itemCards.length} 卡</span>
                          )}
                          {item.tags.slice(0, 2).map((tag) => (
                            <span key={tag} className="tag-chip">
                              #{tag}
                            </span>
                          ))}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </section>

            {/* Detail & LaTeX Reading Workspace */}
            <section className="inbox-detail-pane" aria-label="资料详情与 AI 整理">
              {selectedItem ? (
                <ItemDetail
                  item={selectedItem}
                  outputs={selectedOutputs}
                  cards={selectedCards}
                  templates={templates}
                  qaCount={selectedQAMessages.filter((m) => m.role === 'user').length}
                  organizingTemplateId={organizingTemplateId}
                  aiError={aiError}
                  onBack={() => setMobileDetailOpen(false)}
                  onToggleStar={handleToggleStar}
                  onDelete={handleDeleteItem}
                  onRunTemplate={handleRunTemplate}
                  onToggleChecklist={handleToggleChecklist}
                  onJumpToReview={() => setActiveTab('review')}
                  onOpenQA={() => {
                    setQaError(null);
                    setQaOpen(true);
                  }}
                />
              ) : (
                <div className="empty-state">
                  <BrandIcon size={44} />
                  <h3>选择一份学习资料开始阅读与整理</h3>
                  <p>左侧选取资料，或点击右上角「+ 收集」，以 LaTeX 书刊排版呈现精华笔记与复习闪卡。</p>
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === 'review' && (
          <ReviewView
            allCards={flashcards}
            nowMs={nowMs}
            onRateCard={handleRateCard}
            onOpenItem={(itemId) => {
              setSelectedItemId(itemId);
              setActiveTab('inbox');
              setMobileDetailOpen(true);
            }}
            onPracticeAll={handlePracticeAll}
          />
        )}

        {activeTab === 'coach' && (
          <CoachView
            items={items}
            flashcards={flashcards}
            dueCount={dueCount}
            messages={coachMessages}
            busy={coachBusy}
            error={coachError}
            providerLabel={providerChipText}
            onSend={handleSendCoach}
            onClearHistory={handleClearCoach}
            onSaveAsFlashcard={(q, a) => handleSaveFlashcardFromChat(q, a)}
            onJumpToReview={() => setActiveTab('review')}
            onOpenItem={(itemId) => {
              setSelectedItemId(itemId);
              setActiveTab('inbox');
              setMobileDetailOpen(true);
            }}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            typography={typography}
            templates={templates}
            onSaveSettings={handleSaveSettings}
            onChangeTypography={handleChangeTypography}
            onAddTemplate={handleAddTemplate}
            onDeleteTemplate={handleDeleteTemplate}
            onDataChanged={async (msg) => {
              await refreshAll();
              showToast(msg);
            }}
          />
        )}
      </main>

      {/* Quick Capture Modal */}
      {captureOpen && (
        <CaptureModal
          templates={templates}
          onClose={() => setCaptureOpen(false)}
          onSave={handleSaveNewItem}
        />
      )}

      {/* Contextual AI Tutor Q&A Drawer */}
      {qaOpen && selectedItem && (
        <AskAIDrawer
          item={selectedItem}
          messages={selectedQAMessages}
          asking={askingQA}
          error={qaError}
          providerLabel={providerChipText}
          onAsk={handleAskQuestion}
          onClearHistory={handleClearQA}
          onSaveAsFlashcard={(q, a) =>
            handleSaveFlashcardFromChat(q, a, selectedItem.id, selectedItem.title)
          }
          onClose={() => setQaOpen(false)}
        />
      )}

      {/* Subtle Toast */}
      {toast && (
        <div className="toast-float" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
