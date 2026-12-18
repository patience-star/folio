import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Cloud,
  FileText,
  Globe,
  Inbox,
  Layers,
  Loader2,
  Mic,
  Plus,
  Search,
  Settings,
  Sparkles,
  SquarePen,
  Star,
  Type,
  X,
} from 'lucide-react';
import type {
  AISettings,
  AITemplate,
  Flashcard,
  IncomingSharePayload,
  MainTab,
  MediaBlobRecord,
  QAMessage,
  ReviewRating,
  SourceType,
  StudyItem,
  StudyOutput,
  SyncSettings,
  TypographySettings,
} from './types';
import {
  clearQATracked,
  db,
  deleteItemCascade,
  deleteTemplateTracked,
  initializeDatabase,
  loadAISettings,
  loadSyncSettings,
  saveAISettings,
  saveMediaBlobs,
  saveSyncSettings,
  uid,
} from './lib/db';
import {
  askItemQuestion,
  organizeWithAI,
  type AIOrganizeResult,
} from './lib/ai';
import { calculateSM2 } from './lib/sm2';
import { runCloudSync } from './lib/sync';
import { prewarmPdfEngine } from './lib/pdfLoader';
import {
  ensureInitialSampleIfEmpty,
  importCuratedSampleHandout,
} from './data/sampleDeck';
import {
  applyTypography,
  FONT_PRESETS,
  loadTypographySettings,
  saveTypographySettings,
} from './lib/typography';
import { BrandIcon } from './components/BrandIcon';
import { BridgeModal } from './components/BridgeModal';
import { CaptureModal } from './components/CaptureModal';
import { ItemDetail } from './components/ItemDetail';
import { ReviewView } from './components/ReviewView';
import { SettingsView } from './components/SettingsView';
import { FontPopover } from './components/FontPopover';
import { AskAIDrawer } from './components/AskAIDrawer';

type InboxFilter = 'all' | 'inbox' | 'organized' | 'starred';

const SOURCE_META: Record<SourceType, { label: string; Icon: typeof Type }> = {
  text: { label: '笔记', Icon: Type },
  url: { label: '链接', Icon: Globe },
  image: { label: '图片', Icon: Camera },
  pdf: { label: 'PDF', Icon: FileText },
  document: { label: '文档', Icon: FileText },
  audio: { label: '音频', Icon: Mic },
};

export function App() {
  const [ready, setReady] = useState(false);
  const [activeTab, setActiveTab] = useState<MainTab>('inbox');
  const [items, setItems] = useState<StudyItem[]>([]);
  const [outputs, setOutputs] = useState<StudyOutput[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [templates, setTemplates] = useState<AITemplate[]>([]);
  const [qaMessages, setQaMessages] = useState<QAMessage[]>([]);
  const [settings, setSettings] = useState<AISettings>(() => loadAISettings());
  const [syncSettings, setSyncSettings] = useState<SyncSettings>(() => loadSyncSettings());
  const [typography, setTypography] = useState<TypographySettings>(() => loadTypographySettings());

  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [focusMode, setFocusMode] = useState(false);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [incomingShare, setIncomingShare] = useState<IncomingSharePayload | null>(null);
  const [bridgeTarget, setBridgeTarget] = useState<{
    item: StudyItem;
    template: AITemplate;
  } | null>(null);
  const [fontMenuOpen, setFontMenuOpen] = useState(false);
  const [qaOpen, setQaOpen] = useState(false);

  const [filter, setFilter] = useState<InboxFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [organizingTemplateId, setOrganizingTemplateId] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [askingQA, setAskingQA] = useState(false);
  const [qaError, setQaError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const autoSyncTimerRef = useRef<number | null>(null);
  const syncInFlightRef = useRef(false);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 2600);
  }, []);

  // Apply typography + Dark/Light/System theme and react to OS theme changes live
  useEffect(() => {
    applyTypography(typography);
    if (typography.themeMode !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => applyTypography(typography);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [typography]);

  const refreshAll = useCallback(async () => {
    const [allItems, allOutputs, allCards, allTemplates, allQA] = await Promise.all([
      db.items.orderBy('updatedAt').reverse().toArray(),
      db.outputs.toArray(),
      db.flashcards.toArray(),
      db.templates.orderBy('createdAt').toArray(),
      db.qaMessages.orderBy('createdAt').toArray(),
    ]);
    setItems(allItems);
    setOutputs(allOutputs);
    setFlashcards(allCards);
    setTemplates(allTemplates);
    setQaMessages(allQA);
    setNowMs(Date.now());
    setSelectedItemId((prev) => {
      if (prev && allItems.some((i) => i.id === prev)) return prev;
      return allItems[0]?.id ?? null;
    });
  }, []);

  const handleRunSync = useCallback(
    async (overrideSettings?: SyncSettings, silent = false) => {
      const activeSync = overrideSettings || syncSettings;
      if (activeSync.provider === 'none') {
        if (!silent) showToast('请先在「设置」中开启 GitHub Gist 或 WebDAV 云同步');
        return;
      }
      if (syncInFlightRef.current) return;
      syncInFlightRef.current = true;
      setSyncing(true);
      try {
        const result = await runCloudSync(activeSync);
        const updatedSync: SyncSettings = {
          ...activeSync,
          githubGistId: result.discoveredGistId || activeSync.githubGistId,
          lastSyncedAt: result.syncedAt,
        };
        setSyncSettings(updatedSync);
        saveSyncSettings(updatedSync);
        await refreshAll();
        if (!silent) {
          showToast(`云同步完成 · ${result.itemCount} 份资料 · ${result.flashcardCount} 张闪卡`);
        }
      } catch (err) {
        if (!silent) {
          showToast(err instanceof Error ? err.message : '云同步失败');
          throw err;
        }
      } finally {
        syncInFlightRef.current = false;
        setSyncing(false);
      }
    },
    [refreshAll, showToast, syncSettings]
  );

  const scheduleAutoSync = useCallback(() => {
    if (!syncSettings.autoSync || syncSettings.provider === 'none') return;
    if (autoSyncTimerRef.current) window.clearTimeout(autoSyncTimerRef.current);
    autoSyncTimerRef.current = window.setTimeout(() => {
      void handleRunSync(undefined, true);
    }, 2200);
  }, [handleRunSync, syncSettings.autoSync, syncSettings.provider]);

  useEffect(() => {
    let active = true;
    initializeDatabase()
      .then(() => ensureInitialSampleIfEmpty().catch(() => false))
      .then(() => refreshAll())
      .catch(() => {
        // Never leave the app permanently stuck on the splash screen
      })
      .finally(() => {
        if (!active) return;
        setReady(true);
        prewarmPdfEngine();
        const initialSync = loadSyncSettings();
        if (initialSync.autoSync && initialSync.provider !== 'none') {
          void handleRunSync(initialSync, true);
        }
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Receive forwarded content from Android Web Share Target (Cache Storage) or iOS Shortcuts / deep link
  useEffect(() => {
    if (!ready) return;
    const params = new URLSearchParams(window.location.search);
    const hasSharedInbox = params.get('shared_inbox') === '1';
    const hasCaptureLink =
      params.get('capture') === '1' ||
      params.has('url') ||
      params.has('text') ||
      params.has('title');

    if (!hasSharedInbox && !hasCaptureLink) return;

    let cancelled = false;

    const cleanUrl = () => {
      window.history.replaceState({}, '', window.location.pathname + window.location.hash);
    };

    if (hasSharedInbox && 'caches' in window) {
      (async () => {
        try {
          const cache = await caches.open('folio-share-inbox');
          const metaResp = await cache.match('./__shared_meta.json');
          if (!metaResp) {
            cleanUrl();
            return;
          }
          const meta = (await metaResp.json()) as {
            title?: string;
            text?: string;
            url?: string;
            fileCount?: number;
            files?: Array<{ key?: string; name?: string; type?: string }>;
          };
          const sharedFiles: File[] = [];
          const count = meta.fileCount ?? meta.files?.length ?? 0;
          for (let i = 0; i < count; i++) {
            const key = `./__shared_file_${i}`;
            const fResp = await cache.match(key);
            if (fResp) {
              const blob = await fResp.blob();
              const rawName = fResp.headers.get('X-File-Name');
              const decodedName = rawName ? decodeURIComponent(rawName) : `转发文件-${i + 1}`;
              sharedFiles.push(
                new File([blob], decodedName, {
                  type: blob.type || 'application/octet-stream',
                })
              );
              await cache.delete(key);
            }
          }
          await cache.delete('./__shared_meta.json');
          cleanUrl();

          if (!cancelled) {
            setIncomingShare({
              title: meta.title || undefined,
              text: meta.text || undefined,
              url: meta.url || undefined,
              files: sharedFiles.length ? sharedFiles : undefined,
            });
            setCaptureOpen(true);
          }
        } catch {
          cleanUrl();
        }
      })();
    } else if (hasCaptureLink) {
      const titleParam = params.get('title')?.trim() || undefined;
      const textParam = params.get('text')?.trim() || undefined;
      const urlParam = params.get('url')?.trim() || undefined;
      cleanUrl();
      if (titleParam || textParam || urlParam) {
        Promise.resolve().then(() => {
          if (cancelled) return;
          setIncomingShare({
            title: titleParam,
            text: textParam,
            url: urlParam,
          });
          setCaptureOpen(true);
        });
      }
    }

    return () => {
      cancelled = true;
    };
  }, [ready]);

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

  const persistOrganizeResult = useCallback(
    async (item: StudyItem, template: AITemplate, result: AIOrganizeResult) => {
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
      scheduleAutoSync();
      showToast(`已通过 ${result.usedProvider} 生成「${template.shortName}」`);
    },
    [refreshAll, scheduleAutoSync, settings.autoTag, showToast]
  );

  const handleRunTemplate = useCallback(
    async (item: StudyItem, template: AITemplate) => {
      setAiError(null);
      if (settings.provider === 'bridge') {
        setBridgeTarget({ item, template });
        return;
      }
      setOrganizingTemplateId(template.id);
      try {
        const result = await organizeWithAI(item, template, settings);
        await persistOrganizeResult(item, template, result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'AI 整理失败，请稍后重试';
        setAiError(message);
      } finally {
        setOrganizingTemplateId(null);
      }
    },
    [persistOrganizeResult, settings]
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
      scheduleAutoSync();
    } catch (err) {
      setQaError(err instanceof Error ? err.message : 'AI 回答失败，请稍后重试');
    } finally {
      setAskingQA(false);
    }
  };

  const handleClearQA = async () => {
    if (!selectedItem) return;
    await clearQATracked(selectedItem.id);
    await refreshAll();
    scheduleAutoSync();
    showToast('已清空本篇问答记录');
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
      itemId: itemId || fallbackItem?.id || 'note-card',
      itemTitle: itemTitle || '随手问 · 重点闪卡',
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
    scheduleAutoSync();
    showToast('已加入每日间隔复习闪卡');
  };

  const handleCreateBlankNote = async () => {
    const now = Date.now();
    const dateStamp = new Date(now).toLocaleDateString('zh-CN', {
      month: 'numeric',
      day: 'numeric',
    });
    const blankItem: StudyItem = {
      id: uid('item'),
      title: `手写笔记 · ${dateStamp}`,
      sourceType: 'text',
      rawContent: '',
      insertedPages: [
        {
          id: uid('pg'),
          afterPdfPage: 0,
          template: 'lined',
          createdAt: now,
        },
      ],
      tags: ['手写本'],
      status: 'inbox',
      starred: false,
      createdAt: now,
      updatedAt: now,
    };
    await db.items.put(blankItem);
    await refreshAll();
    setActiveTab('inbox');
    setSelectedItemId(blankItem.id);
    setMobileDetailOpen(true);
    scheduleAutoSync();
  };

  const handleUpdateItem = async (
    itemId: string,
    patch: Partial<Pick<StudyItem, 'title' | 'tags' | 'insertedPages'>>
  ) => {
    await db.items.update(itemId, { ...patch, updatedAt: Date.now() });
    await refreshAll();
    scheduleAutoSync();
  };

  const handleImportSample = async () => {
    const sample = await importCuratedSampleHandout();
    await refreshAll();
    setActiveTab('inbox');
    setSelectedItemId(sample.id);
    setMobileDetailOpen(true);
    scheduleAutoSync();
    showToast('已导入 2 页中文数学示例 PDF 讲义与 3 张复习闪卡');
  };

  const handleSaveNewItem = async (
    item: StudyItem,
    mediaBlobs: MediaBlobRecord[],
    immediateTemplateId?: string
  ) => {
    await db.items.put(item);
    if (mediaBlobs.length > 0) {
      await saveMediaBlobs(mediaBlobs);
    }
    await refreshAll();
    setActiveTab('inbox');
    setSelectedItemId(item.id);
    setMobileDetailOpen(true);
    scheduleAutoSync();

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
    await db.items.update(item.id, { starred: !item.starred, updatedAt: Date.now() });
    await refreshAll();
    scheduleAutoSync();
  };

  const handleDeleteItem = async (itemId: string) => {
    await deleteItemCascade(itemId);
    setMobileDetailOpen(false);
    setQaOpen(false);
    await refreshAll();
    scheduleAutoSync();
    showToast('已删除资料');
  };

  const handleToggleChecklist = async (output: StudyOutput, entryId: string) => {
    if (!output.checklist) return;
    const nextList = output.checklist.map((entry) =>
      entry.id === entryId ? { ...entry, done: !entry.done } : entry
    );
    await db.outputs.update(output.id, { checklist: nextList, updatedAt: Date.now() });
    await refreshAll();
    scheduleAutoSync();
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
    scheduleAutoSync();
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

  const handleSaveSyncSettings = (next: SyncSettings) => {
    setSyncSettings(next);
    saveSyncSettings(next);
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
    scheduleAutoSync();
    showToast(`已新增自定义模板「${tpl.name}」`);
  };

  const handleDeleteTemplate = async (id: string) => {
    await deleteTemplateTracked(id);
    await refreshAll();
    scheduleAutoSync();
    showToast('已删除自定义模板');
  };

  const providerChipText =
    settings.provider === 'bridge'
      ? '免费桥接'
      : settings.provider === 'demo'
        ? '纯离线'
        : '直连 API';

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
      {/* Unified Minimalist 3-Tab Top Navigation Bar */}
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
              aria-selected={activeTab === 'settings'}
              className={`top-nav-btn ${activeTab === 'settings' ? 'active' : ''}`}
              onClick={() => setActiveTab('settings')}
            >
              <Settings size={14} />
              <span>设置</span>
            </button>
          </nav>

          <div className="top-bar-right">
            {syncSettings.provider !== 'none' && (
              <button
                type="button"
                className="aa-btn"
                onClick={() => void handleRunSync().catch(() => {})}
                disabled={syncing}
                aria-label="立即云同步"
                title="立即双向同步手机与平板数据"
              >
                {syncing ? <Loader2 size={14} className="spin" /> : <Cloud size={15} />}
              </button>
            )}

            <div className="font-menu-anchor">
              <button
                type="button"
                className={`aa-btn ${fontMenuOpen ? 'active' : ''}`}
                onClick={() => setFontMenuOpen((v) => !v)}
                aria-label="外观主题与字体设置"
                title="切换深色模式、字体与字号"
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
              title="点击切换 AI 整理方式"
            >
              {providerChipText}
            </button>

            <button
              type="button"
              className="top-capture-btn"
              onClick={() => setCaptureOpen(true)}
              aria-label="导入 PDF、图片、文档或链接"
            >
              <Plus size={16} strokeWidth={2.2} />
              <span>导入</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="main-area">
        {activeTab === 'inbox' && (
          <div
            className={`inbox-layout ${mobileDetailOpen ? 'has-mobile-detail' : ''} ${
              focusMode ? 'is-focus-mode' : ''
            }`}
          >
            {/* Inbox List Pane */}
            <section className="inbox-list-pane" aria-label="学习收集箱列表">
              <div className="search-row">
                <div className="search-box" style={{ flex: 1 }}>
                  <Search size={15} color="var(--ink-muted)" />
                  <input
                    type="search"
                    placeholder="搜索标题、笔记或标签…"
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
                <button
                  type="button"
                  className="new-note-icon-btn"
                  onClick={() => void handleCreateBlankNote()}
                  aria-label="新建手写笔记本"
                  title="新建横线手写笔记本"
                >
                  <SquarePen size={16} />
                </button>
              </div>

              <div className="filter-strip" role="tablist" aria-label="按状态筛选">
                {(
                  [
                    ['all', '全部', counts.all],
                    ['inbox', '资料/手写', counts.inbox],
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
                    <h3>{items.length === 0 ? '欢迎来到 Folio 折页' : '没有匹配的资料'}</h3>
                    <p>
                      {items.length === 0
                        ? '导入 PDF 课件、讲义或图片，像「笔记+」一样直接用平板笔顺滑批注、插页推导与荧光标重点。'
                        : '换个关键词或筛选条件试试。'}
                    </p>
                    {items.length === 0 && (
                      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                        <button
                          type="button"
                          className="primary-btn"
                          onClick={() => setCaptureOpen(true)}
                        >
                          <Plus size={16} />
                          <span>导入 PDF / 图片 / 资料</span>
                        </button>
                        <button
                          type="button"
                          className="secondary-btn"
                          onClick={() => void handleCreateBlankNote()}
                        >
                          <SquarePen size={15} />
                          <span>新建手写本</span>
                        </button>
                      </div>
                    )}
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
                              fill="var(--ink-primary)"
                              color="var(--ink-primary)"
                              style={{ flexShrink: 0, marginTop: 4 }}
                            />
                          )}
                        </div>

                        {item.rawContent && (
                          <div className="item-preview">
                            {item.rawContent
                              .replace(/\$\$[\s\S]*?\$\$/g, '[公式]')
                              .replace(/==/g, '')
                              .replace(/\$/g, '')}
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
                              : '资料'}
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

            {/* Detail, Notes+-Style PDF/Image Stylus Annotation Workspace */}
            <section className="inbox-detail-pane" aria-label="资料预览与手写批注">
              {selectedItem ? (
                <ItemDetail
                  item={selectedItem}
                  outputs={selectedOutputs}
                  cards={selectedCards}
                  templates={templates}
                  qaCount={selectedQAMessages.filter((m) => m.role === 'user').length}
                  organizingTemplateId={organizingTemplateId}
                  aiError={aiError}
                  isBridgeMode={settings.provider === 'bridge'}
                  focusMode={focusMode}
                  onToggleFocus={() => setFocusMode((v) => !v)}
                  onBack={() => {
                    setFocusMode(false);
                    setMobileDetailOpen(false);
                  }}
                  onToggleStar={handleToggleStar}
                  onDelete={handleDeleteItem}
                  onUpdateItem={handleUpdateItem}
                  onAnnotationSaved={scheduleAutoSync}
                  onRunTemplate={handleRunTemplate}
                  onOpenBridge={(it, tpl) => setBridgeTarget({ item: it, template: tpl })}
                  onToggleChecklist={handleToggleChecklist}
                  onJumpToReview={() => setActiveTab('review')}
                  onOpenQA={() => {
                    setQaError(null);
                    setQaOpen(true);
                  }}
                />
              ) : (
                <div className="empty-state">
                  <BrandIcon size={48} />
                  <h3>开始你的第一页折页笔记</h3>
                  <p>
                    导入 PDF、讲义或图片即可直接在线连续预览，用平板手写笔顺滑书写、荧光标重点、插入空白演算纸或放文字批注框。
                  </p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center', marginTop: 8 }}>
                    <button
                      type="button"
                      className="primary-btn"
                      onClick={() => setCaptureOpen(true)}
                    >
                      <Plus size={16} />
                      <span>导入 PDF / 图片 / 资料</span>
                    </button>
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => void handleCreateBlankNote()}
                    >
                      <SquarePen size={15} />
                      <span>新建手写本</span>
                    </button>
                  </div>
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
            typography={typography}
            syncSettings={syncSettings}
            syncing={syncing}
            templates={templates}
            onSaveSettings={handleSaveSettings}
            onChangeTypography={handleChangeTypography}
            onSaveSyncSettings={handleSaveSyncSettings}
            onTriggerSync={(override) => handleRunSync(override, false)}
            onAddTemplate={handleAddTemplate}
            onDeleteTemplate={handleDeleteTemplate}
            onImportSample={handleImportSample}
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
          initialShare={incomingShare}
          onClose={() => {
            setCaptureOpen(false);
            setIncomingShare(null);
          }}
          onSave={handleSaveNewItem}
        />
      )}

      {/* Zero-Cost Web AI Account Bridge Modal */}
      {bridgeTarget && (
        <BridgeModal
          item={bridgeTarget.item}
          template={bridgeTarget.template}
          onImportResult={(result) =>
            persistOrganizeResult(bridgeTarget.item, bridgeTarget.template, result)
          }
          onClose={() => setBridgeTarget(null)}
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
