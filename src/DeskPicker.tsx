import { useState, type CSSProperties } from 'react'
import { Check, ChevronDown, Moon, Sun } from 'lucide-react'
import { Btn, Reset } from './ui'
import {
  bookBackground,
  changeBackground,
  defaultPatterns,
  deskGroups,
  deskNames,
  isPattern,
  type Desk,
  type Pattern,
} from './desks'
import type { Workspace } from './workspace'

// The swatches and the reading area use the same repeating backgrounds.
export function deskStyle(choice: string) {
  return { '--desk-fill': isPattern(choice) ? 'var(--desk-' + choice + ')' : choice } as CSSProperties
}

function Swatches({ value, choose }: { value: string; choose: (pattern: Pattern) => void }) {
  return (
    <div className="deskChoices" role="group" aria-label="Hintergründe">
      {Object.entries(deskGroups).map(([title, group]) => (
        <div className="deskGroup" key={title} role="group" aria-label={title}>
          <span>{title}</span>
          {(Object.keys(group) as Pattern[]).map((id) => (
            <Btn key={id} label={deskNames[id]} active={id === value} onClick={() => choose(id)}>
              <span className="deskSample" style={deskStyle(id)} />
              {id === value && <Check size={18} strokeWidth={3} aria-hidden="true" />}
              {deskNames[id]}
            </Btn>
          ))}
        </div>
      ))}
    </div>
  )
}

export function DefaultDesk({ desk, choose }: { desk: Desk; choose: (pattern: Pattern) => void }) {
  const Mode = desk.mode === 'dark' ? Moon : Sun
  const original = defaultPatterns[desk.mode]
  return (
    <section className="deskPicker">
      <div className="row">
        <h3>PDF-Hintergrund</h3>
        <i />
        <small>
          <Mode size={15} />
          {desk.mode === 'dark' ? 'Dunkel' : 'Hell'}
        </small>
        <Reset
          compact
          label="PDF-Hintergrund"
          disabled={desk.pattern === original}
          reset={() => choose(original)}
        />
      </div>
      <Swatches value={desk.pattern} choose={choose} />
      <small>Gilt für alle Bücher ohne eigene Auswahl in diesem Modus.</small>
    </section>
  )
}

export function BookDesk({ r }: { r: Workspace }) {
  const [expanded, show] = useState(false)
  const { desk, v, update } = r
  const override = bookBackground(v, desk.mode)
  const value = override ?? desk.pattern
  const choose = (choice?: string) => update(changeBackground(v, desk.mode, choice))
  return (
    <section className="deskPicker">
      <div className="setting">
        <Btn
          label="PDF-Hintergrund"
          className="deskToggle"
          aria-expanded={expanded}
          onClick={() => show(!expanded)}
        >
          <span className="deskSample" style={deskStyle(value)} />
          <span>
            PDF-Hintergrund<small>{isPattern(value) ? deskNames[value] : 'Eigene Farbe'}</small>
          </span>
          <ChevronDown size={17} aria-hidden="true" />
        </Btn>
        <input
          type="color"
          aria-label="Hintergrund"
          title="Eigene Hintergrundfarbe"
          value={isPattern(value) ? desk.color : value}
          onChange={(e) => choose(e.target.value)}
        />
        <Reset compact label="Hintergrund" disabled={!override} reset={() => choose()} />
      </div>
      {expanded && (
        <>
          <Swatches value={value} choose={choose} />
          <small>
            {desk.mode === 'dark' ? 'Dunkle' : 'Helle'} Oberfläche ·{' '}
            {override ? 'Nur für dieses Buch' : 'Wie in den Einstellungen'}
          </small>
        </>
      )}
    </section>
  )
}
