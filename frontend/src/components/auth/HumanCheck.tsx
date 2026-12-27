import type { useHumanCheck } from '../../hooks/useHumanCheck';

/** The sum a person answers on the public pages (iTiger). */
export default function HumanCheck({ check, isDark }: { check: ReturnType<typeof useHumanCheck>; isDark: boolean }) {
  return (
    <div>
      <label
        className={`block text-sm font-medium mb-1.5 ${isDark ? 'text-slate-300' : 'text-slate-600'}`}
        htmlFor="human-check"
      >
        Confirm you are not a robot
      </label>
      <div className="flex items-center gap-3">
        <span
          id="human-check-question"
          className={`px-3 py-2 rounded-lg font-mono text-lg leading-6 whitespace-nowrap select-none ${
            isDark ? 'bg-slate-800/80 text-white' : 'bg-slate-100 text-slate-800'
          }`}
        >
          {check.question ? `${check.question.a} + ${check.question.b} =` : '… + … ='}
        </span>
        <input
          id="human-check"
          type="text"
          inputMode="numeric"
          aria-describedby="human-check-question"
          className={`w-full min-w-0 px-3 py-2 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-colors ${
            isDark
              ? 'bg-slate-800/80 border border-slate-600 text-white placeholder-slate-500'
              : 'bg-white/80 border border-slate-300 text-slate-800 placeholder-slate-400'
          }`}
          value={check.sum}
          onChange={(e) => check.setSum(e.target.value)}
          placeholder="?"
          autoComplete="off"
        />
      </div>
    </div>
  );
}
