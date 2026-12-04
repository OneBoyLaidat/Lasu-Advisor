'use client';

import { useState } from 'react';
import { createWorker } from 'tesseract.js';
import { normalizeMatric } from '@/lib/identity';
import { createClient } from '@/lib/supabase/browser';
import { Icon } from './icons';

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function OcrUploader({ matricNo }: { matricNo: string }) {
  const [file, setFile] = useState<File | undefined>();
  const [text, setText] = useState('');
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState<'idle' | 'scanning' | 'submitting'>('idle');
  const [status, setStatus] = useState<{
    type: 'success' | 'error' | 'warning';
    text: string;
  } | null>(null);

  const normalizedTarget = matricNo ? normalizeMatric(matricNo) : '';
  const hasMatch =
    Boolean(normalizedTarget) &&
    Boolean(text) &&
    normalizeMatric(text).includes(normalizedTarget);

  const currentStep = text ? 3 : file ? 2 : 1;

  function selectFile(nextFile?: File) {
    if (!nextFile) return;
    setFile(nextFile);
    setText('');
    setStatus(null);
  }

  async function scan() {
    if (!file || busy !== 'idle') return;
    setBusy('scanning');
    setStatus({
      type: 'warning',
      text: 'Scanning document locally in your browser…',
    });

    const worker = await createWorker('eng');
    try {
      const { data } = await worker.recognize(file);
      setText(data.text);
      const matched =
        Boolean(normalizedTarget) &&
        normalizeMatric(data.text).includes(normalizedTarget);
      setStatus(
        matched
          ? {
              type: 'success',
              text: `Matriculation number ${normalizedTarget} verified. Review the extracted text and submit.`,
            }
          : {
              type: 'error',
              text: 'No matching matriculation number was detected; this document cannot be submitted.',
            }
      );
    } catch (err) {
      setStatus({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to scan this image. Try a clearer result slip.',
      });
    } finally {
      await worker.terminate();
      setBusy('idle');
    }
  }

  async function submit() {
    if (!hasMatch || busy !== 'idle') return;
    const supabase = createClient();
    setBusy('submitting');
    setStatus({
      type: 'warning',
      text: 'Saving verified result record…',
    });

    try {
      const { error } = await supabase.rpc('submit_ocr_result', {
        ocr_text: text,
        document_name: file?.name || 'result',
      });
      if (error) {
        setStatus({ type: 'error', text: error.message });
      } else {
        setStatus({
          type: 'success',
          text: 'Result verification saved to your academic record.',
        });
      }
    } finally {
      setBusy('idle');
    }
  }

  return (
    <section
      className="card panel"
      id="verification"
      aria-labelledby="ocr-heading"
    >
      <div className="panel-header">
        <div className="panel-title-wrap">
          <div className="panel-icon">
            <Icon name="scan" size={19} />
          </div>
          <div>
            <h2 className="panel-title" id="ocr-heading">
              Result OCR verification
            </h2>
            <p className="panel-copy">
              OCR checks only for your matriculation/registration number. Names
              are never compared.
            </p>
          </div>
        </div>
        {normalizedTarget ? (
          <span className="badge-chip mono" title="Expected matriculation number">
            <Icon name="hash" size={12} />
            {normalizedTarget}
          </span>
        ) : null}
      </div>

      <div className="ocr-steps" aria-label="Verification progress">
        <div className={`ocr-step ${currentStep >= 1 ? 'active' : ''}`}>
          <span className="ocr-step-num">1</span>
          <span>Select slip</span>
        </div>
        <div className={`ocr-step ${currentStep >= 2 ? 'active' : ''}`}>
          <span className="ocr-step-num">2</span>
          <span>Local OCR scan</span>
        </div>
        <div className={`ocr-step ${currentStep >= 3 ? 'active' : ''}`}>
          <span className="ocr-step-num">3</span>
          <span>Review &amp; submit</span>
        </div>
      </div>

      <div
        className={`upload-zone ${dragging ? 'is-dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          selectFile(e.dataTransfer.files?.[0]);
        }}
      >
        <div className="upload-zone-icon">
          <Icon name="upload" size={20} />
        </div>
        <div className="upload-zone-title">
          Drop your result slip image here, or click to browse
        </div>
        <div className="upload-zone-sub">
          Supports PNG, JPG, and WebP screenshots. Recognition runs locally in
          your browser.
        </div>
        <input
          type="file"
          accept="image/*"
          className="upload-file-input"
          aria-label="Upload academic result image"
          onChange={(e) => selectFile(e.target.files?.[0])}
        />
      </div>

      {file ? (
        <div className="file-chip">
          <div className="file-chip-info">
            <Icon name="fileText" size={16} />
            <strong>{file.name}</strong>
            <span>{formatBytes(file.size)}</span>
          </div>
          <button
            type="button"
            className="ghost-button"
            onClick={() => {
              setFile(undefined);
              setText('');
              setStatus(null);
            }}
          >
            Clear
          </button>
        </div>
      ) : null}

      <div className="card-actions">
        <button
          type="button"
          className="primary-button"
          disabled={!file || busy !== 'idle'}
          onClick={scan}
        >
          <Icon name="scan" size={16} />
          <span>{busy === 'scanning' ? 'Scanning…' : 'Scan document'}</span>
        </button>

        {text ? (
          <button
            type="button"
            className="secondary-button"
            disabled={!hasMatch || busy !== 'idle'}
            onClick={submit}
          >
            <Icon name="checkCircle" size={16} />
            <span>
              {busy === 'submitting'
                ? 'Submitting…'
                : 'Submit verified result'}
            </span>
          </button>
        ) : null}
      </div>

      {text ? (
        <div className="ocr-review">
          <div className="field">
            <div className="field-header">
              <label htmlFor="ocr-extracted-text">Extracted OCR text</label>
              <span className="field-hint">
                {hasMatch
                  ? `Matches ${normalizedTarget}`
                  : 'Matriculation number not matched'}
              </span>
            </div>
            <textarea
              id="ocr-extracted-text"
              className="ocr-textarea"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
        </div>
      ) : null}

      {status ? (
        <div
          className={`notice ${
            status.type === 'error'
              ? 'error'
              : status.type === 'warning'
                ? 'warning'
                : ''
          }`}
          role={status.type === 'error' ? 'alert' : 'status'}
        >
          <Icon
            name={
              status.type === 'error'
                ? 'alert'
                : status.type === 'warning'
                  ? 'spark'
                  : 'checkCircle'
            }
            size={16}
          />
          <span>{status.text}</span>
        </div>
      ) : null}
    </section>
  );
}
