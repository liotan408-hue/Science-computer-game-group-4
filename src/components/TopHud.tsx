import { BookOpen, FlaskConical, RotateCcw, Sparkles, Volume2, VolumeX, Camera } from 'lucide-react';
import { GameMode } from '../types/chemistry';

interface TopHudProps {
  mode: GameMode;
  onModeChange: (mode: GameMode) => void;
  level: number;
  progressPct: number;
  xp: number;
  isMuted: boolean;
  onToggleMute: () => void;
  onOpenJournal: () => void;
  onResetBeaker: () => void;
  onResetCamera: () => void;
}

export function TopHud({
  mode,
  onModeChange,
  level,
  progressPct,
  xp,
  isMuted,
  onToggleMute,
  onOpenJournal,
  onResetBeaker,
  onResetCamera
}: TopHudProps) {
  return (
    <header className="pointer-events-none flex w-full flex-wrap items-center justify-between gap-2 md:flex-nowrap md:gap-4">
      {/* Left: Brand & Scientist Level */}
      <div className="pointer-events-auto flex items-center gap-2.5 rounded-2xl border border-white/15 bg-slate-900/90 px-3 py-1.5 shadow-lg md:gap-3 md:px-4 md:py-2">
        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400 md:h-9 md:w-9">
          <FlaskConical className="h-4 w-4 md:h-5 md:w-5" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 md:gap-2">
            <h1 className="font-display text-xs font-bold tracking-tight text-white whitespace-nowrap md:text-sm">
              Science Ahead 8
            </h1>
            <span className="text-xs text-slate-400">·</span>
            <span className="font-mono text-[11px] font-semibold text-amber-300 tabular-nums whitespace-nowrap md:text-xs">
              Lv.{level}
            </span>
          </div>
          <div className="mt-0.5 hidden items-center gap-2 sm:flex">
            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-700/80 md:w-28">
              <div
                className="h-full rounded-full bg-emerald-400 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <span className="font-mono text-[11px] text-slate-300 tabular-nums">{xp} XP</span>
          </div>
        </div>
      </div>

      {/* Center: Mode Switcher */}
      <div className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-white/15 bg-slate-900/90 p-1 shadow-lg md:p-1.5">
        <button
          type="button"
          onClick={() => onModeChange('guided')}
          className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer md:px-4 md:py-1.5 md:text-xs ${
            mode === 'guided'
              ? 'bg-sky-500 text-slate-950'
              : 'text-slate-300 hover:bg-white/10 hover:text-white'
          }`}
        >
          <BookOpen className="h-3.5 w-3.5" />
          Guided
        </button>
        <button
          type="button"
          onClick={() => onModeChange('sandbox')}
          className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer md:px-4 md:py-1.5 md:text-xs ${
            mode === 'sandbox'
              ? 'bg-amber-400 text-slate-950'
              : 'text-slate-300 hover:bg-white/10 hover:text-white'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          Sandbox
        </button>
      </div>

      {/* Right: Utility Actions */}
      <div className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-white/15 bg-slate-900/90 p-1 shadow-lg md:gap-2 md:p-1.5">
        <button
          type="button"
          onClick={onOpenJournal}
          className="flex items-center gap-1.5 rounded-xl bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-white/20 whitespace-nowrap shrink-0 cursor-pointer md:px-3 md:py-1.5 md:text-xs"
        >
          <BookOpen className="h-3.5 w-3.5 text-sky-300" />
          <span className="hidden sm:inline">Lab </span>Journal
        </button>
        <button
          type="button"
          onClick={onResetCamera}
          title="Reset 3D Camera"
          aria-label="Reset 3D Camera"
          className="hidden h-8 w-8 items-center justify-center rounded-xl text-slate-300 transition-colors hover:bg-white/10 hover:text-white cursor-pointer sm:flex"
        >
          <Camera className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onToggleMute}
          title={isMuted ? 'Unmute Sound' : 'Mute Sound'}
          aria-label={isMuted ? 'Unmute Sound' : 'Mute Sound'}
          className="flex h-7 w-7 items-center justify-center rounded-xl text-slate-300 transition-colors hover:bg-white/10 hover:text-white cursor-pointer md:h-8 md:w-8"
        >
          {isMuted ? <VolumeX className="h-4 w-4 text-rose-400" /> : <Volume2 className="h-4 w-4 text-emerald-400" />}
        </button>
        <button
          type="button"
          onClick={onResetBeaker}
          className="flex items-center gap-1 rounded-xl bg-rose-500/20 px-2.5 py-1 text-[11px] font-semibold text-rose-200 transition-colors hover:bg-rose-500/35 whitespace-nowrap shrink-0 cursor-pointer md:gap-1.5 md:px-3 md:py-1.5 md:text-xs"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Clear</span>
        </button>
      </div>
    </header>
  );
}
