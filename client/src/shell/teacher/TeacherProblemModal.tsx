import { useRef, useEffect, useState, useMemo } from 'react';
import type { ProblemSummary, TeacherClassItem } from './types';
import { IconLayers, IconCheck, IconZap, IconCode, IconShield, IconAlertCircle } from './icons';

interface Props {
  isOpen: boolean;
  token: string;
  currentSessionId: string;
  currentSessionStatus?: string;
  currentProblemKey?: string;
  onClose: () => void;
  onAssignProblem: (problemKey: string) => Promise<void>;
  onLaunchNewRoom: (opts: { problemKey: string; classId?: string; timeLimitMinutes: number }) => Promise<void>;
}

type CategoryFilter = 'all' | 'backend' | 'frontend' | 'security_vulnerability' | 'logic_bug' | 'misconfiguration';

const CATEGORY_LABELS: Record<string, string> = {
  logic_bug: 'Logic Bug',
  security_vulnerability: 'Security',
  misconfiguration: 'Misconfig',
};

export function TeacherProblemModal({
  isOpen,
  token,
  currentSessionId,
  currentSessionStatus = 'active',
  currentProblemKey,
  onClose,
  onAssignProblem,
  onLaunchNewRoom,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [problems, setProblems] = useState<ProblemSummary[]>([]);
  const [classes, setClasses] = useState<TeacherClassItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [selectedKey, setSelectedKey] = useState<string>(currentProblemKey || '');
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [timeLimitMinutes, setTimeLimitMinutes] = useState<number>(45);
  const [submittingMode, setSubmittingMode] = useState<'assign' | 'launch' | null>(null);

  const canAssignToCurrent =
    currentSessionStatus !== 'ended' &&
    currentSessionStatus !== 'torn_down' &&
    currentSessionStatus !== 'debriefed';

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen) {
      if (currentProblemKey) setSelectedKey(currentProblemKey);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen, currentProblemKey]);

  useEffect(() => {
    if (!isOpen || !token) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    Promise.all([
      fetch('/api/teacher/problems', { headers: { Authorization: `Bearer ${token}` } }).then(async (r) => {
        if (!r.ok) throw new Error(await r.text());
        return r.json();
      }),
      fetch('/api/teacher/sessions', { headers: { Authorization: `Bearer ${token}` } })
        .then((r) => (r.ok ? r.json() : { classes: [] }))
        .catch(() => ({ classes: [] })),
    ])
      .then(([probJson, sessJson]) => {
        if (cancelled) return;
        const list: ProblemSummary[] = probJson.problems || [];
        setProblems(list);
        const clsList: TeacherClassItem[] = sessJson.classes || [];
        setClasses(clsList);
        if (clsList.length > 0 && !selectedClassId) {
          setSelectedClassId(clsList[0].id);
        }
        if (list.length > 0) {
          setSelectedKey((prev) =>
            prev && list.some((p) => p.key === prev)
              ? prev
              : currentProblemKey && list.some((p) => p.key === currentProblemKey)
              ? currentProblemKey
              : list[0].key,
          );
        }
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err?.message || 'Failed to load problem catalog');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, token, currentProblemKey]);

  const filteredProblems = useMemo(() => {
    return problems.filter((p) => {
      if (filter === 'all') return true;
      if (filter === 'backend' || filter === 'frontend') return p.department === filter;
      return p.category === filter;
    });
  }, [problems, filter]);

  const selectedProblem = problems.find((p) => p.key === selectedKey) || null;

  const handleAssign = async () => {
    if (!selectedKey || submittingMode || !canAssignToCurrent) return;
    setSubmittingMode('assign');
    setLoadError(null);
    try {
      await onAssignProblem(selectedKey);
      onClose();
    } catch (err: any) {
      setLoadError(err?.message || 'Failed to assign problem');
    } finally {
      setSubmittingMode(null);
    }
  };

  const handleLaunch = async () => {
    if (!selectedKey || submittingMode) return;
    setSubmittingMode('launch');
    setLoadError(null);
    try {
      await onLaunchNewRoom({
        problemKey: selectedKey,
        classId: selectedClassId || undefined,
        timeLimitMinutes,
      });
      onClose();
    } catch (err: any) {
      setLoadError(err?.message || 'Failed to launch new room');
    } finally {
      setSubmittingMode(null);
    }
  };

  if (!isOpen) return null;

  return (
    <dialog
      ref={dialogRef}
      className="tc-modal tc-modal--wide"
      onClick={(e) => {
        if (e.target === dialogRef.current && !submittingMode) onClose();
      }}
      onCancel={(e) => {
        if (submittingMode) e.preventDefault();
        else onClose();
      }}
      aria-labelledby="problem-modal-title"
    >
      <div className="tc-modal-header">
        <h3 id="problem-modal-title" className="tc-modal-title">
          <div className="tc-modal-title-icon">
            <IconLayers size={16} color="var(--tc-cyan)" />
          </div>
          <div>
            <span>Choose Incident Problem</span>
            <div className="tc-modal-subtitle">
              Assign a new scenario to room <code>{currentSessionId}</code> or launch a fresh room with a new join code
            </div>
          </div>
        </h3>
        <button
          type="button"
          className="tc-modal-close-btn"
          onClick={onClose}
          disabled={!!submittingMode}
          aria-label="Close problem selector"
        >
          ✕
        </button>
      </div>

      {/* Filter Pills */}
      <div className="tc-problem-filters" role="tablist" aria-label="Filter problems">
        {(
          [
            ['all', `All (${problems.length})`],
            ['backend', 'Backend'],
            ['frontend', 'Frontend'],
            ['security_vulnerability', 'Security'],
            ['logic_bug', 'Logic Bug'],
            ['misconfiguration', 'Misconfig'],
          ] as [CategoryFilter, string][]
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            role="tab"
            aria-selected={filter === val}
            className={`tc-filter-pill ${filter === val ? 'tc-filter-pill--active' : ''}`}
            onClick={() => setFilter(val)}
          >
            {label}
          </button>
        ))}
      </div>

      {loadError && (
        <div className="tc-inline-error" role="alert">
          <IconAlertCircle size={14} />
          <span>{loadError}</span>
        </div>
      )}

      {/* Catalog Grid */}
      <div className="tc-problem-grid">
        {loading ? (
          <div className="tc-problem-loading">Loading runnable problem catalog…</div>
        ) : filteredProblems.length === 0 ? (
          <div className="tc-problem-loading">No problems match this filter.</div>
        ) : (
          filteredProblems.map((prob) => {
            const isSelected = prob.key === selectedKey;
            const isCurrent = prob.key === currentProblemKey;
            return (
              <button
                key={prob.key}
                type="button"
                className={[
                  'tc-problem-card',
                  isSelected ? 'tc-problem-card--selected' : '',
                  isCurrent ? 'tc-problem-card--current' : '',
                ].join(' ')}
                onClick={() => setSelectedKey(prob.key)}
              >
                <div className="tc-problem-card-top">
                  <div className="tc-problem-badges">
                    <span className={`tc-chip tc-chip--${prob.department}`}>
                      {prob.department.toUpperCase()}
                    </span>
                    <span className={`tc-chip tc-chip--diff-${prob.difficulty}`}>
                      {prob.difficulty.toUpperCase()}
                    </span>
                    <span className="tc-chip tc-chip--neutral">
                      {prob.category === 'security_vulnerability' && <IconShield size={10} />}
                      {CATEGORY_LABELS[prob.category] || prob.category}
                    </span>
                  </div>
                  {isCurrent && <span className="tc-problem-active-tag">ACTIVE</span>}
                </div>

                <div className="tc-problem-card-title">{prob.title}</div>
                <p className="tc-problem-card-brief">{prob.briefing}</p>

                <div className="tc-problem-card-meta">
                  <span className="tc-problem-file-chip">
                    <IconCode size={11} />
                    {prob.targetFile}
                  </span>
                  <span>{prob.fileCount} files · {prob.checks.length} checks</span>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Selected Problem Preview & Launch Settings */}
      {selectedProblem && (
        <div className="tc-problem-config-bar">
          <div className="tc-problem-goal-box">
            <strong>Goal:</strong> {selectedProblem.goal}
          </div>
          <div className="tc-problem-launch-opts">
            {classes.length > 0 && (
              <label className="tc-opt-field">
                <span>Class</span>
                <select
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="tc-select"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="tc-opt-field">
              <span>Time Limit</span>
              <select
                value={timeLimitMinutes}
                onChange={(e) => setTimeLimitMinutes(Number(e.target.value))}
                className="tc-select"
              >
                {[15, 30, 45, 60, 90, 120].map((m) => (
                  <option key={m} value={m}>
                    {m} min
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      )}

      {/* Action Footer */}
      <div className="tc-problem-footer">
        <span className="tc-problem-warning">
          {canAssignToCurrent
            ? `Assigning to ${currentSessionId} resets team checks & replaces sandbox files live.`
            : `Room ${currentSessionId} is concluded — launch a new room to run this problem.`}
        </span>
        <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
          <button
            type="button"
            className="tc-btn"
            onClick={onClose}
            disabled={!!submittingMode}
          >
            Cancel
          </button>
          <button
            type="button"
            className="tc-btn tc-btn--secondary"
            onClick={handleLaunch}
            disabled={loading || !selectedKey || !!submittingMode}
          >
            <IconZap size={13} />
            <span>{submittingMode === 'launch' ? 'Creating Room…' : 'Launch New Room'}</span>
          </button>
          {canAssignToCurrent && (
            <button
              type="button"
              className="tc-btn tc-btn--primary"
              onClick={handleAssign}
              disabled={loading || !selectedKey || !!submittingMode}
              title={
                selectedKey === currentProblemKey
                  ? `Reset ${currentSessionId} sandbox and re-assign this problem`
                  : `Assign this problem to ${currentSessionId} and reset sandboxes`
              }
            >
              <IconCheck size={13} />
              <span>
                {submittingMode === 'assign'
                  ? 'Assigning…'
                  : selectedKey === currentProblemKey
                  ? `Reset ${currentSessionId}`
                  : `Assign to ${currentSessionId}`}
              </span>
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
