import { useState } from 'react'

declare const __BUILD_INFO__: { version: string; sha: string; dirty: boolean; builtAt: string }

/**
 * Selectable versions served under /chromashift/vX.X.X/ on the same host.
 * The bare /chromashift/ path can remain a convenience pointer to the latest.
 *
 * Relative assets already work because vite.config.ts sets base: "./" .
 */
const VERSIONS = [
  { version: '0.5.0', label: 'v0.5.0 (legacy)' },
  { version: '1.0.0', label: 'v1.0.0 (Gold)' },
  { version: '1.2.0', label: 'v1.2.0' },
] as const

function versionUrl(version: string): string {
  // Prefer the same host + /chromashift/vX.X.X/ so the selector works on go.1ink.us or test.1ink.us.
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://go.1ink.us'
  return `${origin}/chromashift/v${version}/`
}

export function VersionSelector() {
  const current = __BUILD_INFO__?.version ?? 'dev'
  const [open, setOpen] = useState(false)

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="text-[10px] font-mono text-amber-300/80 hover:text-amber-200 bg-black/40 backdrop-blur-md rounded px-2 py-0.5 border border-amber-500/20"
        title="Switch version"
        aria-haspopup="true"
        aria-expanded={open}
      >
        v{current}
      </button>
      {open && (
        <div
          className="absolute top-full mt-1 right-0 z-50 min-w-[160px] bg-black/90 border border-amber-500/30 rounded shadow-lg text-xs font-mono"
          role="menu"
        >
          {VERSIONS.map((v) => (
            <a
              key={v.version}
              href={versionUrl(v.version)}
              role="menuitem"
              className={`block px-3 py-1.5 hover:bg-amber-500/20 ${
                v.version === current ? 'text-amber-200' : 'text-amber-400/80'
              }`}
              onClick={() => setOpen(false)}
            >
              {v.label}
            </a>
          ))}
        </div>
      )}
    </div>
  )
}
