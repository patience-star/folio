import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Camera,
  FileText,
  Globe,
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
  Flashcard,
  MainTab,
  ReviewRating,
  SourceType,
  StudyItem,
  StudyOutput,
} from './types';
import {
  db,
  deleteItemCascade,
  initializeDatabase,
  loadAISettings,
  saveAISettings,
  uid,
} from './lib/db';
import { organizeWithAI } from './lib/ai';
import { calculateSM2 } from './lib/sm2';
import { BrandIcon } from './components/BrandIcon';
import { CaptureModal } from './components/CaptureModal';
import { ItemDetail } from './components/ItemDetail';
import { ReviewView } from './components/ReviewView';
import { SettingsView } from './components/SettingsView';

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
  const [settings, setSettings] = useState<AISettings>(() => loadAISettings());

  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);

  const [filter, setFilter] = useState<InboxFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [organizingTemplateId, setOrganizingTemplateId] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 2600);
  }, []);

  const refreshAll = useCallback(async () => {
    const [allItems, allOutputs, allCards, allTemplates] = await Promise.all([
      db.items.orderBy('updatedAt').reverse().toArray(),
      db.outputs.toArray(),
      db.flashcards.toArray(),
      db.templates.orderBy('createdAt').toArray(),
    ]);
    setItems(allItems);
    setOutputs(allOutputs);
    setFlashcards(allCards);
    setTemplates(allTemplates);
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
      ? '免 Key 演示模式'
      : settings.provider === 'gemini'
        ? `Gemini · ${settings.geminiModel}`
        : `OpenAI 兼容`;

  if (!ready) {
    return (
      <div className="empty-state" style={{ height: '100dvh' }}>
        <BrandIcon size={44} />
        <p>正在加载本地知识库...</p>
      </div>
    );
  }

  return (
    <div className="app-shell">
      {/* Tablet & Desktop Left Rail */}
      <aside className="desktop-rail" aria-label="主导航">
        <div className="rail-top">
          <div className="rail-brand">
            <BrandIcon size={30} />
            <div>
              <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.2 }}>
                Folio
              </div>
              <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>AI 反吃灰学习箱</div>
            </div>
          </div>

          <button
            type="button"
            className="primary-btn"
            style={{ width: '100%' }}
            onClick={() => setCaptureOpen(true)}
          >
            <Plus size={16} />
            <span>收集新资料</span>
          </button>

          <nav className="rail-nav">
            <button
              type="button"
              className={`rail-btn ${activeTab === 'inbox' ? 'active' : ''}`}
              onClick={() => setActiveTab('inbox')}
            >
              <span className="rail-btn-left">
                <Inbox size={17} />
                <span>收集箱</span>
              </span>
              <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{items.length}</span>
            </button>

            <button
              type="button"
              className={`rail-btn ${activeTab === 'review' ? 'active' : ''}`}
              onClick={() => setActiveTab('review')}
            >
              <span className="rail-btn-left">
                <Layers size={17} />
                <span>每日复习</span>
              </span>
              {dueCount > 0 && <span className="rail-badge">{dueCount}</span>}
            </button>

            <button
              type="button"
              className={`rail-btn ${activeTab === 'settings' ? 'active' : ''}`}
              onClick={() => setActiveTab('settings')}
            >
              <span className="rail-btn-left">
                <Settings size={17} />
                <span>设置与模板</span>
              </span>
            </button>
          </nav>
        </div>

        <div style={{ padding: '8px 8px 0', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <button
            type="button"
            className={`mode-chip ${settings.provider !== 'demo' ? 'is-live' : ''}`}
            style={{ textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis' }}
            onClick={() => setActiveTab('settings')}
            title="点击切换 AI 接口或配置 API Key"
          >
            {providerChipText}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="main-area">
        {activeTab === 'inbox' && (
          <div className={`inbox-layout ${mobileDetailOpen ? 'has-mobile-detail' : ''}`}>
            {/* Inbox List Pane */}
            <section className="inbox-list-pane" aria-label="学习收集箱列表">
              <header className="pane-header">
                <div className="brand-lockup">
                  <BrandIcon size={28} />
                  <h1 className="brand-title">Folio</h1>
                </div>
                <button
                  type="button"
                  className={`mode-chip ${settings.provider !== 'demo' ? 'is-live' : ''}`}
                  onClick={() => setActiveTab('settings')}
                >
                  {settings.provider === 'demo' ? '演示模式' : 'AI 已就绪'}
                </button>
              </header>

              <div className="search-row">
                <div className="search-box">
                  <Search size={16} color="var(--ink-muted)" />
                  <input
                    type="search"
                    placeholder="搜索标题、正文或标签..."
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
                      <X size={15} />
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
                    <Sparkles size={28} strokeWidth={1.5} />
                    <h3>还没有匹配的资料</h3>
                    <p>点击右下角「+」随手丢进文章链接、课堂笔记、书页照片或 PDF。</p>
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
                        }}
                      >
                        <div className="item-card-top">
                          <div className="item-title">{item.title}</div>
                          {item.starred && <Star size={14} fill="#18181B" color="#18181B" style={{ flexShrink: 0, marginTop: 3 }} />}
                        </div>

                        {item.rawContent && (
                          <div className="item-preview">{item.rawContent}</div>
                        )}

                        <div className="item-meta-row">
                          <span className="source-badge">
                            <SourceIcon size={11} />
                            {meta.label}
                          </span>
                          <span className={`status-dot-tag ${item.status}`}>
                            {item.status === 'organized'
                              ? `已整理 · ${itemOutputs.length} 份`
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

            {/* Detail & AI Organization Pane */}
            <section className="inbox-detail-pane" aria-label="资料详情与 AI 整理">
              {selectedItem ? (
                <ItemDetail
                  item={selectedItem}
                  outputs={selectedOutputs}
                  cards={selectedCards}
                  templates={templates}
                  organizingTemplateId={organizingTemplateId}
                  aiError={aiError}
                  onBack={() => setMobileDetailOpen(false)}
                  onToggleStar={handleToggleStar}
                  onDelete={handleDeleteItem}
                  onRunTemplate={handleRunTemplate}
                  onToggleChecklist={handleToggleChecklist}
                  onJumpToReview={() => setActiveTab('review')}
                />
              ) : (
                <div className="empty-state">
                  <BrandIcon size={44} />
                  <h3>选择一份学习资料开始整理</h3>
                  <p>在左侧点击任意资料，或新建收集，使用 AI 一键转换为精华笔记、闪卡、费曼白话或实操清单。</p>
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

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            templates={templates}
            onSaveSettings={handleSaveSettings}
            onAddTemplate={handleAddTemplate}
            onDeleteTemplate={handleDeleteTemplate}
            onDataChanged={async (msg) => {
              await refreshAll();
              showToast(msg);
            }}
          />
        )}
      </main>

      {/* Mobile Floating Action Button */}
      {activeTab === 'inbox' && !mobileDetailOpen && (
        <button
          type="button"
          className="fab-capture"
          onClick={() => setCaptureOpen(true)}
          aria-label="快速收集资料"
          title="快速收集资料"
        >
          <Plus size={24} strokeWidth={2.2} />
        </button>
      )}

      {/* Mobile Bottom Tab Bar */}
      <nav className="mobile-tabbar" aria-label="底部导航">
        <button
          type="button"
          className={`tab-btn ${activeTab === 'inbox' ? 'active' : ''}`}
          onClick={() => {
            setActiveTab('inbox');
            setMobileDetailOpen(false);
          }}
        >
          <Inbox size={20} strokeWidth={activeTab === 'inbox' ? 2.2 : 1.8} />
          <span>收集箱</span>
        </button>

        <button
          type="button"
          className={`tab-btn ${activeTab === 'review' ? 'active' : ''}`}
          onClick={() => setActiveTab('review')}
        >
          <Layers size={20} strokeWidth={activeTab === 'review' ? 2.2 : 1.8} />
          <span>复习</span>
          {dueCount > 0 && <span className="badge-count">{dueCount}</span>}
        </button>

        <button
          type="button"
          className={`tab-btn ${activeTab === 'settings' ? 'active' : ''}`}
          onClick={() => setActiveTab('settings')}
        >
          <Settings size={20} strokeWidth={activeTab === 'settings' ? 2.2 : 1.8} />
          <span>设置</span>
        </button>
      </nav>

      {/* Quick Capture Modal */}
      {captureOpen && (
        <CaptureModal
          templates={templates}
          onClose={() => setCaptureOpen(false)}
          onSave={handleSaveNewItem}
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
