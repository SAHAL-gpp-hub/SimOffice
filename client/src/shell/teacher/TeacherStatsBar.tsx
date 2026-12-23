import type { DashboardTeam, ProblemSummary } from './types';
import { IconCpu, IconUsers, IconTarget, IconSearch, IconZap, IconCode } from './icons';

interface Props {
  teams: DashboardTeam[];
  problem?: ProblemSummary;
  isSimulatedDemo?: boolean;
  onToggleSimulatedDemo?: () => void;
  onOpenProblemModal?: () => void;
}

export function TeacherStatsBar({
  teams,
  problem,
  isSimulatedDemo = false,
  onToggleSimulatedDemo,
  onOpenProblemModal,
}: Props) {
  let totalConnected = 0;
  let totalSeated = 0;
  let resolvedTeams = 0;
  let totalDiagnosticPassed = 0;

  teams.forEach((t) => {
    if (t.outcomeState === 'resolved') {
      resolvedTeams++;
    }
    totalDiagnosticPassed += t.diagnosticChecksPassed || 0;
    t.roster?.forEach((r) => {
      if (r.connected) totalConnected++;
      if (r.seated) totalSeated++;
    });
  });

  const totalTeams = teams.length;
  const resolutionPercentage = totalTeams > 0 ? Math.round((resolvedTeams / totalTeams) * 100) : 0;
  const displayConnected = isSimulatedDemo ? 4 : totalConnected;
  const displaySeated = isSimulatedDemo ? 4 : totalSeated;

  return (
    <section className="tc-hud-bar" aria-label="Classroom Key Performance Indicators">
      {/* 1. Active Teams */}
      <div className="tc-hud-item">
        <div className="tc-hud-icon-wrap">
          <IconCpu size={13} />
        </div>
        <div className="tc-hud-text">
          <span className="tc-hud-label">Sectors</span>
          <span className="tc-hud-number">{totalTeams}</span>
        </div>
      </div>

      <div className="tc-hud-divider" />

      {/* 2. Students Presence */}
      <div className="tc-hud-item">
        <div className="tc-hud-icon-wrap">
          <IconUsers size={13} />
        </div>
        <div className="tc-hud-text">
          <span className="tc-hud-label">Online</span>
          <span
            className="tc-hud-number"
            style={{ color: displayConnected > 0 ? 'var(--tc-navy-light)' : 'var(--tc-navy)' }}
          >
            {displayConnected}
          </span>
          <span className="tc-hud-sub">({displaySeated} seated)</span>
        </div>
      </div>

      <div className="tc-hud-divider" />

      {/* 3. Verification Progress */}
      <div className="tc-hud-item">
        <div className="tc-hud-icon-wrap" style={{ color: 'var(--tc-mint)' }}>
          <IconTarget size={13} />
        </div>
        <div className="tc-hud-text">
          <span className="tc-hud-label">Solved</span>
          <span
            className="tc-hud-number"
            style={{ color: resolvedTeams > 0 ? 'var(--tc-mint)' : 'var(--tc-navy)' }}
          >
            {resolvedTeams}/{totalTeams}
          </span>
          <span className="tc-hud-sub">({resolutionPercentage}%)</span>
        </div>
      </div>

      <div className="tc-hud-divider" />

      {/* 4. Diagnostic Checks */}
      <div className="tc-hud-item">
        <div className="tc-hud-icon-wrap" style={{ color: 'var(--tc-amber)' }}>
          <IconSearch size={13} />
        </div>
        <div className="tc-hud-text">
          <span className="tc-hud-label">Diagnostics</span>
          <span
            className="tc-hud-number"
            style={{ color: totalDiagnosticPassed > 0 ? 'var(--tc-amber)' : 'var(--tc-navy)' }}
          >
            {totalDiagnosticPassed}
          </span>
        </div>
      </div>

      {/* 5. Active Problem Chip + Sandbox Toggle */}
      <div className="tc-hud-item tc-hud-item--right">
        {problem && (
          <button
            type="button"
            className="tc-hud-problem-chip"
            onClick={onOpenProblemModal}
            title={`Active Mission: ${problem.title} (${problem.targetFile}) — click to change problem`}
          >
            <IconCode size={12} color="var(--tc-navy-light)" />
            <span className="tc-hud-problem-title">{problem.title}</span>
            <span className={`tc-chip tc-chip--${problem.department}`}>
              {problem.department.toUpperCase()}
            </span>
            <span className="tc-change-cue">Change ▾</span>
          </button>
        )}

        {onToggleSimulatedDemo && (
          <button
            type="button"
            className={`tc-demo-toggle-btn ${isSimulatedDemo ? 'tc-demo-toggle-btn--active' : ''}`}
            onClick={onToggleSimulatedDemo}
            title="Toggle between live telemetry and 4-desk simulation sandbox preview"
          >
            <IconZap size={11} />
            <span>{isSimulatedDemo ? 'Sandbox' : 'Live'}</span>
          </button>
        )}
      </div>
    </section>
  );
}
