import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ExternalLink, FileText, FolderPlus, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../../store/AppContext';
import type { VaultDocument } from '../../types/sat';
import { deleteLocalPdf, getLocalPdfBlob, saveLocalPdf } from '../../lib/idb';
import { SPRING_UI, TAP_SCALE } from '../../lib/motion';
import { CyberPanel } from '../../components/ui/CyberPanel';
import { CyberButton } from '../../components/ui/CyberButton';

function extractDriveId(urlOrId: string): string | null {
  const trimmed = urlOrId.trim();
  const match = trimmed.match(/\/(?:d|folders)\/([a-zA-Z0-9_-]+)/);
  if (match) return match[1];
  if (/^[a-zA-Z0-9_-]{15,}$/.test(trimmed)) return trimmed;
  return null;
}

export function ArchiveReaderTab() {
  const {
    vaultDocs,
    state,
    saveVaultNote,
    addVaultDocument,
    deleteVaultDocument,
  } = useApp();

  const reducedMotion = useReducedMotion();
  const [selectedDocId, setSelectedDocId] = useState<string>(vaultDocs[0]?.id ?? '');
  const [localPdfUrl, setLocalPdfUrl] = useState<string | null>(null);
  const [showAddDrive, setShowAddDrive] = useState(false);
  const [driveTitle, setDriveTitle] = useState('');
  const [driveUrl, setDriveUrl] = useState('');
  const pdfInputRef = useRef<HTMLInputElement>(null);

  const selectedDoc = vaultDocs.find((d) => d.id === selectedDocId) ?? vaultDocs[0];

  // Load local IndexedDB PDF blob when a local doc is selected
  useEffect(() => {
    let activeUrl: string | null = null;
    let cancelled = false;
    setLocalPdfUrl(null);

    if (selectedDoc?.sourceType === 'LOCAL_IDB') {
      void getLocalPdfBlob(selectedDoc.id).then((blob) => {
        if (cancelled || !blob) return;
        activeUrl = URL.createObjectURL(blob);
        setLocalPdfUrl(activeUrl);
      });
    }

    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [selectedDoc?.id, selectedDoc?.sourceType]);

  const handleLocalPdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const id = `local-pdf-${Date.now()}`;
    await saveLocalPdf(id, file);
    const doc: VaultDocument = {
      id,
      title: file.name.replace(/\.pdf$/i, ''),
      subtitle: 'Local IndexedDB PDF Document',
      category: 'LOCAL_PDF',
      sourceType: 'LOCAL_IDB',
      fileSizeLabel: `${(file.size / (1024 * 1024)).toFixed(1)} MB PDF`,
      addedAt: new Date().toISOString(),
    };
    addVaultDocument(doc);
    setSelectedDocId(id);
  };

  const handleAddDriveLink = (e: React.FormEvent) => {
    e.preventDefault();
    const id = extractDriveId(driveUrl);
    if (!id || !driveTitle.trim()) return;

    const doc: VaultDocument = {
      id: `drive-${Date.now()}`,
      title: driveTitle.trim(),
      subtitle: 'User Google Drive Resource',
      category: 'THEORY',
      sourceType: 'GDRIVE',
      driveId: id,
      previewUrl: `https://drive.google.com/file/d/${id}/preview`,
      externalUrl: driveUrl.includes('http')
        ? driveUrl.trim()
        : `https://drive.google.com/file/d/${id}/view`,
      addedAt: new Date().toISOString(),
    };
    addVaultDocument(doc);
    setSelectedDocId(doc.id);
    setDriveTitle('');
    setDriveUrl('');
    setShowAddDrive(false);
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Document List */}
      <div className="min-w-0 space-y-3 lg:col-span-4">
        <CyberPanel
          accent="cyan"
          label={`RESOURCES (${vaultDocs.length})`}
          rightSlot={
            <div className="flex flex-wrap items-center gap-1.5">
              <CyberButton
                type="button"
                size="sm"
                variant="cyan"
                onClick={() => setShowAddDrive((s) => !s)}
                className="min-h-[44px] px-3 text-xs"
              >
                <Plus className="h-3.5 w-3.5" /> DRIVE
              </CyberButton>
              <CyberButton
                type="button"
                size="sm"
                variant="primary"
                onClick={() => pdfInputRef.current?.click()}
                className="min-h-[44px] px-3 text-xs"
              >
                <Plus className="h-3.5 w-3.5" /> PDF
              </CyberButton>
              <input
                ref={pdfInputRef}
                type="file"
                accept="application/pdf"
                className="hidden"
                onChange={(e) => void handleLocalPdfUpload(e)}
              />
            </div>
          }
        >
          {showAddDrive && (
            <form onSubmit={handleAddDriveLink} className="space-y-2.5 border-b border-white/10 p-3">
              <input
                required
                aria-label="Google Drive document title"
                value={driveTitle}
                onChange={(e) => setDriveTitle(e.target.value)}
                placeholder="Document title..."
                className="min-h-[44px] w-full rounded-xl border border-white/15 bg-[#05060C]/45 px-3 font-mono text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#00F0FF] focus:outline-none"
              />
              <input
                required
                aria-label="Google Drive link or ID"
                value={driveUrl}
                onChange={(e) => setDriveUrl(e.target.value)}
                placeholder="Paste Google Drive link or ID..."
                className="min-h-[44px] w-full rounded-xl border border-white/15 bg-[#05060C]/45 px-3 font-mono text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#00F0FF] focus:outline-none"
              />
              <CyberButton type="submit" size="md" variant="primary" className="min-h-[44px] w-full">
                <FolderPlus className="h-4 w-4" /> PIN DRIVE FILE
              </CyberButton>
            </form>
          )}

          <div className="max-h-[300px] space-y-2 overflow-y-auto p-3 lg:max-h-[560px]">
            {vaultDocs.map((doc) => {
              const active = selectedDoc?.id === doc.id;
              const isCustom = state.customVaultDocs.some((c) => c.id === doc.id);
              return (
                <div
                  key={doc.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border transition-colors ${
                    active
                      ? 'border-[#FCEE09]/60 bg-[#FCEE09]/12'
                      : 'spatial-subcard hover:bg-white/[0.08]'
                  }`}
                >
                  <motion.button
                    type="button"
                    whileTap={reducedMotion ? undefined : TAP_SCALE}
                    transition={SPRING_UI}
                    onClick={() => setSelectedDocId(doc.id)}
                    className="touch-manipulation min-h-[44px] min-w-0 flex-1 rounded-xl p-2.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs text-[#00F0FF]">
                      <FileText className="h-3.5 w-3.5 shrink-0" />
                      <span>{doc.category}</span>
                      {doc.fileSizeLabel && <span>• {doc.fileSizeLabel}</span>}
                    </div>
                    <div className="mt-0.5 truncate text-xs font-bold text-[#F8FAFC]">
                      {doc.title}
                    </div>
                    <div className="truncate text-xs text-[#CBD5E1]">{doc.subtitle}</div>
                  </motion.button>

                  {isCustom && (
                    <motion.button
                      type="button"
                      whileTap={reducedMotion ? undefined : TAP_SCALE}
                      transition={SPRING_UI}
                      aria-label={`Remove ${doc.title}`}
                      onClick={() => {
                        if (doc.sourceType === 'LOCAL_IDB') void deleteLocalPdf(doc.id);
                        deleteVaultDocument(doc.id);
                      }}
                      className="touch-manipulation mr-1.5 flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-[#CBD5E1] transition-colors hover:bg-[#FF003C]/15 hover:text-[#FF6B8B] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </motion.button>
                  )}
                </div>
              );
            })}
          </div>
        </CyberPanel>
      </div>

      {/* Split-Screen Document Viewer + Study Notes */}
      <div className="min-w-0 space-y-4 lg:col-span-8">
        {selectedDoc && (
          <>
            <CyberPanel
              accent="yellow"
              label={selectedDoc.title}
              rightSlot={
                selectedDoc.externalUrl && (
                  <motion.a
                    href={selectedDoc.externalUrl}
                    target="_blank"
                    rel="noreferrer"
                    whileTap={reducedMotion ? undefined : TAP_SCALE}
                    transition={SPRING_UI}
                    className="touch-manipulation inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#00F0FF]/50 bg-[#00F0FF]/12 px-3 font-mono text-xs font-semibold text-[#00F0FF] transition-colors hover:bg-[#00F0FF]/22 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                  >
                    OPEN IN DRIVE <ExternalLink className="h-3.5 w-3.5" />
                  </motion.a>
                )
              }
            >
              <div className="p-3">
                {selectedDoc.sourceType === 'LOCAL_IDB' ? (
                  localPdfUrl ? (
                    <iframe
                      title={selectedDoc.title}
                      src={localPdfUrl}
                      className="h-[360px] w-full rounded-xl border border-white/15 bg-white md:h-[420px] lg:h-[460px]"
                    />
                  ) : (
                    <div className="spatial-subcard rounded-xl p-8 text-center font-mono text-xs text-[#E2E8F0]">
                      Loading local PDF from IndexedDB...
                    </div>
                  )
                ) : selectedDoc.previewUrl ? (
                  <div className="space-y-2">
                    <iframe
                      title={selectedDoc.title}
                      src={selectedDoc.previewUrl}
                      className="h-[360px] w-full rounded-xl border border-white/15 bg-[#05060C]/45 md:h-[420px] lg:h-[460px]"
                    />
                    <p className="font-mono text-xs text-[#CBD5E1]">
                      Requires browser Google session for embedded Drive preview, or use{' '}
                      <span className="text-[#00F0FF]">OPEN IN DRIVE</span> /{' '}
                      <span className="text-[#FCEE09]">+ PDF</span>.
                    </p>
                  </div>
                ) : null}
              </div>
            </CyberPanel>

            <CyberPanel
              accent="green"
              label="STUDY NOTES // MARKDOWN"
              rightSlot={<span className="font-mono text-xs text-[#00FF9F]">AUTO-SAVED</span>}
            >
              <div className="p-3">
                <textarea
                  aria-label="Study notes for selected resource"
                  rows={6}
                  value={state.vaultNotes[selectedDoc.id] ?? ''}
                  onChange={(e) => saveVaultNote(selectedDoc.id, e.target.value)}
                  placeholder="Write SAT rules, chapter takeaways, or vocabulary notes..."
                  className="w-full resize-y rounded-xl border border-white/15 bg-[#05060C]/45 p-3 font-mono text-xs leading-relaxed text-[#E2E8F0] placeholder-[#94A3B8] focus:border-[#00FF9F] focus:outline-none"
                />
              </div>
            </CyberPanel>
          </>
        )}
      </div>
    </div>
  );
}
