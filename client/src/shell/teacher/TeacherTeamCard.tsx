import { useState, useRef, useEffect } from 'react';
import {
  formatDepartmentLabel,
  formatSolveDuration,
  type DashboardTeam,
  type ProblemSummary,
} from './types';
import {
  IconCheck,
  IconTerminal,
  IconLightbulb,
  IconUsers,
  IconChevronRight,
  IconZap,
} from './icons';

interface Props {
  team: DashboardTeam;
  problem?: ProblemSummary;
  startedAt?: string | null;
  onSendHint: (teamId: string, contextLabel?: string) => void;
  isSimulatedDemo?: boolean;
}

export function TeacherTeamCard({
  team,
  problem,
  startedAt,
  onSendHint,
  isSimulatedDemo = false,
}: Props) {
  const [showRosterModal, setShowRosterModal] = useState(false);
  const [showLogOutput, setShowLogOutput] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (showRosterModal) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [showRosterModal]);

  const isResolved = team.outcomeState === 'resolved';
  const deptCode = (team.departmentCode || team.teamId || 'team').toLowerCase();
  const deptDisplayName = formatDepartmentLabel(deptCode);
  const deptAbbr = deptCode.slice(0, 2).toUpperCase();

  // Prioritize connected & seated students first in both pod view and roster modal
  const sortedRoster = [...(team.roster || [])].sort((a, b) => {
    const scoreA = a.connected ? (a.seated ? 2 : 1) : 0;
    const scoreB = b.connected ? (b.seated ? 2 : 1) : 0;
    if (scoreB !== scoreA) return scoreB - scoreA;
    return (a.displayName || '').localeCompare(b.displayName || '');
  });

  const connectedStudents = sortedRoster.filter((r) => r.connected);
  const seatedStudents = sortedRoster.filter((r) => r.seated);

  // Honest check counts derived strictly from real DB telemetry
  const diagTotal = isSimulatedDemo ? 1 : Math.max(1, team.diagnosticChecksTotal ?? 1);
  const fullTotal = isSimulatedDemo ? 1 : Math.max(1, team.fullFixChecksTotal ?? 1);
  const diagPassed = isSimulatedDemo ? 1 : Math.min(diagTotal, team.diagnosticChecksPassed || 0);
  const fullPassed = isSimulatedDemo ? 1 : Math.min(fullTotal, team.fullFixChecksPassed || 0);
  const totalChecks = diagTotal + fullTotal;
  const passedChecks = diagPassed + fullPassed;
  const pct = totalChecks > 0 ? Math.round((passedChecks / totalChecks) * 100) : 0;

  const hasDiagPass = diagPassed >= 1;
  const hasFullPass = fullPassed >= fullTotal;

  const teamProblem = team.problem || problem;
  const targetFile = teamProblem?.targetFile || 'src/index.js';
  const serviceLabel = teamProblem?.serviceLabel || 'sandbox-service';
  const diagMeta = teamProblem?.checks.find((c) => c.checkType === 'diagnostic');
  const fullMeta = teamProblem?.checks.find((c) => c.checkType === 'full_fix');

  const nameCounts = new Map<string, number>();
  for (const r of sortedRoster) {
    const key = (r.displayName || '').trim().toLowerCase();
    nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
  }
  const formatRosterName = (displayName: string, id: string) => {
    const key = (displayName || '').trim().toLowerCase();
    return (nameCounts.get(key) || 0) > 1
      ? `${displayName} #${id.slice(0, 4)}`
      : displayName;
  };

  const solveDuration = isResolved
    ? formatSolveDuration(startedAt, team.firstPassAt)
    : null;

  const simulatedStudents = [
    {
      deskId: 'Desk 01',
      name: 'Maya Lin',
      initials: 'ML',
      status: `Editing ${targetFile}`,
      active: true,
      seated: true,
      color: 'var(--tc-mint)',
    },
    {
      deskId: 'Desk 02',
      name: 'Alex Rivera',
      initials: 'AR',
      status: `Ran ${diagMeta?.checkKey || 'diagnostic'} (Pass)`,
      active: true,
      seated: true,
      color: 'var(--tc-cyan)',
    },
    {
      deskId: 'Desk 03',
      name: 'Chen Wei',
      initials: 'CW',
      status: 'Inspecting assertion output',
      active: true,
      seated: true,
      color: 'var(--tc-amber)',
    },
    {
      deskId: 'Desk 04',
      name: 'Sarah Connor',
      initials: 'SC',
      status: 'Ready to verify fix',
      active: true,
      seated: true,
      color: 'var(--tc-purple)',
    },
  ];

  // Track already assigned students so the same student never appears in two desks
  const usedIds = new Set<string>();
  const deskSlots = [1, 2, 3, 4].map((slotNum) => {
    const deskLabel = `Desk 0${slotNum}`;
    if (isSimulatedDemo) {
      return simulatedStudents[slotNum - 1];
    }

    const byDesk = sortedRoster.find(
      (r) =>
        !usedIds.has(r.rosterEntryId) &&
        (r.deskId === `desk-${slotNum}` || r.deskId === `desk-0${slotNum}`),
    );
    const studentAtDesk =
      byDesk || sortedRoster.find((r) => !usedIds.has(r.rosterEntryId));

    if (!studentAtDesk) {
      return {
        deskId: deskLabel,
        name: 'Available Desk',
        initials: '--',
        status: 'Ready for check-in',
        active: false,
        seated: false,
        color: 'var(--tc-text-muted)',
      };
    }

    usedIds.add(studentAtDesk.rosterEntryId);
    const initials = studentAtDesk.displayName
      ? studentAtDesk.displayName
          .split(/\s+/)
          .filter(Boolean)
          .map((n) => n[0])
          .join('')
          .toUpperCase()
          .slice(0, 2)
      : 'ST';

    let statusText = 'Enrolled · Offline';
    if (studentAtDesk.connected) {
      statusText = studentAtDesk.seated
        ? 'Seated · Editing workstation'
        : 'Online · Roaming in sector';
    }

    return {
      deskId: deskLabel,
      name: formatRosterName(studentAtDesk.displayName, studentAtDesk.rosterEntryId),
      initials,
      status: statusText,
      active: studentAtDesk.connected,
      seated: studentAtDesk.seated,
      color: studentAtDesk.connected
        ? studentAtDesk.seated
          ? 'var(--tc-mint)'
          : 'var(--tc-cyan)'
        : 'var(--tc-text-muted)',
    };
  });

  return (
    <article
      className={`tc-team-card ${isResolved ? 'tc-team-card--resolved' : ''}`}
      aria-label={`${deptDisplayName} Team Status Card`}
    >
      {/* 1. Sector Card Header */}
      <div className="tc-team-card-header">
        <div className="tc-team-identity">
          <div className="tc-team-avatar">{deptAbbr}</div>
          <div style={{ minWidth: 0 }}>
            <div className="tc-team-title-row">
              <h3 className="tc-team-title">{deptDisplayName}</h3>
              <span className="tc-team-target-tag">{targetFile}</span>
            </div>
            <span className="tc-team-subtitle">
              Team #{team.teamId.slice(0, 8)} · {serviceLabel}
            </span>
          </div>
        </div>

        <div className="tc-team-badges">
          {isResolved && solveDuration && (
            <span className="tc-status-badge tc-status-badge--resolved">
              <IconZap size={11} />
              <span>{solveDuration}</span>
            </span>
          )}
          <span
            className={`tc-status-badge ${
              isResolved ? 'tc-status-badge--resolved' : 'tc-status-badge--progress'
            }`}
          >
            {isResolved ? (
              <>
                <IconCheck size={11} strokeWidth={2.5} />
                <span>RESOLVED</span>
              </>
            ) : (
              <>
                <span
                  className="tc-pulse-beacon"
                  style={{
                    background: 'var(--tc-amber)',
                  }}
                />
                <span>IN PROGRESS</span>
              </>
            )}
          </span>
        </div>
      </div>

      {/* 2. Diagnostic & Verification Checks */}
      <div className="tc-test-section">
        <div className="tc-test-section-header">
          <span className="tc-test-section-title">Verification Telemetry</span>
          <span className="tc-test-ratio">
            {passedChecks} of {totalChecks} Passing ({pct}%)
          </span>
        </div>

        <div className="tc-test-rows">
          <div className="tc-test-row">
            <div className="tc-test-row-left">
              <span className="tc-test-code">{diagMeta?.checkKey || 'diagnostic'}</span>
              <span className="tc-test-desc">
                {diagMeta?.description || 'Diagnostic boundary check'}
              </span>
            </div>
            <span className={`tc-test-badge ${hasDiagPass ? 'tc-test-badge--pass' : 'tc-test-badge--pending'}`}>
              {hasDiagPass ? (
                <>
                  <IconCheck size={11} strokeWidth={2.5} />
                  <span>PASS</span>
                </>
              ) : (
                <span>PENDING</span>
              )}
            </span>
          </div>

          <div className="tc-test-row">
            <div className="tc-test-row-left">
              <span className="tc-test-code">{fullMeta?.checkKey || 'full_fix'}</span>
              <span className="tc-test-desc">
                {fullMeta?.description || 'Full regression verification check'}
              </span>
            </div>
            <span className={`tc-test-badge ${hasFullPass ? 'tc-test-badge--pass' : 'tc-test-badge--pending'}`}>
              {hasFullPass ? (
                <>
                  <IconCheck size={11} strokeWidth={2.5} />
                  <span>PASS</span>
                </>
              ) : (
                <span>PENDING</span>
              )}
            </span>
          </div>
        </div>
      </div>

      {/* 3. 4-Desk Tactical Pod */}
      <div className="tc-roster-section">
        <div className="tc-roster-header">
          <span className="tc-roster-title">
            4-Desk Pod (
            {isSimulatedDemo
              ? '4/4 Seated'
              : `${connectedStudents.length} Online · ${seatedStudents.length} Seated`}
            )
          </span>
          <span className="tc-team-id-label">
            Team ID: {team.teamId.slice(0, 8).toUpperCase()}
          </span>
        </div>

        <div className="tc-student-list">
          {deskSlots.map((slot, idx) => (
            <div
              key={`${team.teamId}-${slot.deskId}-${idx}`}
              className={`tc-student-item ${slot.active ? 'tc-student-item--active' : ''}`}
            >
              <div
                className={`tc-student-initials ${slot.active ? 'tc-student-initials--active' : ''}`}
                style={{ color: slot.color, borderColor: slot.color }}
              >
                {slot.initials}
              </div>
              <div className="tc-student-info">
                <div className="tc-student-name-row">
                  <span className="tc-student-name">{slot.name}</span>
                  <span className="tc-student-desk">{slot.deskId}</span>
                </div>
                <div className="tc-student-action">{slot.status}</div>
              </div>
              {slot.active && (
                <button
                  type="button"
                  className="tc-btn-subtle"
                  style={{ padding: '3px 7px', fontSize: '10.5px', flexShrink: 0 }}
                  onClick={() => onSendHint(team.teamId, `${slot.name} (${slot.deskId})`)}
                  title={`Send clue to ${deptDisplayName} (requested from ${slot.name} at ${slot.deskId})`}
                >
                  <IconLightbulb size={11} color="var(--tc-amber)" />
                  <span>Clue</span>
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* 4. Telemetry Summary Drawer */}
      {showLogOutput && (
        <div className="tc-terminal-drawer">
          <div className="tc-terminal-header">
            <span className="tc-terminal-title">
              VERIFICATION HARNESS · {serviceLabel} · Team #{team.teamId.slice(0, 8)}
            </span>
            <button
              type="button"
              className="tc-btn-subtle"
              onClick={() => setShowLogOutput(false)}
            >
              Close
            </button>
          </div>
          <pre className="tc-code-diff" style={{ maxHeight: '160px', borderRadius: 0, border: 'none' }}>
            <code>
              <span style={{ color: '#94a3b8' }}>
                {`[HARNESS] Target file: ${targetFile} (${serviceLabel})`}
              </span>
              {'\n'}
              <span style={{ color: hasDiagPass ? '#86efac' : '#fde68a' }}>
                {hasDiagPass
                  ? `✔ ${diagMeta?.checkKey || 'diagnostic'}: PASS (${diagPassed}/${diagTotal})`
                  : `⏳ ${diagMeta?.checkKey || 'diagnostic'}: PENDING (${diagPassed}/${diagTotal})`}
              </span>
              {'\n'}
              <span style={{ color: hasFullPass ? '#86efac' : '#fda4af' }}>
                {hasFullPass
                  ? `✔ ${fullMeta?.checkKey || 'full_fix'}: PASS (${fullPassed}/${fullTotal})`
                  : `✖ ${fullMeta?.checkKey || 'full_fix'}: PENDING (${fullPassed}/${fullTotal})`}
              </span>
              {'\n'}
              <span style={{ color: '#93c5fd' }}>
                {`[OUTCOME] ${team.outcomeState.toUpperCase()}${solveDuration ? ` in ${solveDuration}` : ''}`}
              </span>
            </code>
          </pre>
        </div>
      )}

      {/* 5. Sector Action Footer */}
      <div className="tc-team-card-footer">
        <div className="tc-btn-group">
          <button
            type="button"
            className="tc-btn tc-btn--hint"
            onClick={() => onSendHint(team.teamId)}
            title={`Send instructor clue to ${deptDisplayName}`}
          >
            <IconLightbulb size={13} />
            <span>Send Clue</span>
          </button>

          <button
            type="button"
            className="tc-btn tc-btn--primary"
            onClick={() => setShowLogOutput(!showLogOutput)}
          >
            <IconTerminal size={13} />
            <span>{showLogOutput ? 'Hide Telemetry' : 'Telemetry'}</span>
          </button>
        </div>

        {sortedRoster.length > 0 && (
          <button
            type="button"
            className="tc-btn-subtle"
            onClick={() => setShowRosterModal(true)}
          >
            <IconUsers size={12} />
            <span>View Roster ({sortedRoster.length})</span>
            <IconChevronRight size={12} />
          </button>
        )}
      </div>

      {/* Viewport-centered Roster Modal (native top-layer dialog) */}
      {showRosterModal && (
        <dialog
          ref={dialogRef}
          className="tc-modal"
          onClick={(e) => {
            if (e.target === dialogRef.current) setShowRosterModal(false);
          }}
          onCancel={(e) => {
            e.preventDefault();
            setShowRosterModal(false);
          }}
          style={{ maxWidth: '480px' }}
          aria-labelledby={`roster-modal-${team.teamId}`}
        >
          <div className="tc-modal-header">
            <h3 id={`roster-modal-${team.teamId}`} className="tc-modal-title">
              <IconUsers size={16} color="var(--tc-cyan)" />
              <span>
                {deptDisplayName} Enrolled ({sortedRoster.length})
              </span>
            </h3>
            <button
              type="button"
              className="tc-modal-close-btn"
              onClick={() => setShowRosterModal(false)}
              aria-label="Close roster dialog"
            >
              ✕
            </button>
          </div>
          <div className="tc-modal-scroll-list">
            {sortedRoster.map((s) => (
              <div
                key={`${team.teamId}-${s.rosterEntryId}`}
                className="tc-modal-list-row"
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                  <span
                    className="tc-pulse-beacon"
                    style={{
                      background: s.connected ? '#10b981' : '#94a3b8',
                      boxShadow: 'none',
                      animation: s.connected ? undefined : 'none',
                      flexShrink: 0,
                    }}
                  />
                  <div style={{ minWidth: 0 }}>
                    <span className="tc-modal-row-name">
                      {formatRosterName(s.displayName, s.rosterEntryId)}
                    </span>
                    <span className="tc-modal-row-sub">
                      {s.connected
                        ? s.seated
                          ? 'Seated at Workstation'
                          : 'Online in Lab'
                        : 'Offline'}
                    </span>
                  </div>
                </div>
                <span className="tc-modal-row-meta">
                  {s.seated ? s.deskId || 'Seated' : s.connected ? 'Roaming' : 'Enrolled'}
                </span>
              </div>
            ))}
          </div>
          <div className="tc-modal-actions">
            <button
              type="button"
              className="tc-btn tc-btn--primary"
              onClick={() => setShowRosterModal(false)}
            >
              Close
            </button>
          </div>
        </dialog>
      )}
    </article>
  );
}
