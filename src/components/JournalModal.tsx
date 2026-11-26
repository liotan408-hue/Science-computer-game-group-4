import { useState } from 'react';
import { Award, BookOpen, CheckCircle2, Lock, Sparkles, X } from 'lucide-react';
import { ACHIEVEMENTS, DISCOVERIES, GUIDED_CHALLENGES } from '../data/chemistryData';
import { PlayerProgress } from '../types/chemistry';

interface JournalModalProps {
  open: boolean;
  onClose: () => void;
  progress: PlayerProgress;
  onSelectChallenge: (index: number) => void;
}

type ModalTab = 'challenges' | 'discoveries' | 'achievements';

export function JournalModal({
  open,
  onClose,
  progress,
  onSelectChallenge
}: JournalModalProps) {
  const [tab, setTab] = useState<ModalTab>('challenges');

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
      <div className="flex max-h-[86vh] w-full max-w-3xl flex-col rounded-2xl border border-white/15 bg-slate-900 shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              Science Ahead Book 8 — Lab Journal
            </h2>
            <p className="text-xs text-slate-400">
              Track textbook missions, discovered mixtures, chemical reactions, and achievements
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Lab Journal"
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-slate-300 hover:bg-white/20 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-2 border-b border-white/10 px-6 py-3">
          <button
            type="button"
            onClick={() => setTab('challenges')}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'challenges'
                ? 'bg-sky-500 text-slate-950'
                : 'bg-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Missions ({progress.completedChallenges.length}/{GUIDED_CHALLENGES.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('discoveries')}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'discoveries'
                ? 'bg-amber-400 text-slate-950'
                : 'bg-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Discoveries ({progress.unlockedDiscoveries.length}/{DISCOVERIES.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('achievements')}
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'achievements'
                ? 'bg-emerald-400 text-slate-950'
                : 'bg-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            <Award className="h-3.5 w-3.5" />
            Achievements ({progress.unlockedAchievements.length}/{ACHIEVEMENTS.length})
          </button>
        </div>

        {/* Body */}
        <div className="lab-scroll flex-1 overflow-y-auto p-6">
          {tab === 'challenges' && (
            <div className="grid gap-3 sm:grid-cols-2">
              {GUIDED_CHALLENGES.map((ch, idx) => {
                const done = progress.completedChallenges.includes(ch.id);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      onSelectChallenge(idx);
                      onClose();
                    }}
                    className={`flex flex-col items-start rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                      done
                        ? 'border-emerald-400/40 bg-emerald-500/10 hover:bg-emerald-500/15'
                        : 'border-white/10 bg-slate-800/75 hover:border-sky-400/50 hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between text-xs">
                      <span className="font-mono text-sky-300">
                        Mission {ch.number} · {ch.topic}
                      </span>
                      {done ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <span className="font-mono text-amber-300">+{ch.xpReward} XP</span>
                      )}
                    </div>
                    <h3 className="mt-1.5 font-display text-sm font-bold text-white">
                      {ch.title}
                    </h3>
                    <p className="mt-1 text-xs text-slate-300">{ch.objective}</p>
                  </button>
                );
              })}
            </div>
          )}

          {tab === 'discoveries' && (
            <div className="grid gap-3 sm:grid-cols-2">
              {DISCOVERIES.map((disc) => {
                const unlocked = progress.unlockedDiscoveries.includes(disc.id);
                return (
                  <div
                    key={disc.id}
                    className={`rounded-xl border p-4 ${
                      unlocked
                        ? 'border-white/15 bg-slate-800/80'
                        : 'border-white/5 bg-slate-800/35 opacity-70'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>{disc.category} · {disc.classification}</span>
                      {unlocked ? (
                        <span className="font-mono text-emerald-300">Unlocked</span>
                      ) : (
                        <Lock className="h-3.5 w-3.5 text-slate-500" />
                      )}
                    </div>
                    <h3 className="mt-1 font-display text-sm font-bold text-white">
                      {unlocked ? disc.title : 'Undiscovered Reaction'}
                    </h3>
                    {unlocked ? (
                      <>
                        <div className="mt-1.5 rounded-lg bg-slate-950/70 px-2 py-1 font-mono text-[11px] text-sky-300">
                          {disc.formulaOrEquation}
                        </div>
                        <p className="mt-2 text-xs text-slate-300">{disc.explanation}</p>
                        <p className="mt-1.5 text-[11px] text-amber-300">{disc.keyTakeaway}</p>
                      </>
                    ) : (
                      <p className="mt-1.5 text-xs text-slate-400">
                        Experiment in Guided Lab or Sandbox Mode to uncover this mixture or reaction.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'achievements' && (
            <div className="grid gap-3 sm:grid-cols-2">
              {ACHIEVEMENTS.map((ach) => {
                const unlocked = progress.unlockedAchievements.includes(ach.id);
                return (
                  <div
                    key={ach.id}
                    className={`flex items-start gap-3 rounded-xl border p-4 ${
                      unlocked
                        ? 'border-amber-400/40 bg-amber-500/10'
                        : 'border-white/10 bg-slate-800/50 opacity-70'
                    }`}
                  >
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                        unlocked ? 'bg-amber-400 text-slate-950' : 'bg-slate-700 text-slate-400'
                      }`}
                    >
                      <Award className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between">
                        <h3 className="font-display text-sm font-bold text-white">
                          {ach.title}
                        </h3>
                        <span className="font-mono text-[11px] text-amber-300">
                          +{ach.xpReward} XP
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-300">{ach.description}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
