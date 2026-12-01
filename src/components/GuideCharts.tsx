import type { GuideSummary } from "../core/types";
import { formatDuration } from "../core/guide";

export function LevelCurveChart({ summary, currentLevel }: { summary: GuideSummary; currentLevel?: number }) {
  const curve = summary.levelCurve.length ? summary.levelCurve : [{ level: summary.startLevel, minutes: 0, xp: 0 }];
  const width = 640;
  const height = 220;
  const pad = { left: 38, right: 16, top: 16, bottom: 30 };
  const maxMinutes = Math.max(1, summary.estimatedMinutes);
  const minLevel = summary.startLevel;
  const maxLevel = summary.targetLevel;
  const x = (minutes: number) => pad.left + (minutes / maxMinutes) * (width - pad.left - pad.right);
  const y = (level: number) => pad.top + ((maxLevel - level) / Math.max(1, maxLevel - minLevel)) * (height - pad.top - pad.bottom);
  const points = curve.map((p) => `${x(p.minutes).toFixed(1)},${y(p.level).toFixed(1)}`).join(" ");
  const levels = [minLevel, Math.round((minLevel + maxLevel) / 2), maxLevel];
  const markers = [0, 0.5, 1].map((f) => Math.round(maxMinutes * f));

  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${width} ${height}`} className="chart" role="img" aria-label="Level over play time">
        <defs>
          <linearGradient id="level-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6ea8fe" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#6ea8fe" stopOpacity="0" />
          </linearGradient>
        </defs>
        {levels.map((level) => (
          <g key={level}>
            <line x1={pad.left} x2={width - pad.right} y1={y(level)} y2={y(level)} className="chart-grid" />
            <text x={pad.left - 8} y={y(level) + 4} textAnchor="end" className="chart-label">{level}</text>
          </g>
        ))}
        {markers.map((minutes, index) => (
          <text key={index} x={x(minutes)} y={height - 8} textAnchor={index === 0 ? "start" : index === 2 ? "end" : "middle"} className="chart-label">
            {formatDuration(minutes)}
          </text>
        ))}
        <polygon points={`${x(curve[0].minutes)},${y(minLevel)} ${points} ${x(curve[curve.length - 1].minutes)},${y(minLevel)}`} fill="url(#level-area)" />
        <polyline points={points} fill="none" stroke="#6ea8fe" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
        {currentLevel != null && currentLevel >= minLevel && currentLevel <= maxLevel && (
          <line x1={pad.left} x2={width - pad.right} y1={y(currentLevel)} y2={y(currentLevel)} className="chart-current" />
        )}
      </svg>
    </div>
  );
}

const XP_COLORS: { key: keyof GuideSummary["xpBreakdown"]; label: string; color: string }[] = [
  { key: "quests", label: "Quests", color: "#e0b85c" },
  { key: "mobs", label: "Mobs", color: "#6ea8fe" },
  { key: "dungeons", label: "Dungeons", color: "#a78bfa" },
  { key: "exploration", label: "Exploration", color: "#5ad19a" },
];

export function XpBreakdown({ summary }: { summary: GuideSummary }) {
  const total = Math.max(1, Object.values(summary.xpBreakdown).reduce((a, b) => a + b, 0));
  return (
    <div className="xp-breakdown">
      <div className="stacked-bar">
        {XP_COLORS.map(({ key, color }) => {
          const value = summary.xpBreakdown[key];
          if (!value) return null;
          return <span key={key} style={{ width: `${(value / total) * 100}%`, background: color }} title={`${key}: ${Math.round(value).toLocaleString()} XP`} />;
        })}
      </div>
      <div className="xp-legend">
        {XP_COLORS.map(({ key, label, color }) => {
          const value = summary.xpBreakdown[key];
          const pct = Math.round((value / total) * 100);
          return (
            <div key={key} className={`xp-legend-row${value ? "" : " empty"}`}>
              <span className="legend-dot" style={{ background: color }} />
              <span>{label}</span>
              <strong>{pct}%</strong>
            </div>
          );
        })}
      </div>
    </div>
  );
}
