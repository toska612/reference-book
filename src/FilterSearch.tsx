import { Search, WholeWord } from 'lucide-react'
import type { Filter } from './searchTerms'
import { Btn } from './ui'

export const wholeLabel = 'Ganze Wörter und Zahlen'

export function FilterSearch({
  filter,
  set,
  placeholder,
  label,
  library,
}: {
  filter: Filter
  set: (next: Filter) => void
  placeholder: string
  label?: string
  library?: boolean
}) {
  return (
    <div className={library ? 'searchbox' : 'row listSearch'}>
      {library && <Search size={18} />}
      <input
        type="search"
        aria-label={label ?? placeholder}
        placeholder={placeholder}
        value={filter.q}
        onChange={(e) => set({ ...filter, q: e.target.value })}
      />
      <Btn
        icon={WholeWord}
        label={wholeLabel}
        active={filter.whole}
        onClick={() => set({ ...filter, whole: !filter.whole })}
      />
    </div>
  )
}
