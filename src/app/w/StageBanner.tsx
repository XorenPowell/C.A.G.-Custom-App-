import { STAGE_STEPS, type StageTone, type WorkerStage } from "./worker-stage";

const TONE: Record<StageTone, { box: string; dot: string; icon: string }> = {
  offer: { box: "bg-[#0f1b2e] text-white", dot: "bg-[#e8a33d] text-[#0f1b2e]", icon: "!" },
  wait: { box: "bg-[rgba(232,163,61,0.16)]", dot: "bg-[#b7791f] text-white", icon: "…" },
  info: { box: "bg-[var(--c-accent-soft)]", dot: "bg-[var(--c-accent)] text-white", icon: "★" },
  go: { box: "bg-[rgba(31,157,97,0.12)]", dot: "bg-[#1f9d61] text-white", icon: "✓" },
  bad: { box: "bg-[rgba(200,64,47,0.1)]", dot: "bg-[#c8402f] text-white", icon: "?" },
};

/**
 * The one thing a worker must never have to work out: where this job is and
 * what happens next. A coloured banner, and under it the progress track.
 */
export default function StageBanner({ stage, compact = false }: { stage: WorkerStage; compact?: boolean }) {
  const t = TONE[stage.tone];
  return (
    <div className="flex flex-col gap-2">
      <div className={`flex items-start gap-3 rounded-2xl ${compact ? "px-3 py-2.5" : "px-4 py-3.5"} ${t.box}`} role="status">
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-[15px] font-extrabold ${t.dot}`} aria-hidden>
          {t.icon}
        </span>
        <div className="min-w-0">
          <p className={`font-heading font-extrabold leading-tight ${compact ? "text-[15px]" : "text-[18px]"}`}>{stage.title}</p>
          {stage.sub && (
            <p className={`mt-0.5 text-[13.5px] ${stage.tone === "offer" ? "text-[#c9d3e3]" : "text-[var(--c-muted)]"}`}>{stage.sub}</p>
          )}
        </div>
      </div>
      {!compact && stage.step >= 0 && (
        <div aria-label={`Step ${Math.min(stage.step + 1, STAGE_STEPS.length)} of ${STAGE_STEPS.length}`}>
          <div className="flex gap-1">
            {STAGE_STEPS.map((s, i) => (
              <i
                key={s}
                className={`h-[5px] flex-1 rounded-full ${
                  i < stage.step ? "bg-[#1f9d61]" : i === stage.step ? "bg-[var(--c-accent)]" : "bg-[var(--c-border)]"
                }`}
              />
            ))}
          </div>
          <div className="mt-1 flex justify-between text-[11px] text-[var(--c-muted)]">
            {STAGE_STEPS.map((s) => (
              <span key={s}>{s}</span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
