'use client';

import { useEffect, useRef, useState } from 'react';
import type { DepartmentOption } from '@/lib/types';
import { Icon } from './icons';

export function ValidationAlertModal({
  open,
  title,
  message,
  detail,
  tone = 'warning',
  confirmLabel = 'OK',
  onClose,
}: {
  open: boolean;
  title: string;
  message: string;
  detail?: string | null;
  tone?: 'warning' | 'danger' | 'info';
  confirmLabel?: string;
  onClose: () => void;
}) {
  const okButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    okButtonRef.current?.focus();
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop modal-backdrop-top"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="validation-alert-title"
      aria-describedby="validation-alert-desc"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="card modal-card" style={{ maxWidth: 460 }}>
        <div className="modal-header" style={{ marginBottom: 14 }}>
          <div className="alert-modal-head">
            <span className={`alert-modal-icon is-${tone}`} aria-hidden="true">
              <Icon name={tone === 'info' ? 'shield' : 'alert'} size={18} />
            </span>
            <div>
              <h2 className="panel-title" id="validation-alert-title">
                {title}
              </h2>
              <p className="panel-copy" style={{ marginTop: 2 }}>
                Action could not be completed
              </p>
            </div>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Close alert"
            onClick={onClose}
          >
            <Icon name="x" size={18} />
          </button>
        </div>

        <div className="alert-modal-body" id="validation-alert-desc">
          <p>{message}</p>
          {detail ? <p className="alert-modal-detail">{detail}</p> : null}
        </div>

        <div className="modal-footer-actions" style={{ justifyContent: 'flex-end', marginTop: 20 }}>
          <button
            ref={okButtonRef}
            type="button"
            className="primary-button"
            onClick={onClose}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function RoleReassignConfirmModal({
  open,
  title,
  description,
  currentHolderName,
  currentHolderStaffId,
  currentRoleLabel,
  demotedRoleLabel = 'Regular Lecturer',
  newAssigneeName,
  newAssigneeStaffId,
  newRoleLabel,
  consequenceNote,
  requiresFallbackDepartment = false,
  departments = [],
  fallbackDepartmentId = '',
  onFallbackDepartmentChange,
  busy = false,
  confirmLabel = 'Confirm & continue',
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  currentHolderName: string;
  currentHolderStaffId?: string | null;
  currentRoleLabel: string;
  demotedRoleLabel?: string;
  newAssigneeName: string;
  newAssigneeStaffId?: string | null;
  newRoleLabel: string;
  consequenceNote?: string;
  requiresFallbackDepartment?: boolean;
  departments?: DepartmentOption[];
  fallbackDepartmentId?: string;
  onFallbackDepartmentChange?: (deptId: string) => void;
  busy?: boolean;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setLocalError(null);
    }
  }, [open, fallbackDepartmentId]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  function handleConfirmClick() {
    if (requiresFallbackDepartment && !fallbackDepartmentId.trim()) {
      setLocalError(
        `Select a department for ${currentHolderName} before demoting them to regular Lecturer.`
      );
      return;
    }
    setLocalError(null);
    onConfirm();
  }

  return (
    <div
      className="modal-backdrop modal-backdrop-top"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="reassign-confirm-title"
      aria-describedby="reassign-confirm-desc"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <div className="card modal-card" style={{ maxWidth: 520 }}>
        <div className="modal-header">
          <div className="alert-modal-head">
            <span className="alert-modal-icon is-warning" aria-hidden="true">
              <Icon name="shield" size={18} />
            </span>
            <div>
              <h2 className="panel-title" id="reassign-confirm-title">
                {title}
              </h2>
              <p className="panel-copy" id="reassign-confirm-desc">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Cancel role reassignment"
            disabled={busy}
            onClick={onCancel}
          >
            <Icon name="x" size={18} />
          </button>
        </div>

        <div className="form-group-stack">
          <div className="reassign-swap-summary" role="region" aria-label="Role transition summary">
            <div className="reassign-swap-row">
              <div className="reassign-swap-col">
                <span className="reassign-swap-kicker">Current holder (will step down)</span>
                <strong>{currentHolderName}</strong>
                <span className="reassign-swap-meta tabular-nums">
                  {currentHolderStaffId ? `${currentHolderStaffId} · ` : ''}
                  {currentRoleLabel} → {demotedRoleLabel}
                </span>
              </div>
            </div>

            <div className="reassign-swap-divider" aria-hidden="true" />

            <div className="reassign-swap-row">
              <div className="reassign-swap-col">
                <span className="reassign-swap-kicker is-new">New assignee</span>
                <strong>{newAssigneeName}</strong>
                <span className="reassign-swap-meta tabular-nums">
                  {newAssigneeStaffId ? `${newAssigneeStaffId} · ` : ''}
                  Assigned to {newRoleLabel}
                </span>
              </div>
            </div>
          </div>

          <p className="reassign-consequence-text">
            {consequenceNote ||
              `Continuing will remove the ${currentRoleLabel} role from ${currentHolderName} and return them to ${demotedRoleLabel} unless reversed later.`}
          </p>

          {requiresFallbackDepartment ? (
            <div className="field">
              <div className="field-header">
                <label htmlFor="fallback-dean-department">
                  Fallback department for {currentHolderName}
                </label>
                <span className="field-hint">Required for Lecturer access</span>
              </div>
              <select
                id="fallback-dean-department"
                value={fallbackDepartmentId}
                disabled={busy}
                onChange={(e) => onFallbackDepartmentChange?.(e.target.value)}
              >
                <option value="">Select department for displaced Dean…</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {localError ? (
            <div className="notice error" role="alert" style={{ marginTop: 0 }}>
              <Icon name="alert" size={16} />
              <span>{localError}</span>
            </div>
          ) : null}
        </div>

        <div className="modal-footer-actions" style={{ marginTop: 22 }}>
          <button
            type="button"
            className="ghost-button"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="primary-button"
            disabled={busy}
            onClick={handleConfirmClick}
          >
            <Icon name="checkCircle" size={15} />
            <span>{busy ? 'Applying update…' : confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
