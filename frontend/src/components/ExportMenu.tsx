import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Database, Download, FileJson, FileSpreadsheet } from 'lucide-react';
import { api } from '../api/client';

export const ExportMenu: React.FC = () => {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const items = [
    {
      label: 'Full JSON Backup',
      desc: 'All trades, executions, messages & quotes',
      href: api.exportUrls.json,
      icon: FileJson,
    },
    {
      label: 'Trades CSV',
      desc: 'Real & Pseudo trades with computed metrics',
      href: api.exportUrls.tradesCsv,
      icon: FileSpreadsheet,
    },
    {
      label: 'Executions CSV',
      desc: 'Every ENTRY & EXIT partial fill + fees',
      href: api.exportUrls.executionsCsv,
      icon: Database,
    },
    {
      label: 'Messages CSV',
      desc: 'Market notes, trade updates & tags',
      href: api.exportUrls.messagesCsv,
      icon: FileSpreadsheet,
    },
  ];

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 transition-colors"
      >
        <Download className="w-3.5 h-3.5 text-zinc-400" />
        <span>Export</span>
        <ChevronDown className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-72 rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl p-1.5 z-40">
          <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Local Data Export
          </div>
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <a
                key={item.label}
                href={item.href}
                download
                onClick={() => setOpen(false)}
                className="flex items-start gap-2.5 px-2.5 py-2 rounded-lg hover:bg-zinc-800/80 transition-colors"
              >
                <Icon className="w-4 h-4 mt-0.5 shrink-0 text-zinc-400" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-zinc-100">{item.label}</div>
                  <div className="text-[11px] text-zinc-500 leading-tight mt-0.5">{item.desc}</div>
                </div>
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
};
