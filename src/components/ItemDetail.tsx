import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bold,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Columns2,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Heading2,
  Highlighter,
  Layers,
  Loader2,
  MessageCircleQuestion,
  Mic,
  Paperclip,
  PenLine,
  PenTool,
  Plus,
  Quote,
  RotateCcw,
  Sigma,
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
  StudyItem,
  StudyOutput,
} from '../types';
import { InlineRichText, MarkdownView } from './MarkdownView';
import { AnnotatableSurface } from './AnnotatableSurface';
import { PdfAnnotator } from './PdfAnnotator';
import {
  exportItemToMarkdown,
  getAnnotationsForItem,
  getMediaBlobsForItem,
  saveAnnotationLayer,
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
  startInEditMode?: boolean;
  onBack: () => void;
  onToggleStar: (item: StudyItem) => void;
  onDelete: (itemId: string) => void;
  onUpdateItem: (
    itemId: string,
    patch: Partial<Pick<StudyItem, 'title' | 'rawContent' | 'tags'>>
  ) => Promise<void>;
  onUpdateOutputMarkdown: (outputId: string, markdown: string) => Promise<void>;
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
  url: string;
}

export function ItemDetail({
  item,
  outputs,
  cards,
  templates,
  qaCount,
  organizingTemplateId,
  aiError,
  isBridgeMode,
  startInEditMode = false,
  onBack,
  onToggleStar,
  onDelete,
  onUpdateItem,
  onUpdateOutputMarkdown,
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

  // Note-taking editor state (keyed by itemId/tab so switching notes stays clean without effect setState)
  const [editState, setEditState] = useState<{
    key: string;
    active: boolean;
    split: boolean;
    draft: string;
    dirty: boolean;
  }>(() => ({
    key: `${item.id}::source`,
    active: startInEditMode,
    split: false,
    draft: item.rawContent,
    dirty: false,
  }));

  const [titleEdit, setTitleEdit] = useState<{ itemId: string; editing: boolean; value: string }>({
    itemId: '',
    editing: false,
    value: '',
  });
  const [addingTag, setAddingTag] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');
  const [showSketchPad, setShowSketchPad] = useState(false);
  const [savingNote, setSavingNote] = useState(false);

  const [loadedMedia, setLoadedMedia] = useState<{
    itemId: string;
    entries: LoadedMediaEntry[];
  }>({ itemId: '', entries: [] });

  const [loadedAnnotations, setLoadedAnnotations] = useState<{
    itemId: string;
    byKey: Record<string, InkStroke[]>;
  }>({ itemId: '', byKey: {} });

  const editorRef = useRef<HTMLTextAreaElement>(null);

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

  // Load saved vector ink annotations for this item
  useEffect(() => {
    let active = true;
    getAnnotationsForItem(item.id)
      .then((layers) => {
        if (!active) return;
        const map: Record<string, InkStroke[]> = {};
        for (const l of layers) {
          map[l.targetKey] = l.strokes;
        }
        setLoadedAnnotations({ itemId: item.id, byKey: map });
      })
      .catch(() => {
        if (active) setLoadedAnnotations({ itemId: item.id, byKey: {} });
      });

    return () => {
      active = false;
    };
  }, [item.id]);

  const itemMediaBlobs = useMemo(
    () => (loadedMedia.itemId === item.id ? loadedMedia.entries : []),
    [loadedMedia, item.id]
  );

  const annotationsByKey = useMemo(
    () => (loadedAnnotations.itemId === item.id ? loadedAnnotations.byKey : {}),
    [loadedAnnotations, item.id]
  );

  const hasVisualMedia = useMemo(() => {
    return (
      item.sourceType === 'pdf' ||
      item.sourceType === 'image' ||
      itemMediaBlobs.some((m) => m.mimeType === 'application/pdf')
    );
  }, [item.sourceType, itemMediaBlobs]);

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

  // If the item has visual PDF/image and no AI outputs yet (or just opened), default to 'source' so user sees the PDF/image immediately
  const defaultTab = outputs.length > 0 && !startInEditMode ? outputs[0].id : 'source';
  const activeTab =
    tabPref && tabPref.itemId === item.id && tabPref.outputCount === outputs.length
      ? tabPref.tab
      : defaultTab;

  const setActiveTab = (tab: string) => {
    setTabPref({ itemId: item.id, outputCount: outputs.length, tab });
  };

  const activeOutput = outputs.find((o) => o.id === activeTab);
  const currentDocKey = `${item.id}::${activeTab}`;
  const isEditableTab =
    activeTab === 'source' || !activeOutput || activeOutput.format === 'markdown';

  const currentPersistedText =
    activeTab === 'source' || !activeOutput ? item.rawContent : activeOutput.markdown || '';

  const isEditing =
    editState.key === currentDocKey
      ? editState.active
      : startInEditMode && activeTab === 'source';
  const isSplitView = editState.key === currentDocKey ? editState.split : false;
  const editorDraft =
    editState.key === currentDocKey ? editState.draft : currentPersistedText;
  const isDirty = editState.key === currentDocKey ? editState.dirty : false;

  const enterEditMode = (split = false) => {
    setEditState({
      key: currentDocKey,
      active: true,
      split,
      draft: currentPersistedText,
      dirty: false,
    });
  };

  const handleSaveEditor = async () => {
    if (!isEditableTab) return;
    setSavingNote(true);
    try {
      if (activeTab === 'source' || !activeOutput) {
        await onUpdateItem(item.id, { rawContent: editorDraft });
      } else {
        await onUpdateOutputMarkdown(activeOutput.id, editorDraft);
      }
      setEditState((prev) => ({ ...prev, dirty: false }));
    } finally {
      setSavingNote(false);
    }
  };

  const handleExitEditMode = async () => {
    if (isDirty) {
      await handleSaveEditor();
    }
    setEditState({
      key: currentDocKey,
      active: false,
      split: false,
      draft: editorDraft,
      dirty: false,
    });
  };

  const applyFormatSnippet = (prefix: string, suffix = '', placeholder = '重点内容') => {
    const el = editorRef.current;
    const text = editorDraft;
    if (!el) {
      setEditState({
        key: currentDocKey,
        active: true,
        split: isSplitView,
        draft: `${text}${prefix}${placeholder}${suffix}`,
        dirty: true,
      });
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const selected = text.slice(start, end) || placeholder;
    const nextText = `${text.slice(0, start)}${prefix}${selected}${suffix}${text.slice(end)}`;
    setEditState({
      key: currentDocKey,
      active: true,
      split: isSplitView,
      draft: nextText,
      dirty: true,
    });
    window.requestAnimationFrame(() => {
      el.focus();
      const selStart = start + prefix.length;
      el.setSelectionRange(selStart, selStart + selected.length);
    });
  };

  // Reading mode one-tap highlight for selected text
  const handleHighlightSelection = async () => {
    const sel = window.getSelection()?.toString().trim();
    if (!sel || sel.length < 2 || sel.includes('\n')) return;
    const source = currentPersistedText;
    const idx = source.indexOf(sel);
    if (idx === -1) return;
    // Avoid double-wrapping ==...==
    const before = source.slice(Math.max(0, idx - 2), idx);
    const after = source.slice(idx + sel.length, idx + sel.length + 2);
    if (before === '==' && after === '==') return;

    const updated = `${source.slice(0, idx)}==${sel}==${source.slice(idx + sel.length)}`;
    if (activeTab === 'source' || !activeOutput) {
      await onUpdateItem(item.id, { rawContent: updated });
    } else {
      await onUpdateOutputMarkdown(activeOutput.id, updated);
    }
    window.getSelection()?.removeAllRanges();
  };

  const handleSaveStrokes = async (targetKey: string, nextStrokes: InkStroke[]) => {
    setLoadedAnnotations((prev) => ({
      itemId: item.id,
      byKey: {
        ...(prev.itemId === item.id ? prev.byKey : {}),
        [targetKey]: nextStrokes,
      },
    }));
    const layer: AnnotationLayer = {
      id: `${item.id}::${targetKey}`,
      itemId: item.id,
      targetKey,
      strokes: nextStrokes,
      updatedAt: Date.now(),
    };
    await saveAnnotationLayer(layer);
    onAnnotationSaved();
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
  const sketchStrokes = annotationsByKey['sketch:main'] || [];
  const totalInkCount = Object.values(annotationsByKey).reduce((sum, arr) => sum + arr.length, 0);

  return (
    <div className="detail-wrap">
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
            {item.status === 'organized' ? '已整理' : '笔记'}
          </span>
          {totalInkCount > 0 && (
            <span className="ink-count-badge" title="本篇含平板手写圈画">
              <PenTool size={11} />
              <span>{totalInkCount} 笔批注</span>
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
            title="展开 / 收起 AI 模板整理"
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
              if (window.confirm(`确定删除「${item.title}」及其批注、笔记和闪卡吗？`)) {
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

      <div className="detail-scroll">
        <div className="detail-sheet">
          {/* Editable LaTeX Monograph Title Block */}
          <header className="latex-title-block">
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
                title="点击编辑标题"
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

          {/* Compact Collapsible AI Organize Bar (never crowds PDF/note reading) */}
          <section className={`ai-studio-strip ${aiPanelOpen ? 'is-expanded' : 'is-compact'}`} aria-label="AI 资料整理">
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
                  {!isBridgeMode && aiPanelOpen && (
                    <button
                      type="button"
                      className="tpl-chip"
                      disabled={isBusy}
                      title="不用 API Key，复制到免费 DeepSeek / 豆包 / ChatGPT 整理"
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

            {aiPanelOpen && (
              <>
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
                {selectedTemplate && (
                  <div className="ai-studio-hint">{selectedTemplate.description}</div>
                )}
              </>
            )}

            {aiError && <div className="notice-banner error">{aiError}</div>}
          </section>

          {/* Output Tabs + Note Mode Controls */}
          <div className="output-tabs-bar">
            <div className="output-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'source'}
                className={`output-tab ${activeTab === 'source' ? 'active' : ''}`}
                onClick={() => setActiveTab('source')}
              >
                <FileText size={13} />
                <span>{hasVisualMedia ? '原件批注与笔记' : '我的笔记'}</span>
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

            {/* Note-taking action pills */}
            <div className="note-mode-actions">
              {isEditableTab && !isEditing && (
                <>
                  <button
                    type="button"
                    className="note-action-pill"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => void handleHighlightSelection()}
                    title="先在下方划选文字，再点此一键荧光标重点"
                  >
                    <Highlighter size={13} />
                    <span>荧光标重点</span>
                  </button>
                  <button
                    type="button"
                    className="note-action-pill"
                    onClick={() => enterEditMode(false)}
                  >
                    <PenLine size={13} />
                    <span>编辑笔记</span>
                  </button>
                </>
              )}

              {isEditableTab && isEditing && (
                <>
                  <button
                    type="button"
                    className={`note-action-pill desktop-only-pill ${isSplitView ? 'active' : ''}`}
                    onClick={() =>
                      setEditState((prev) => ({
                        key: currentDocKey,
                        active: true,
                        split: !prev.split,
                        draft: editorDraft,
                        dirty: prev.dirty,
                      }))
                    }
                    title="分栏实时预览 LaTeX 排版"
                  >
                    <Columns2 size={13} />
                    <span>分栏</span>
                  </button>
                  <button
                    type="button"
                    className="note-action-pill active"
                    disabled={savingNote}
                    onClick={() => void handleExitEditMode()}
                  >
                    {savingNote ? <Loader2 size={13} className="spin" /> : <Eye size={13} />}
                    <span>{isDirty ? '保存并阅读' : '完成阅读'}</span>
                  </button>
                </>
              )}

              {activeTab === 'source' && !hasVisualMedia && (
                <button
                  type="button"
                  className={`note-action-pill ${showSketchPad || sketchStrokes.length > 0 ? 'active' : ''}`}
                  onClick={() => setShowSketchPad((v) => !v)}
                  title="展开平板手写演算纸 / 草稿画板"
                >
                  <PenTool size={13} />
                  <span>{showSketchPad ? '收起手写板' : sketchStrokes.length > 0 ? `手写板 (${sketchStrokes.length})` : '手写板'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Active Tab Content */}
          {activeTab === 'source' || !activeOutput ? (
            <div className="output-panel">
              {/* 1. Real Interactive PDF Page Preview + Per-Page Stylus Annotation */}
              {pdfEntries.map((pdf) => (
                <PdfAnnotator
                  key={pdf.id}
                  blob={pdf.blob}
                  fileName={pdf.name}
                  sizeBytes={pdf.sizeBytes}
                  downloadUrl={pdf.url}
                  annotationsByKey={annotationsByKey}
                  onSaveStrokes={handleSaveStrokes}
                />
              ))}

              {/* 2. Single or Multi-Image Preview + Direct Stylus Annotation */}
              {imageAttachments.length > 0 && (
                <div className={imageAttachments.length > 1 ? 'detail-gallery is-annotatable' : 'single-annotatable-wrap'}>
                  {imageAttachments.map((img, idx) => {
                    const imgKey = `img:${img.id}`;
                    return (
                      <AnnotatableSurface
                        key={img.id}
                        targetKey={imgKey}
                        strokes={annotationsByKey[imgKey] || []}
                        onSaveStrokes={handleSaveStrokes}
                        label={
                          imageAttachments.length > 1
                            ? `图 ${idx + 1} · ${img.name}`
                            : img.name || '图片批注'
                        }
                      >
                        <img
                          src={img.src}
                          alt={img.name || `图 ${idx + 1}`}
                          className="annotatable-image"
                          draggable={false}
                        />
                      </AnnotatableSurface>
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

              {/* 4. Word / PPT / EPUB / Other Document Attachment Bar */}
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

              {/* Fallback notice if synced from another device without raw large binary */}
              {pdfEntries.length === 0 &&
                otherDocEntries.length === 0 &&
                audioEntries.length === 0 &&
                (item.sourceType === 'pdf' || item.sourceType === 'document' || item.sourceType === 'audio') &&
                item.mediaFileName && (
                  <div className="notice-banner">
                    <FileText size={15} />
                    <span>
                      附件：{item.mediaFileName}（已同步提取文本与圈画批注，大文件原件保存在上传设备本地）
                    </span>
                  </div>
                )}

              {/* 5. Standalone Tablet Handwriting / Sketch Pad for Pure Notes */}
              {(showSketchPad || (!hasVisualMedia && sketchStrokes.length > 0)) && (
                <div style={{ marginBottom: 14 }}>
                  <AnnotatableSurface
                    targetKey="sketch:main"
                    strokes={sketchStrokes}
                    onSaveStrokes={handleSaveStrokes}
                    label="手写演算纸 / 随手画"
                    defaultDrawing
                  >
                    <div className="sketch-paper-grid" aria-label="手写演算画布" />
                  </AnnotatableSurface>
                </div>
              )}

              {/* 6. Editable / Readable Note & Extracted Text Area */}
              {isEditing ? (
                <div className={`note-editor-shell ${isSplitView ? 'is-split' : ''}`}>
                  <div className="note-editor-pane">
                    <div className="editor-format-bar" role="toolbar" aria-label="笔记排版格式">
                      <button
                        type="button"
                        className="editor-fmt-btn"
                        title="二级标题"
                        onClick={() => applyFormatSnippet('## ', '', '章节标题')}
                      >
                        <Heading2 size={14} />
                      </button>
                      <button
                        type="button"
                        className="editor-fmt-btn"
                        title="加粗"
                        onClick={() => applyFormatSnippet('**', '**', '加粗文字')}
                      >
                        <Bold size={14} />
                      </button>
                      <button
                        type="button"
                        className="editor-fmt-btn is-highlight"
                        title="荧光高亮重点 (==文字==)"
                        onClick={() => applyFormatSnippet('==', '==', '核心重点')}
                      >
                        <Highlighter size={14} />
                        <span>重点</span>
                      </button>
                      <button
                        type="button"
                        className="editor-fmt-btn"
                        title="行内 LaTeX 公式"
                        onClick={() => applyFormatSnippet('$', '$', 'E = mc^2')}
                      >
                        <Sigma size={14} />
                        <span>公式</span>
                      </button>
                      <button
                        type="button"
                        className="editor-fmt-btn"
                        title="待办清单项"
                        onClick={() => applyFormatSnippet('- [ ] ', '', '复习这一节推导')}
                      >
                        <CheckSquare size={14} />
                      </button>
                      <button
                        type="button"
                        className="editor-fmt-btn"
                        title="引用备注块"
                        onClick={() => applyFormatSnippet('> ', '', '思考与批注')}
                      >
                        <Quote size={14} />
                      </button>

                      <div style={{ flex: 1 }} />
                      <button
                        type="button"
                        className="secondary-btn"
                        style={{ minHeight: 28, padding: '0 10px', fontSize: 12 }}
                        disabled={!isDirty || savingNote}
                        onClick={() => void handleSaveEditor()}
                      >
                        {isDirty ? '保存' : '已保存'}
                      </button>
                    </div>
                    <textarea
                      ref={editorRef}
                      className="note-editor-textarea"
                      placeholder="在这里自由记笔记，支持 Markdown、==荧光高亮重点==、- [ ] 待办、以及 $LaTeX$ 公式…"
                      value={editorDraft}
                      onChange={(e) =>
                        setEditState({
                          key: currentDocKey,
                          active: true,
                          split: isSplitView,
                          draft: e.target.value,
                          dirty: true,
                        })
                      }
                    />
                  </div>
                  {isSplitView && (
                    <div className="note-preview-pane">
                      <MarkdownView content={editorDraft || '（实时 LaTeX 预览区）'} />
                    </div>
                  )}
                </div>
              ) : (
                <div className="raw-text-box">
                  {item.rawContent ? (
                    <MarkdownView content={item.rawContent} />
                  ) : (
                    <div className="empty-note-prompt">
                      <p className="latex-p" style={{ margin: 0, color: 'var(--ink-muted)' }}>
                        {hasVisualMedia
                          ? '上方可直接预览并用平板笔圈画重点；也可以点「编辑笔记」记录自己的听课总结。'
                          : '这是一页空白笔记，点击「编辑笔记」开始书写 Markdown 与 LaTeX，或点「手写板」用平板笔演算。'}
                      </p>
                      <button
                        type="button"
                        className="secondary-btn"
                        style={{ minHeight: 34, padding: '0 12px', fontSize: 13 }}
                        onClick={() => enterEditMode(false)}
                      >
                        <PenLine size={14} />
                        <span>开始写笔记</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : activeOutput.format === 'markdown' ? (
            <div className="output-panel">
              {isEditing ? (
                <div className={`note-editor-shell ${isSplitView ? 'is-split' : ''}`}>
                  <div className="note-editor-pane">
                    <div className="editor-format-bar" role="toolbar" aria-label="笔记排版格式">
                      <button
                        type="button"
                        className="editor-fmt-btn"
                        title="二级标题"
                        onClick={() => applyFormatSnippet('## ', '', '小节标题')}
                      >
                        <Heading2 size={14} />
                      </button>
                      <button
                        type="button"
                        className="editor-fmt-btn"
                        title="加粗"
                        onClick={() => applyFormatSnippet('**', '**', '加粗文字')}
                      >
                        <Bold size={14} />
                      </button>
                      <button
                        type="button"
                        className="editor-fmt-btn is-highlight"
                        title="荧光高亮重点"
                        onClick={() => applyFormatSnippet('==', '==', '核心重点')}
                      >
                        <Highlighter size={14} />
                        <span>重点</span>
                      </button>
                      <button
                        type="button"
                        className="editor-fmt-btn"
                        title="行内 LaTeX 公式"
                        onClick={() => applyFormatSnippet('$', '$', 'x^2')}
                      >
                        <Sigma size={14} />
                        <span>公式</span>
                      </button>
                      <button
                        type="button"
                        className="editor-fmt-btn"
                        title="待办清单项"
                        onClick={() => applyFormatSnippet('- [ ] ', '', '复习任务')}
                      >
                        <CheckSquare size={14} />
                      </button>
                      <div style={{ flex: 1 }} />
                      <button
                        type="button"
                        className="secondary-btn"
                        style={{ minHeight: 28, padding: '0 10px', fontSize: 12 }}
                        disabled={!isDirty || savingNote}
                        onClick={() => void handleSaveEditor()}
                      >
                        {isDirty ? '保存' : '已保存'}
                      </button>
                    </div>
                    <textarea
                      ref={editorRef}
                      className="note-editor-textarea"
                      value={editorDraft}
                      onChange={(e) =>
                        setEditState({
                          key: currentDocKey,
                          active: true,
                          split: isSplitView,
                          draft: e.target.value,
                          dirty: true,
                        })
                      }
                    />
                  </div>
                  {isSplitView && (
                    <div className="note-preview-pane">
                      <MarkdownView content={editorDraft} />
                    </div>
                  )}
                </div>
              ) : (
                <MarkdownView content={activeOutput.markdown || ''} />
              )}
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
