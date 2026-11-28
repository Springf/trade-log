import React, { useRef, useState } from 'react';
import { ImagePlus, Loader2, X } from 'lucide-react';
import { api } from '../api/client';
import type { AttachmentOut } from '../types/api';
import { getAttachmentUrl } from '../utils/format';

interface ImageUploaderProps {
  attachments: AttachmentOut[];
  onAdd: (att: AttachmentOut) => void;
  onRemove: (id: number) => void;
  onPreview?: (att: AttachmentOut) => void;
  onError?: (msg: string) => void;
  compact?: boolean;
  tradeId?: number;
  messageId?: number;
}

export async function uploadImageFiles(
  files: FileList | File[],
  opts?: { trade_id?: number; message_id?: number },
): Promise<AttachmentOut[]> {
  const results: AttachmentOut[] = [];
  const arr = Array.from(files);
  for (const file of arr) {
    if (!file.type.startsWith('image/')) continue;
    const uploaded = await api.uploadAttachment(file, opts);
    results.push(uploaded);
  }
  return results;
}

export const ImageUploader: React.FC<ImageUploaderProps> = ({
  attachments,
  onAdd,
  onRemove,
  onPreview,
  onError,
  compact = false,
  tradeId,
  messageId,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const handleFiles = async (files: FileList | File[]) => {
    const valid = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (!valid.length) return;
    setUploading(true);
    try {
      const uploaded = await uploadImageFiles(valid, {
        trade_id: tradeId,
        message_id: messageId,
      });
      uploaded.forEach((a) => onAdd(a));
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Failed to upload image');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleRemove = async (id: number) => {
    onRemove(id);
    try {
      await api.deleteAttachment(id);
    } catch {
      // Attachment may already be detached or deleted; ignore cleanup error
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        if (e.dataTransfer.files?.length) {
          void handleFiles(e.dataTransfer.files);
        }
      }}
      className={`rounded-lg transition-colors ${
        dragActive ? 'ring-1 ring-zinc-400 bg-zinc-800/40' : ''
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void handleFiles(e.target.files);
          }
        }}
      />

      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-2">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="group relative w-20 h-16 rounded-lg overflow-hidden border border-zinc-800 bg-zinc-950"
            >
              <img
                src={getAttachmentUrl(att)}
                alt={att.original_name}
                onClick={() => onPreview?.(att)}
                className="w-full h-full object-cover cursor-pointer hover:opacity-90 transition-opacity"
              />
              <button
                type="button"
                onClick={() => void handleRemove(att.id)}
                className="absolute top-1 right-1 p-0.5 rounded-full bg-black/75 text-slate-200 hover:bg-rose-600 transition-colors opacity-85 group-hover:opacity-100"
                title="Remove image"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        disabled={uploading}
        onClick={() => inputRef.current?.click()}
        className={`inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-zinc-100 transition-colors ${
          compact ? 'px-2 py-1 text-xs' : 'px-2.5 py-1.5 text-xs font-medium'
        }`}
        title="Attach chart screenshot (or press Ctrl+V / drop image)"
      >
        {uploading ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-300" />
        ) : (
          <ImagePlus className="w-3.5 h-3.5 text-zinc-400" />
        )}
        <span>{uploading ? 'Uploading...' : compact ? 'Chart' : 'Attach Chart / Ctrl+V'}</span>
      </button>
    </div>
  );
};
