import React, { useEffect } from 'react';
import { Download, ExternalLink, X } from 'lucide-react';
import type { AttachmentOut } from '../types/api';
import { getAttachmentUrl } from '../utils/format';

interface ImageLightboxProps {
  attachment: AttachmentOut | null;
  onClose: () => void;
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({ attachment, onClose }) => {
  useEffect(() => {
    if (!attachment) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [attachment, onClose]);

  if (!attachment) return null;

  const url = getAttachmentUrl(attachment);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex flex-col items-center justify-center p-4 sm:p-8"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl flex items-center justify-between mb-3 px-2"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-sm text-zinc-300 font-medium truncate pr-4">
          {attachment.original_name || 'Chart Attachment'}
        </div>
        <div className="flex items-center gap-2">
          <a
            href={url}
            download={attachment.original_name}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-xs font-medium border border-zinc-800 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Download
          </a>
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 text-xs font-medium border border-zinc-800 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open Raw
          </a>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 transition-colors"
            title="Close (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        className="max-w-6xl max-h-[82vh] flex items-center justify-center overflow-hidden rounded-xl border border-zinc-800 bg-[#09090b] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={url}
          alt={attachment.original_name}
          className="max-w-full max-h-[82vh] object-contain select-none"
        />
      </div>
    </div>
  );
};
