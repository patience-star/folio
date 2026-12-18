import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FilePlus2,
  FileText,
  ImageDown,
  Layers,
  Loader2,
  MessageCircleQuestion,
  Mic,
  Paperclip,
  PenTool,
  Plus,
  RotateCcw,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AITemplate,
  AnnotationLayer,
  Flashcard,
  InkStroke,
  InkTool,
  InsertedPage,
  PaperTemplate,
  StudyItem,
  StudyOutput,
  TextNoteBox,
} from '../types';
import {
  exportAnnotatedPageToPng,
  loadInkToolbarState,
  saveInkToolbarState,
  type InkToolbarState,
} from '../lib/ink';
import { InlineRichText, MarkdownView } from './MarkdownView';
import { NotesPlusToolbar } from './NotesPlusToolbar';
import { InkPageOverlay } from './InkPageOverlay';
import { PdfAnnotator } from './PdfAnnotator';
import {
  exportItemToMarkdown,
  getAnnotationsForItem,
  getMediaBlobsForItem,
  saveAnnotationLayer,
  uid,
} from '../lib/db';
import { formatFileSize } from '../lib/media';

interface ItemDetailProps {
  item: StudyItem;
  outputs: StudyOutput[];
  cards: Flashcard[];
  templates: AITemplate[];
  qaCount: number;
  organizingTemplateId: string | null;
  aiError: string | null;
  isBridgeMode: boolean;
  focusMode: boolean;
  onToggleFocus: () => void;
  onBack: () => void;
  onToggleStar: (item: StudyItem) => void;
  onDelete: (itemId: string) => void;
  onUpdateItem: (
    itemId: string,
    patch: Partial<Pick<StudyItem, 'title' | 'tags' | 'insertedPages'>>
  ) => Promise<void>;
  onAnnotationSaved: () => void;
  onRunTemplate: (item: StudyItem, template: AITemplate) => Promise<void>;
  onOpenBridge: (item: StudyItem, template: AITemplate) => void;
  onToggleChecklist: (output: StudyOutput, entryId: string) => void;
  onJumpToReview: () => void;
  onOpenQA: () => void;
}

interface LoadedMediaEntry {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  blob: Blob;
  data?: ArrayBuffer;
  url: string;
}

interface HistorySnapshot {
  targetKey: string;
  prevStrokes: InkStroke[];
  prevTextBoxes: TextNoteBox[];
  nextStrokes: InkStroke[];
  nextTextBoxes: TextNoteBox[];
}

const KEY_TO_TOOL: Record<string, InkTool> = {
  '1': 'hand',
  '2': 'fountain',
  '3': 'pen',
  '4': 'highlighter',
  '5': 'text',
  '6': 'eraser',
};

export function ItemDetail({
  item,
  outputs,
  cards,
  templates,
  qaCount,
  organizingTemplateId,
  aiError,
  isBridgeMode,
  focusMode,
  onToggleFocus,
  onBack,
  onToggleStar,
  onDelete,
  onUpdateItem,
  onAnnotationSaved,
  onRunTemplate,
  onOpenBridge,
  onToggleChecklist,
  onJumpToReview,
  onOpenQA,
}: ItemDetailProps) {
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    templates[0]?.id || 'tpl-structured-notes'
  );
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [tabPref, setTabPref] = useState<{ itemId: string; outputCount: number; tab: string } | null>(
    null
  );
  const [toolbar, setToolbar] = useState<InkToolbarState>(() => loadInkToolbarState());

  const handleToolbarChange = useCallback((next: InkToolbarState) => {
    setToolbar(next);
    saveInkToolbarState(next);
  }, []);

  // Per-item undo / redo history stack
  const [history, setHistory] = useState<{
    itemId: string;
    undo: HistorySnapshot[];
    redo: HistorySnapshot[];
  }>({ itemId: item.id, undo: [], redo: [] });

  const [titleEdit, setTitleEdit] = useState<{ itemId: string; editing: boolean; value: string }>({
    itemId: '',
    editing: false,
    value: '',
  });
  const [addingTag, setAddingTag] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');

  const [loadedMedia, setLoadedMedia] = useState<{
    itemId: string;
    entries: LoadedMediaEntry[];
  }>({ itemId: '', entries: [] });

  const [loadedLayers, setLoadedLayers] = useState<{
    itemId: string;
    byKey: Record<string, AnnotationLayer>;
  }>({ itemId: '', byKey: {} });

  const layersRef = useRef<Record<string, AnnotationLayer>>({});

  // Load binary mediaBlobs (PDFs / audio / docs)
  useEffect(() => {
    let active = true;
    const createdUrls: string[] = [];

    getMediaBlobsForItem(item.id)
      .then((records) => {
        if (!active) return;
        const entries: LoadedMediaEntry[] = records.map((rec) => {
          const url = URL.createObjectURL(rec.blob);
          createdUrls.push(url);
          return {
            id: rec.id,
            name: rec.name,
            mimeType: rec.mimeType,
            sizeBytes: rec.sizeBytes,
            blob: rec.blob,
            data: rec.data,
            url,
          };
        });
        setLoadedMedia({ itemId: item.id, entries });
      })
      .catch(() => {
        if (active) setLoadedMedia({ itemId: item.id, entries: [] });
      });

    return () => {
      active = false;
      for (const u of createdUrls) {
        URL.revokeObjectURL(u);
      }
    };
  }, [item.id]);

  // Load saved vector ink + text-box annotation layers
  useEffect(() => {
    let active = true;
    getAnnotationsForItem(item.id)
      .then((layers) => {
        if (!active) return;
        const map: Record<string, AnnotationLayer> = {};
        for (const l of layers) {
          map[l.targetKey] = l;
        }
        layersRef.current = map;
        setLoadedLayers({ itemId: item.id, byKey: map });
      })
      .catch(() => {
        if (active) {
          layersRef.current = {};
          setLoadedLayers({ itemId: item.id, byKey: {} });
        }
      });

    return () => {
      active = false;
    };
  }, [item.id]);

  const isMediaLoading = loadedMedia.itemId !== item.id;

  const itemMediaBlobs = useMemo(
    () => (loadedMedia.itemId === item.id ? loadedMedia.entries : []),
    [loadedMedia, item.id]
  );

  const layersByKey = useMemo(
    () => (loadedLayers.itemId === item.id ? loadedLayers.byKey : {}),
    [loadedLayers, item.id]
  );

  const itemHistory = useMemo(
    () => (history.itemId === item.id ? history : { itemId: item.id, undo: [], redo: [] }),
    [history, item.id]
  );

  const imageAttachments = useMemo(() => {
    const fromAttachments = (item.attachments || []).filter(
      (a) => a.mimeType.startsWith('image/') && a.previewDataUrl
    );
    if (fromAttachments.length > 0) {
      return fromAttachments.map((a) => ({
        id: a.id,
        name: a.name,
        src: a.previewDataUrl!,
        sizeBytes: a.sizeBytes,
      }));
    }
    if (item.sourceType === 'image' && item.mediaDataUrl) {
      return [
        {
          id: 'legacy-img',
          name: item.mediaFileName || item.title,
          src: item.mediaDataUrl,
          sizeBytes: 0,
        },
      ];
    }
    return [];
  }, [item]);

  const pdfEntries = useMemo(
    () =>
      itemMediaBlobs.filter(
        (m) => m.mimeType === 'application/pdf' || m.name.toLowerCase().endsWith('.pdf')
      ),
    [itemMediaBlobs]
  );

  const audioEntries = useMemo(
    () => itemMediaBlobs.filter((m) => m.mimeType.startsWith('audio/')),
    [itemMediaBlobs]
  );

  const otherDocEntries = useMemo(
    () =>
      itemMediaBlobs.filter(
        (m) =>
          !m.mimeType.startsWith('audio/') &&
          !m.mimeType.startsWith('image/') &&
          m.mimeType !== 'application/pdf' &&
          !m.name.toLowerCase().endsWith('.pdf')
      ),
    [itemMediaBlobs]
  );

  const hasPdfOrImages = pdfEntries.length > 0 || imageAttachments.length > 0;
  const hasVisualSource =
    hasPdfOrImages || item.sourceType === 'pdf' || item.sourceType === 'image';
  const isBlankNotebook =
    !hasVisualSource &&
    !item.rawContent.trim() &&
    audioEntries.length === 0 &&
    otherDocEntries.length === 0;

  // Always default to 'source' (the Notes+ PDF/image/paper canvas) when visual media exists, or first output if organized text
  const defaultTab = hasVisualSource || outputs.length === 0 ? 'source' : outputs[0].id;
  const activeTab =
    tabPref && tabPref.itemId === item.id && tabPref.outputCount === outputs.length
      ? tabPref.tab
      : defaultTab;

  const setActiveTab = (tab: string) => {
    setTabPref({ itemId: item.id, outputCount: outputs.length, tab });
  };

  const activeOutput = outputs.find((o) => o.id === activeTab);
  const isCanvasTab = activeTab === 'source' || !activeOutput;

  const persistLayer = useCallback(
    async (targetKey: string, nextStrokes: InkStroke[], nextTextBoxes: TextNoteBox[]) => {
      const layer: AnnotationLayer = {
        id: `${item.id}::${targetKey}`,
        itemId: item.id,
        targetKey,
        strokes: nextStrokes,
        textBoxes: nextTextBoxes,
        updatedAt: Date.now(),
      };
      const updatedMap = { ...layersRef.current, [targetKey]: layer };
      layersRef.current = updatedMap;
      setLoadedLayers({ itemId: item.id, byKey: updatedMap });
      await saveAnnotationLayer(layer);
      onAnnotationSaved();
    },
    [item.id, onAnnotationSaved]
  );

  const handleCommitLayer = useCallback(
    (targetKey: string, nextStrokes: InkStroke[], nextTextBoxes: TextNoteBox[]) => {
      const prevLayer = layersRef.current[targetKey];
      const prevStrokes = prevLayer?.strokes || [];
      const prevTextBoxes = prevLayer?.textBoxes || [];

      setHistory((prev) => {
        const baseUndo = prev.itemId === item.id ? prev.undo : [];
        return {
          itemId: item.id,
          undo: [
            ...baseUndo.slice(-39),
            { targetKey, prevStrokes, prevTextBoxes, nextStrokes, nextTextBoxes },
          ],
          redo: [],
        };
      });

      void persistLayer(targetKey, nextStrokes, nextTextBoxes);
    },
    [item.id, persistLayer]
  );

  const handleUndo = useCallback(() => {
    const undoStack = itemHistory.undo;
    if (!undoStack.length) return;
    const last = undoStack[undoStack.length - 1];
    setHistory({
      itemId: item.id,
      undo: undoStack.slice(0, -1),
      redo: [...itemHistory.redo, last],
    });
    void persistLayer(last.targetKey, last.prevStrokes, last.prevTextBoxes);
  }, [item.id, itemHistory, persistLayer]);

  const handleRedo = useCallback(() => {
    const redoStack = itemHistory.redo;
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1];
    setHistory({
      itemId: item.id,
      undo: [...itemHistory.undo, next],
      redo: redoStack.slice(0, -1),
    });
    void persistLayer(next.targetKey, next.nextStrokes, next.nextTextBoxes);
  }, [item.id, itemHistory, persistLayer]);

  // Keyboard shortcuts: Ctrl/Cmd+Z undo/redo & keys 1-6 switch pen tools
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }

      if (!e.metaKey && !e.ctrlKey && !e.altKey && KEY_TO_TOOL[e.key]) {
        const nextTool = KEY_TO_TOOL[e.key];
        setToolbar((prev) => {
          const next = { ...prev, tool: nextTool };
          saveInkToolbarState(next);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const handleInsertPage = async (afterPdfPage: number, template: PaperTemplate) => {
    const nextPage: InsertedPage = {
      id: uid('pg'),
      afterPdfPage,
      template,
      createdAt: Date.now(),
    };
    const nextList = [...(item.insertedPages || []), nextPage];
    await onUpdateItem(item.id, { insertedPages: nextList });
  };

  const handleDeleteInsertedPage = async (pageId: string) => {
    const nextList = (item.insertedPages || []).filter((p) => p.id !== pageId);
    await onUpdateItem(item.id, { insertedPages: nextList });
  };

  const handleCommitTitle = async () => {
    const nextTitle = titleEdit.value.trim();
    setTitleEdit({ itemId: '', editing: false, value: '' });
    if (nextTitle && nextTitle !== item.title) {
      await onUpdateItem(item.id, { title: nextTitle });
    }
  };

  const handleAddTag = async () => {
    const clean = newTagInput.trim().replace(/^#/, '');
    setNewTagInput('');
    setAddingTag(false);
    if (!clean || item.tags.includes(clean)) return;
    const nextTags = [...item.tags.filter((t) => t !== '待整理'), clean].slice(0, 8);
    await onUpdateItem(item.id, { tags: nextTags });
  };

  const handleRemoveTag = async (tagToRemove: string) => {
    const nextTags = item.tags.filter((t) => t !== tagToRemove);
    await onUpdateItem(item.id, { tags: nextTags });
  };

  const generatedByTemplate = useMemo(() => {
    const map = new Map<string, StudyOutput>();
    for (const o of outputs) {
      map.set(o.templateId, o);
    }
    return map;
  }, [outputs]);

  const selectedTemplate =
    templates.find((t) => t.id === selectedTemplateId) || templates[0];
  const isBusy = organizingTemplateId !== null;

  const dateLabel = new Date(item.updatedAt).toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const handleExportMarkdown = () => {
    const md = exportItemToMarkdown(item, outputs, cards);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${item.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const isEditingTitle = titleEdit.editing && titleEdit.itemId === item.id;
  const totalMarkCount = Object.values(layersByKey).reduce(
    (sum, l) => sum + (l.strokes?.length || 0) + (l.textBoxes?.length || 0),
    0
  );

  // Notebook pages for blank handwriting notebooks
  const notebookPages: InsertedPage[] =
    isBlankNotebook && !(item.insertedPages && item.insertedPages.length > 0)
      ? [{ id: 'cover', afterPdfPage: 0, template: 'lined', createdAt: item.createdAt }]
      : item.insertedPages || [];

  return (
    <div className={`detail-wrap ${focusMode ? 'is-focus-mode' : ''}`}>
      <header className="detail-topbar">
        <div className="detail-topbar-left">
          <button
            type="button"
            className="icon-btn mobile-only-back"
            onClick={onBack}
            aria-label="返回列表"
          >
            <ArrowLeft size={17} />
            <span>收集箱</span>
          </button>
          <span className={`status-dot-tag ${item.status}`}>
            {item.status === 'organized' ? '已整理' : '资料'}
          </span>
          {totalMarkCount > 0 && (
            <span className="ink-count-badge" title="本篇含手写与批注">
              <PenTool size={11} />
              <span>{totalMarkCount} 处笔记</span>
            </span>
          )}
          <span className="detail-date-stamp">{dateLabel}</span>
        </div>

        <div className="detail-topbar-actions">
          <button
            type="button"
            className={`icon-btn ${aiPanelOpen ? 'is-active-tool' : ''}`}
            onClick={() => setAiPanelOpen((v) => !v)}
            aria-label="AI 模板整理"
            title="展开 / 收起 AI 整理模板"
          >
            <Sparkles size={16} />
          </button>
          <button
            type="button"
            className="ask-ai-pill"
            onClick={onOpenQA}
            aria-label="不懂随手问 AI"
          >
            <MessageCircleQuestion size={14} />
            <span>问 AI</span>
            {qaCount > 0 && <span className="ask-ai-count">{qaCount}</span>}
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => onToggleStar(item)}
            aria-label={item.starred ? '取消星标' : '标星收藏'}
            title={item.starred ? '取消星标' : '标星收藏'}
          >
            <Star
              size={16}
              fill={item.starred ? 'var(--ink-primary)' : 'none'}
              color={item.starred ? 'var(--ink-primary)' : 'currentColor'}
            />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={handleExportMarkdown}
            aria-label="导出 Markdown"
            title="导出 Markdown"
          >
            <Download size={16} />
          </button>
          <button
            type="button"
            className="icon-btn danger"
            onClick={() => {
              if (window.confirm(`确定删除「${item.title}」及其手写批注和闪卡吗？`)) {
                onDelete(item.id);
              }
            }}
            aria-label="删除资料"
            title="删除资料"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </header>

      {/* Sticky Unified Notes+ Floating Pen Dock (always within reach while scrolling PDFs & images!) */}
      {isCanvasTab && (
        <div className="np-dock-sticky">
          <NotesPlusToolbar
            state={toolbar}
            onChange={handleToolbarChange}
            canUndo={itemHistory.undo.length > 0}
            canRedo={itemHistory.redo.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            focusMode={focusMode}
            onToggleFocus={onToggleFocus}
          />
        </div>
      )}

      <div className="detail-scroll">
        <div className={`detail-sheet ${isCanvasTab ? 'is-wide-canvas' : ''}`}>
          {/* Minimalist Title & Tags (hidden in focus mode for pure paper immersion) */}
          {!focusMode && (
            <header className="latex-title-block is-slim">
              {isEditingTitle ? (
                <input
                  type="text"
                  className="detail-heading-input"
                  value={titleEdit.value}
                  autoFocus
                  onChange={(e) => setTitleEdit({ ...titleEdit, value: e.target.value })}
                  onBlur={() => void handleCommitTitle()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleCommitTitle();
                    if (e.key === 'Escape') setTitleEdit({ itemId: '', editing: false, value: '' });
                  }}
                />
              ) : (
                <h1
                  className="detail-heading is-editable"
                  title="点击重命名"
                  onClick={() => setTitleEdit({ itemId: item.id, editing: true, value: item.title })}
                >
                  {item.title}
                </h1>
              )}

              <div className="detail-meta-strip">
                {item.tags.map((tag) => (
                  <span key={tag} className="editorial-tag is-removable">
                    <span>#{tag}</span>
                    <button
                      type="button"
                      className="tag-remove-x"
                      aria-label={`移除标签 ${tag}`}
                      onClick={() => void handleRemoveTag(tag)}
                    >
                      <X size={10} />
                    </button>
                  </span>
                ))}

                {addingTag ? (
                  <input
                    type="text"
                    className="inline-tag-input"
                    placeholder="输入标签回车…"
                    value={newTagInput}
                    autoFocus
                    onChange={(e) => setNewTagInput(e.target.value)}
                    onBlur={() => void handleAddTag()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleAddTag();
                      if (e.key === 'Escape') {
                        setAddingTag(false);
                        setNewTagInput('');
                      }
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className="editorial-tag is-interactive"
                    onClick={() => setAddingTag(true)}
                  >
                    <Plus size={11} />
                    <span>标签</span>
                  </button>
                )}

                {cards.length > 0 && (
                  <button
                    type="button"
                    className="editorial-tag is-interactive"
                    onClick={onJumpToReview}
                  >
                    <Layers size={11} />
                    <span>{cards.length} 张闪卡</span>
                  </button>
                )}
                {item.sourceUrl && (
                  <a
                    href={item.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="editorial-tag is-interactive"
                  >
                    <ExternalLink size={11} />
                    <span>查看原文</span>
                  </a>
                )}
              </div>
            </header>
          )}

          {/* Optional Collapsible AI Organize Bar (only shown when expanded or when error) */}
          {(aiPanelOpen || aiError) && (
            <section className="ai-studio-strip" aria-label="AI 模板整理">
              <div className="ai-studio-top">
                <button
                  type="button"
                  className="ai-studio-toggle"
                  onClick={() => setAiPanelOpen((v) => !v)}
                >
                  <Sparkles size={13} />
                  <span>AI 模板整理</span>
                  {aiPanelOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>

                {selectedTemplate && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {!isBridgeMode && (
                      <button
                        type="button"
                        className="tpl-chip"
                        disabled={isBusy}
                        onClick={() => onOpenBridge(item, selectedTemplate)}
                      >
                        <span>网页桥接</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="ai-run-pill"
                      disabled={isBusy}
                      onClick={() => onRunTemplate(item, selectedTemplate)}
                    >
                      {isBusy ? (
                        <>
                          <Loader2 size={13} className="spin" />
                          <span>整理中…</span>
                        </>
                      ) : generatedByTemplate.has(selectedTemplate.id) ? (
                        <>
                          <RotateCcw size={12} />
                          <span>重做「{selectedTemplate.shortName}」</span>
                        </>
                      ) : (
                        <>
                          <Sparkles size={12} />
                          <span>{isBridgeMode ? `桥接「${selectedTemplate.shortName}」` : `生成「${selectedTemplate.shortName}」`}</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>

              <div className="template-grid">
                {templates.map((tpl) => {
                  const existing = generatedByTemplate.get(tpl.id);
                  const isSelected = selectedTemplate?.id === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      className={`tpl-chip ${isSelected ? 'selected' : ''} ${
                        existing ? 'generated' : ''
                      }`}
                      disabled={isBusy}
                      title={tpl.description}
                      onClick={() => {
                        setSelectedTemplateId(tpl.id);
                        if (existing) {
                          setActiveTab(existing.id);
                        }
                      }}
                    >
                      {existing && <Check size={12} />}
                      <span>{tpl.shortName || tpl.name}</span>
                    </button>
                  );
                })}
              </div>

              {aiError && <div className="notice-banner error">{aiError}</div>}
            </section>
          )}

          {/* Output Tabs (only shown when AI outputs exist so PDF view stays pure & clean!) */}
          {outputs.length > 0 && (
            <div className="output-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'source'}
                className={`output-tab ${activeTab === 'source' ? 'active' : ''}`}
                onClick={() => setActiveTab('source')}
              >
                <FileText size={13} />
                <span>原件笔记</span>
              </button>
              {outputs.map((out) => (
                <button
                  key={out.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === out.id}
                  className={`output-tab ${activeTab === out.id ? 'active' : ''}`}
                  onClick={() => setActiveTab(out.id)}
                >
                  <span>{out.templateName}</span>
                </button>
              ))}
            </div>
          )}

          {/* Active Tab Content */}
          {isCanvasTab ? (
            <div className="output-panel">
              {/* 1. Continuous Multi-Page Notes+ PDF Workspace */}
              {pdfEntries.map((pdf) => (
                <PdfAnnotator
                  key={pdf.id}
                  blob={pdf.blob}
                  data={pdf.data}
                  fileName={pdf.name}
                  sizeBytes={pdf.sizeBytes}
                  downloadUrl={pdf.url}
                  layersByKey={layersByKey}
                  insertedPages={item.insertedPages || []}
                  toolbar={toolbar}
                  onCommitLayer={handleCommitLayer}
                  onInsertPage={(afterPage, tpl) => void handleInsertPage(afterPage, tpl)}
                  onDeleteInsertedPage={(pgId) => void handleDeleteInsertedPage(pgId)}
                />
              ))}

              {/* Subtle loading state while reading PDF/audio/doc binary from IndexedDB */}
              {isMediaLoading &&
                (item.sourceType === 'pdf' ||
                  item.sourceType === 'document' ||
                  item.sourceType === 'audio') && (
                  <div className="pdf-loading-box" style={{ minHeight: 160 }}>
                    <Loader2 size={18} className="spin" />
                    <span>正在读取本地附件…</span>
                  </div>
                )}

              {/* 2. Single / Multi-Image Continuous Notes+ Stack (with PNG export & inserted derivation pages) */}
              {imageAttachments.length > 0 && (
                <div className="np-paper-stream is-image-stream">
                  {imageAttachments.map((img, idx) => {
                    const imgKey = `img:${img.id}`;
                    const layer = layersByKey[imgKey];
                    const imgStrokes = layer?.strokes || [];
                    const imgBoxes = layer?.textBoxes || [];
                    const marks = imgStrokes.length + imgBoxes.length;
                    const extraAfterImg = (item.insertedPages || []).filter(
                      (p) => p.afterPdfPage === idx + 1
                    );
                    return (
                      <div key={img.id} className="np-page-group">
                        <div className="np-page-unit">
                          <div className="np-page-sheet">
                            <InkPageOverlay
                              targetKey={imgKey}
                              strokes={imgStrokes}
                              textBoxes={imgBoxes}
                              toolbar={toolbar}
                              lightPaper
                              onCommitLayer={handleCommitLayer}
                            >
                              <img
                                id={`annot-img-${img.id}`}
                                src={img.src}
                                alt={img.name || `图 ${idx + 1}`}
                                className="annotatable-image"
                                draggable={false}
                              />
                            </InkPageOverlay>
                          </div>
                          <div className="np-page-footer">
                            <span className="np-page-num">
                              {imageAttachments.length > 1 ? `图 ${idx + 1} · ` : ''}
                              {img.name}
                              {marks > 0 ? ` · ${marks} 处批注` : ''}
                            </span>
                            <div className="np-page-footer-actions">
                              <button
                                type="button"
                                className="np-insert-btn"
                                onClick={() => {
                                  const imgEl = document.getElementById(
                                    `annot-img-${img.id}`
                                  ) as HTMLImageElement | null;
                                  exportAnnotatedPageToPng(
                                    imgEl,
                                    imgStrokes,
                                    imgBoxes,
                                    `${item.title.slice(0, 24)}-图${idx + 1}批注.png`
                                  );
                                }}
                                title="将图片与手写批注合成为高清 PNG 下载"
                              >
                                <ImageDown size={12} />
                                <span>存批注图</span>
                              </button>
                              <button
                                type="button"
                                className="np-insert-btn"
                                onClick={() => void handleInsertPage(idx + 1, 'lined')}
                                title="在这张图下方插入横线演算纸继续解题推导"
                              >
                                <FilePlus2 size={12} />
                                <span>插入笔记页</span>
                              </button>
                            </div>
                          </div>
                        </div>

                        {extraAfterImg.map((extra) => {
                          const extraKey = `extra:${extra.id}`;
                          const extraLayer = layersByKey[extraKey];
                          return (
                            <div key={extra.id} className="np-page-unit">
                              <div className="np-page-sheet">
                                <InkPageOverlay
                                  targetKey={extraKey}
                                  strokes={extraLayer?.strokes || []}
                                  textBoxes={extraLayer?.textBoxes || []}
                                  toolbar={toolbar}
                                  lightPaper
                                  onCommitLayer={handleCommitLayer}
                                >
                                  <div
                                    className={`np-blank-paper is-${extra.template} is-responsive-a4`}
                                    aria-label="插入的横线笔记纸"
                                  />
                                </InkPageOverlay>
                              </div>
                              <div className="np-page-footer">
                                <span className="np-page-num">插入笔记页（横线）</span>
                                <button
                                  type="button"
                                  className="np-insert-btn is-danger"
                                  onClick={() => void handleDeleteInsertedPage(extra.id)}
                                >
                                  <Trash2 size={12} />
                                  <span>删除此页</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* 3. Audio Player */}
              {audioEntries.map((aud) => (
                <div key={aud.id} className="attachment-file-bar is-audio">
                  <div className="attachment-file-row">
                    <div className="attachment-file-meta">
                      <Mic size={15} />
                      <span className="attachment-file-name">{aud.name}</span>
                      <span className="attachment-file-size">{formatFileSize(aud.sizeBytes)}</span>
                    </div>
                    <a
                      href={aud.url}
                      download={aud.name}
                      className="secondary-btn"
                      style={{ minHeight: 30, padding: '0 10px', fontSize: 12 }}
                    >
                      <Download size={13} />
                      <span>下载录音</span>
                    </a>
                  </div>
                  <audio controls src={aud.url} style={{ width: '100%' }} />
                </div>
              ))}

              {/* 4. Word / PPT / EPUB Download Bar */}
              {otherDocEntries.map((doc) => (
                <div key={doc.id} className="attachment-file-bar">
                  <div className="attachment-file-meta">
                    <Paperclip size={15} />
                    <span className="attachment-file-name">{doc.name}</span>
                    <span className="attachment-file-size">{formatFileSize(doc.sizeBytes)}</span>
                  </div>
                  <a
                    href={doc.url}
                    download={doc.name}
                    className="secondary-btn"
                    style={{ minHeight: 30, padding: '0 10px', fontSize: 12 }}
                  >
                    <Download size={13} />
                    <span>下载原件</span>
                  </a>
                </div>
              ))}

              {/* Sync fallback banner if PDF/Doc was uploaded on another device */}
              {!isMediaLoading &&
                pdfEntries.length === 0 &&
                otherDocEntries.length === 0 &&
                audioEntries.length === 0 &&
                (item.sourceType === 'pdf' || item.sourceType === 'document' || item.sourceType === 'audio') &&
                item.mediaFileName && (
                  <div className="notice-banner" style={{ marginBottom: 12 }}>
                    <FileText size={15} />
                    <span>
                      附件：{item.mediaFileName}（已同步提取文本与手写批注，原件仅保存在上传设备本地）
                    </span>
                  </div>
                )}

              {/* 5. Blank A4 Handwriting Notebook Pages (when user taps "新建手写本") */}
              {isBlankNotebook && (
                <div className="np-paper-stream is-image-stream">
                  {notebookPages.map((pg, idx) => {
                    const key = `notebook:${pg.id}`;
                    const layer = layersByKey[key];
                    return (
                      <div key={pg.id} className="np-page-unit">
                        <div className="np-page-sheet">
                          <InkPageOverlay
                            targetKey={key}
                            strokes={layer?.strokes || []}
                            textBoxes={layer?.textBoxes || []}
                            toolbar={toolbar}
                            lightPaper
                            onCommitLayer={handleCommitLayer}
                          >
                            <div
                              className={`np-blank-paper is-${pg.template} is-responsive-a4`}
                              aria-label={`手写笔记第 ${idx + 1} 页`}
                            />
                          </InkPageOverlay>
                        </div>
                        <div className="np-page-footer">
                          <span className="np-page-num">第 {idx + 1} 页</span>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              className="np-insert-btn"
                              onClick={() => void handleInsertPage(0, pg.template)}
                            >
                              <FilePlus2 size={12} />
                              <span>加一页纸</span>
                            </button>
                            {notebookPages.length > 1 && (
                              <button
                                type="button"
                                className="np-insert-btn is-danger"
                                onClick={() => void handleDeleteInsertedPage(pg.id)}
                              >
                                <Trash2 size={12} />
                                <span>删除</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* 6. Directly Annotatable Paper Sheet for Imported Text / Word / PPT / Web Articles */}
              {!hasVisualSource && item.rawContent.trim() && (
                <div className="np-page-sheet is-text-paper">
                  <InkPageOverlay
                    targetKey="doc:text-paper"
                    strokes={layersByKey['doc:text-paper']?.strokes || []}
                    textBoxes={layersByKey['doc:text-paper']?.textBoxes || []}
                    toolbar={toolbar}
                    lightPaper={false}
                    onCommitLayer={handleCommitLayer}
                  >
                    <div className="np-text-paper-body">
                      <MarkdownView content={item.rawContent} />
                    </div>
                  </InkPageOverlay>
                </div>
              )}

              {/* 7. Quiet collapsible extracted text drawer under PDFs/images */}
              {hasVisualSource && item.rawContent.trim() && (
                <details className="sync-guide" style={{ marginTop: 14 }}>
                  <summary>查看提取的纯文本（{item.rawContent.length.toLocaleString()} 字，供复制与 AI 整理）</summary>
                  <div style={{ marginTop: 10 }}>
                    <MarkdownView content={item.rawContent} />
                  </div>
                </details>
              )}
            </div>
          ) : activeOutput.format === 'markdown' ? (
            <div className="output-panel">
              <MarkdownView content={activeOutput.markdown || ''} />
            </div>
          ) : activeOutput.format === 'checklist' ? (
            <div className="output-panel">
              <div className="checklist-list">
                {(activeOutput.checklist || []).map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={`checklist-item ${entry.done ? 'is-done' : ''}`}
                    onClick={() => onToggleChecklist(activeOutput, entry.id)}
                  >
                    <span className="checklist-box">
                      {entry.done && <Check size={12} strokeWidth={2.5} />}
                    </span>
                    <div style={{ flex: 1 }}>
                      <div className="checklist-text">
                        <InlineRichText text={entry.text} />
                      </div>
                      {entry.note && (
                        <div className="checklist-note">
                          <InlineRichText text={entry.note} />
                        </div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : activeOutput.format === 'terms' ? (
            <div className="output-panel">
              <div className="term-grid">
                {(activeOutput.terms || []).map((t, i) => (
                  <div key={i} className="term-card">
                    <div className="term-header">
                      <span className="term-word">{t.term}</span>
                      {t.subtitle && (
                        <span className="term-sub">
                          <InlineRichText text={t.subtitle} />
                        </span>
                      )}
                    </div>
                    <div className="term-def">
                      <InlineRichText text={t.definition} />
                    </div>
                    {t.example && (
                      <div className="term-example">
                        <InlineRichText text={t.example} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="output-panel">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 10,
                }}
              >
                <span style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                  {activeOutput.summary || `共 ${cards.length} 张问答闪卡`}
                </span>
                {cards.length > 0 && (
                  <button type="button" className="secondary-btn" onClick={onJumpToReview}>
                    <Layers size={14} />
                    <span>前往复习页刷卡</span>
                  </button>
                )}
              </div>
              <div className="flashcard-preview-list">
                {cards.map((c, idx) => (
                  <div key={c.id} className="flashcard-mini">
                    <div className="flashcard-mini-q">
                      <span className="card-num">0{idx + 1}</span>
                      <span>
                        <InlineRichText text={c.front} />
                      </span>
                    </div>
                    <div className="flashcard-mini-a">
                      <MarkdownView content={c.back} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
