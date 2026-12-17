import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ClipboardPaste,
  DownloadCloud,
  FileText,
  Globe,
  Loader2,
  Mic,
  Sparkles,
  Square,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import type {
  AITemplate,
  IncomingSharePayload,
  MediaAttachmentMeta,
  MediaBlobRecord,
  SourceType,
  StudyItem,
} from '../types';
import {
  assertFileSizeAllowed,
  compressImageFile,
  fetchWebPageText,
  formatFileSize,
  MAX_IMAGES_PER_ITEM,
  MAX_UPLOAD_MB,
  processDocumentFile,
} from '../lib/media';
import { uid } from '../lib/db';

interface CaptureModalProps {
  templates: AITemplate[];
  initialShare?: IncomingSharePayload | null;
  onClose: () => void;
  onSave: (
    item: StudyItem,
    mediaBlobs: MediaBlobRecord[],
    immediateTemplateId?: string
  ) => Promise<void>;
}

interface PendingImage {
  id: string;
  name: string;
  dataUrl: string;
  mimeType: string;
  sizeKB: number;
}

interface PendingBinary {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  blob: Blob;
  summaryInfo: string;
  previewUrl?: string;
}

export function CaptureModal({
  templates,
  initialShare,
  onClose,
  onSave,
}: CaptureModalProps) {
  const initialUrlFromText =
    !initialShare?.url && initialShare?.text
      ? initialShare.text.match(/https?:\/\/[^\s]+/i)?.[0] || ''
      : '';
  const initialFirstFile = initialShare?.files?.[0];
  const initialDerivedType: SourceType = initialFirstFile
    ? initialFirstFile.type.startsWith('image/')
      ? 'image'
      : initialFirstFile.type.startsWith('audio/')
        ? 'audio'
        : 'document'
    : initialShare?.url || initialUrlFromText
      ? 'url'
      : 'text';

  const [sourceType, setSourceType] = useState<SourceType>(initialDerivedType);
  const [title, setTitle] = useState(() => initialShare?.title || '');
  const [rawContent, setRawContent] = useState(() => initialShare?.text || '');
  const [sourceUrl, setSourceUrl] = useState(() => initialShare?.url || initialUrlFromText);
  const [tagsText, setTagsText] = useState('');

  const [images, setImages] = useState<PendingImage[]>([]);
  const [docFile, setDocFile] = useState<PendingBinary | null>(null);
  const [audioFile, setAudioFile] = useState<PendingBinary | null>(null);

  const [processingMsg, setProcessingMsg] = useState('');
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    templates[0]?.id || 'tpl-structured-notes'
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [shareBanner] = useState(() =>
    initialShare ? '已自动接收来自其他软件转发的学习资料，确认后点击保存即可！' : ''
  );

  const imageInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);

  const handleImageFiles = async (fileList: File[]) => {
    if (!fileList.length) return;
    setError('');
    const remaining = MAX_IMAGES_PER_ITEM - images.length;
    if (remaining <= 0) {
      setError(`单条资料最多支持 ${MAX_IMAGES_PER_ITEM} 张图片`);
      return;
    }
    const batch = fileList.slice(0, remaining);
    setProcessingMsg(`正在压缩 ${batch.length} 张图片…`);
    try {
      const processed: PendingImage[] = [];
      for (let i = 0; i < batch.length; i++) {
        setProcessingMsg(`正在处理第 ${i + 1}/${batch.length} 张图片…`);
        const res = await compressImageFile(batch[i]);
        processed.push({
          id: uid('img'),
          name: batch[i].name || `图片-${i + 1}.jpg`,
          dataUrl: res.dataUrl,
          mimeType: res.mimeType,
          sizeKB: res.sizeKB,
        });
      }
      setImages((prev) => [...prev, ...processed]);
      if (!title.trim() && batch[0]?.name) {
        setTitle(batch[0].name.replace(/\.[^.]+$/, '') || '拍照学习资料');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '图片处理失败');
    } finally {
      setProcessingMsg('');
    }
  };

  const handleDocumentFile = async (file: File) => {
    setError('');
    setProcessingMsg(`正在读取 ${file.name}…`);
    try {
      const res = await processDocumentFile(file, (msg) => setProcessingMsg(msg));
      setDocFile({
        id: uid('doc'),
        name: res.fileName,
        mimeType: res.mimeType,
        sizeBytes: res.sizeBytes,
        blob: res.blob,
        summaryInfo: res.summaryInfo,
      });
      if (res.extractedText) {
        setRawContent(res.extractedText);
      }
      if (!title.trim()) {
        setTitle(res.fileName.replace(/\.[^.]+$/, '') || '学习文档');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '文档读取失败');
    } finally {
      setProcessingMsg('');
    }
  };

  const handleAudioFile = async (file: File) => {
    setError('');
    try {
      assertFileSizeAllowed(file);
      const previewUrl = URL.createObjectURL(file);
      setAudioFile((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return {
          id: uid('aud'),
          name: file.name || '语音笔记.webm',
          mimeType: file.type || 'audio/mpeg',
          sizeBytes: file.size,
          blob: file,
          summaryInfo: `音频 · ${formatFileSize(file.size)}（原件存本地大附件库，Gemini 可直接听取整理）`,
          previewUrl,
        };
      });
      if (!title.trim()) {
        setTitle(file.name.replace(/\.[^.]+$/, '') || '课堂语音录音');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '音频文件导入失败');
    }
  };

  // Process any binary files forwarded via Android Web Share Target
  useEffect(() => {
    const files = initialShare?.files;
    if (!files?.length) return;
    const first = files[0];
    Promise.resolve().then(() => {
      if (first.type.startsWith('image/')) {
        void handleImageFiles(files.filter((f) => f.type.startsWith('image/')));
      } else if (first.type.startsWith('audio/')) {
        void handleAudioFile(first);
      } else {
        void handleDocumentFile(first);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialShare]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (audioFile?.previewUrl) URL.revokeObjectURL(audioFile.previewUrl);
    };
  }, [audioFile?.previewUrl]);

  const handleSmartClipboardImport = async () => {
    setError('');
    try {
      if (navigator.clipboard && 'read' in navigator.clipboard) {
        const clipItems = await navigator.clipboard.read();
        for (const ci of clipItems) {
          const imgType = ci.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await ci.getType(imgType);
            const file = new File([blob], `剪贴板截图.${imgType.split('/')[1] || 'png'}`, {
              type: imgType,
            });
            setSourceType('image');
            await handleImageFiles([file]);
            return;
          }
        }
      }
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        setError('剪贴板里暂时没有文字或图片');
        return;
      }
      if (/^https?:\/\/\S+$/i.test(text)) {
        setSourceType('url');
        setSourceUrl(text);
      } else {
        const urlInText = text.match(/https?:\/\/[^\s]+/i)?.[0];
        if (urlInText && text.length < 260) {
          setSourceType('url');
          setSourceUrl(urlInText);
          setRawContent(text);
        } else {
          setSourceType('text');
          setRawContent((prev) => (prev ? `${prev}\n\n${text}` : text));
        }
      }
    } catch {
      setError('浏览器限制读取剪贴板，请直接长按输入框粘贴，或 Ctrl+V 粘贴截图。');
    }
  };

  const handlePasteEvent = (e: React.ClipboardEvent) => {
    const pastedFiles = Array.from(e.clipboardData.files || []).filter((f) =>
      f.type.startsWith('image/')
    );
    if (pastedFiles.length > 0) {
      e.preventDefault();
      setSourceType('image');
      void handleImageFiles(pastedFiles);
    }
  };

  const handleFetchUrlContent = async () => {
    if (!sourceUrl.trim()) {
      setError('请先输入网页链接');
      return;
    }
    setError('');
    setFetchingUrl(true);
    try {
      const res = await fetchWebPageText(sourceUrl);
      if (res.title && !title.trim()) setTitle(res.title);
      setRawContent(res.content);
    } catch (err) {
      setError(err instanceof Error ? err.message : '抓取失败');
    } finally {
      setFetchingUrl(false);
    }
  };

  const toggleRecording = async () => {
    setError('');
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      if (recordTimerRef.current) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recordChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(recordChunksRef.current, { type: mime });
        const ext = mime.includes('mp4') ? 'm4a' : 'webm';
        const file = new File([blob], `现场录音-${new Date().toLocaleTimeString('zh-CN').replace(/:/g, '-')}.${ext}`, {
          type: mime,
        });
        void handleAudioFile(file);
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecordSeconds(0);
      setRecording(true);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setError('未能开启麦克风权限，你也可以直接点击下方上传本地音频文件。');
    }
  };

  const buildPayload = (): { item: StudyItem; blobs: MediaBlobRecord[] } | null => {
    setError('');
    if (sourceType === 'text' && !rawContent.trim()) {
      setError('请粘贴一段文字或学习笔记');
      return null;
    }
    if (sourceType === 'url' && !sourceUrl.trim()) {
      setError('请输入网页链接（如 https://...）');
      return null;
    }
    if (sourceType === 'image' && images.length === 0) {
      setError('请至少拍照或选择一张图片');
      return null;
    }
    if ((sourceType === 'document' || sourceType === 'pdf') && !docFile && !rawContent.trim()) {
      setError('请上传一份学习文档（支持 PDF / Word / PPT / EPUB / MD / TXT 等）');
      return null;
    }
    if (sourceType === 'audio' && !audioFile) {
      setError('请上传音频文件或录制一段语音笔记');
      return null;
    }

    const now = Date.now();
    const itemId = uid('item');
    const blobs: MediaBlobRecord[] = [];
    const attachments: MediaAttachmentMeta[] = [];

    let finalSourceType: SourceType = sourceType;
    let mediaDataUrl: string | undefined;
    let mediaMimeType: string | undefined;
    let mediaFileName: string | undefined;

    if (sourceType === 'image') {
      mediaDataUrl = images[0]?.dataUrl;
      mediaMimeType = images[0]?.mimeType;
      mediaFileName = images.length > 1 ? `${images[0].name} 等 ${images.length} 张` : images[0]?.name;
      for (const img of images) {
        attachments.push({
          id: img.id,
          name: img.name,
          mimeType: img.mimeType,
          sizeBytes: img.sizeKB * 1024,
          previewDataUrl: img.dataUrl,
        });
      }
    } else if ((sourceType === 'document' || sourceType === 'pdf') && docFile) {
      finalSourceType = docFile.mimeType === 'application/pdf' ? 'pdf' : 'document';
      mediaMimeType = docFile.mimeType;
      mediaFileName = docFile.name;
      attachments.push({
        id: docFile.id,
        name: docFile.name,
        mimeType: docFile.mimeType,
        sizeBytes: docFile.sizeBytes,
        storedInBlobStore: true,
      });
      blobs.push({
        id: docFile.id,
        itemId,
        name: docFile.name,
        mimeType: docFile.mimeType,
        sizeBytes: docFile.sizeBytes,
        blob: docFile.blob,
        createdAt: now,
      });
    } else if (sourceType === 'audio' && audioFile) {
      mediaMimeType = audioFile.mimeType;
      mediaFileName = audioFile.name;
      attachments.push({
        id: audioFile.id,
        name: audioFile.name,
        mimeType: audioFile.mimeType,
        sizeBytes: audioFile.sizeBytes,
        storedInBlobStore: true,
      });
      blobs.push({
        id: audioFile.id,
        itemId,
        name: audioFile.name,
        mimeType: audioFile.mimeType,
        sizeBytes: audioFile.sizeBytes,
        blob: audioFile.blob,
        createdAt: now,
      });
    }

    const derivedTitle =
      title.trim() ||
      (sourceType === 'url'
        ? sourceUrl.replace(/^https?:\/\//, '').slice(0, 44)
        : rawContent.trim().split('\n')[0]?.slice(0, 38)) ||
      mediaFileName ||
      '未命名学习资料';

    const parsedTags = tagsText
      .split(/[,，\s#]+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 5);

    const item: StudyItem = {
      id: itemId,
      title: derivedTitle,
      sourceType: finalSourceType,
      sourceUrl: sourceType === 'url' ? sourceUrl.trim() : undefined,
      rawContent: rawContent.trim(),
      mediaDataUrl,
      mediaMimeType,
      mediaFileName,
      attachments: attachments.length ? attachments : undefined,
      tags: parsedTags.length ? parsedTags : ['待整理'],
      status: 'inbox',
      starred: false,
      createdAt: now,
      updatedAt: now,
    };

    return { item, blobs };
  };

  const handleSubmit = async (runAiNow: boolean) => {
    const built = buildPayload();
    if (!built) return;
    setSubmitting(true);
    try {
      await onSave(built.item, built.blobs, runAiNow ? selectedTemplateId : undefined);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      onPaste={handlePasteEvent}
      role="dialog"
      aria-modal="true"
      aria-label="快速收集学习资料"
    >
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">快速收集资料</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="secondary-btn"
              style={{ minHeight: 32, padding: '0 10px', fontSize: 12 }}
              onClick={handleSmartClipboardImport}
              title="自动识别剪贴板里的文字、链接或截图"
            >
              <ClipboardPaste size={13} />
              <span>粘贴剪贴板</span>
            </button>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          {shareBanner && <div className="notice-banner success">{shareBanner}</div>}

          {/* 5-Format Source Switcher */}
          <div className="source-type-tabs is-five" role="tablist">
            {(
              [
                ['text', '文字', Type],
                ['url', '链接', Globe],
                ['image', '多图', Camera],
                ['document', '文档', FileText],
                ['audio', '音频', Mic],
              ] as const
            ).map(([type, label, Icon]) => (
              <button
                key={type}
                type="button"
                role="tab"
                aria-selected={sourceType === type}
                className={`source-type-btn ${sourceType === type ? 'active' : ''}`}
                onClick={() => {
                  setSourceType(type);
                  setError('');
                }}
              >
                <Icon size={14} />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="capture-title">
              标题（选填，留空自动提取）
            </label>
            <input
              id="capture-title"
              type="text"
              className="text-input"
              placeholder="例如：微积分中值定理 / 市场营销第 4 章课件"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          {sourceType === 'url' && (
            <div className="field-group">
              <label className="field-label" htmlFor="capture-url">
                网页 / 文章链接
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  id="capture-url"
                  type="url"
                  className="text-input"
                  style={{ flex: 1 }}
                  placeholder="https://example.com/article"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                />
                <button
                  type="button"
                  className="secondary-btn"
                  style={{ flexShrink: 0 }}
                  disabled={fetchingUrl || !sourceUrl.trim()}
                  onClick={handleFetchUrlContent}
                >
                  {fetchingUrl ? <Loader2 size={14} className="spin" /> : <DownloadCloud size={14} />}
                  <span>提取正文</span>
                </button>
              </div>
            </div>
          )}

          {sourceType === 'image' && (
            <div className="field-group">
              <label className="field-label">
                拍照或批量选图（支持最多 {MAX_IMAGES_PER_ITEM} 张，单张最高 {MAX_UPLOAD_MB} MB）
              </label>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  void handleImageFiles(files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                className="upload-dropzone"
                onClick={() => imageInputRef.current?.click()}
                disabled={Boolean(processingMsg)}
              >
                {processingMsg ? <Loader2 size={22} className="spin" /> : <Camera size={22} />}
                <span style={{ fontSize: 14, fontWeight: 600 }}>
                  {images.length > 0
                    ? `已添加 ${images.length} 张 · 点击继续追加图片`
                    : '点击拍照、多选相册截图，或直接粘贴截图'}
                </span>
                <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                  {processingMsg || '端侧高清压缩至 2048px，密集公式依然清晰锐利'}
                </span>
              </button>

              {images.length > 0 && (
                <div className="thumb-strip">
                  {images.map((img) => (
                    <div key={img.id} className="thumb-item">
                      <img src={img.dataUrl} alt={img.name} />
                      <button
                        type="button"
                        className="thumb-remove"
                        aria-label={`移除 ${img.name}`}
                        onClick={() => setImages((prev) => prev.filter((x) => x.id !== img.id))}
                      >
                        <Trash2 size={12} />
                      </button>
                      <span className="thumb-size">{img.sizeKB}KB</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {sourceType === 'document' && (
            <div className="field-group">
              <label className="field-label">
                上传学习文档（单文件最高 {MAX_UPLOAD_MB} MB）
              </label>
              <input
                ref={docInputRef}
                type="file"
                accept=".pdf,.docx,.pptx,.epub,.md,.markdown,.txt,.html,.htm,.csv,.json,.tex,.py,.js,.ts,.tsx,.java,.c,.cpp,.go,.rs,application/pdf"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleDocumentFile(file);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                className="upload-dropzone"
                onClick={() => docInputRef.current?.click()}
                disabled={Boolean(processingMsg)}
              >
                {processingMsg ? <Loader2 size={22} className="spin" /> : <Upload size={22} />}
                <span style={{ fontSize: 14, fontWeight: 600 }}>
                  {docFile ? docFile.name : '选择 PDF / Word / PPT 课件 / EPUB / MD / 代码'}
                </span>
                <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                  {processingMsg ||
                    docFile?.summaryInfo ||
                    'PDF 最高解析 120 页；支持 .docx / .pptx / .epub / .md / .txt / 源码，原件存入本地大附件库'}
                </span>
              </button>
            </div>
          )}

          {sourceType === 'audio' && (
            <div className="field-group">
              <label className="field-label">
                上传课堂录音 / 播客，或现场录音（最高 {MAX_UPLOAD_MB} MB）
              </label>
              <input
                ref={audioInputRef}
                type="file"
                accept="audio/*,.mp3,.m4a,.wav,.ogg,.webm,.aac"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleAudioFile(file);
                  e.target.value = '';
                }}
              />
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className={recording ? 'primary-btn' : 'secondary-btn'}
                  style={{ flex: 1 }}
                  onClick={toggleRecording}
                >
                  {recording ? <Square size={14} /> : <Mic size={15} />}
                  <span>
                    {recording ? `停止录音（${recordSeconds}s）` : '现场麦克风录音'}
                  </span>
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  style={{ flex: 1 }}
                  onClick={() => audioInputRef.current?.click()}
                >
                  <Upload size={15} />
                  <span>上传本地音频</span>
                </button>
              </div>
              {audioFile && (
                <div className="audio-preview-box">
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{audioFile.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{audioFile.summaryInfo}</div>
                  {audioFile.previewUrl && (
                    <audio controls src={audioFile.previewUrl} style={{ width: '100%', marginTop: 6 }} />
                  )}
                </div>
              )}
            </div>
          )}

          <div className="field-group">
            <label className="field-label" htmlFor="capture-content">
              {sourceType === 'text'
                ? '学习内容 / 摘录（支持直接输入 LaTeX 公式）'
                : '正文 / 自动提取的文本或补充说明（选填）'}
            </label>
            <textarea
              id="capture-content"
              className="text-area"
              placeholder={
                sourceType === 'text'
                  ? '粘贴文章片段、课堂笔记、论文摘要或灵感…'
                  : '上传文档后会自动填充提取出的文字；也可补充你最想弄懂的问题…'
              }
              value={rawContent}
              onChange={(e) => setRawContent(e.target.value)}
            />
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="capture-tags">
              标签（选填，用空格或逗号分隔）
            </label>
            <input
              id="capture-tags"
              type="text"
              className="text-input"
              placeholder="例如：高数 课件 期末重点"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
            />
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="capture-tpl">
              保存后立即按此模板整理
            </label>
            <select
              id="capture-tpl"
              className="select-input"
              value={selectedTemplateId}
              onChange={(e) => setSelectedTemplateId(e.target.value)}
            >
              {templates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name} — {tpl.description.slice(0, 22)}
                </option>
              ))}
            </select>
          </div>

          {error && <div className="notice-banner error">{error}</div>}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="secondary-btn"
            disabled={submitting || Boolean(processingMsg)}
            onClick={() => handleSubmit(false)}
          >
            先存收集箱
          </button>
          <button
            type="button"
            className="primary-btn"
            disabled={submitting || Boolean(processingMsg)}
            onClick={() => handleSubmit(true)}
          >
            {submitting ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />}
            <span>保存并整理</span>
          </button>
        </div>
      </div>
    </div>
  );
}
