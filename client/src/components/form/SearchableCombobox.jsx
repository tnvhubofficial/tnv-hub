import { useEffect, useMemo, useRef, useState } from 'react';
import { inputClass } from './FormField.jsx';

/**
 * Typeable dropdown combobox: typing filters matching options in the dropdown;
 * if no option matches, the user's typed text is kept freely.
 */
export default function SearchableCombobox({
  id,
  options = [],
  value = '',
  onChange,
  onBlur,
  disabled = false,
  inputMode,
  className,
  placeholder = 'Select or type…',
  invalid = false,
  describedBy
}) {
  const [open, setOpen] = useState(false);
  const [showAllOnOpen, setShowAllOnOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const rootRef = useRef(null);

  useEffect(() => {
    const close = e => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
        setShowAllOnOpen(false);
      }
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);

  const filtered = useMemo(() => {
    const q = String(value || '').trim().toLowerCase();
    if (showAllOnOpen || !q) return options;
    return options.filter(opt => opt.toLowerCase().includes(q));
  }, [options, value, showAllOnOpen]);

  const showList = !disabled && open && filtered.length > 0;
  const listId = `${id}-listbox`;

  useEffect(() => {
    if (showList && active >= 0) {
      document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [active, showList, listId]);

  const selectOption = opt => {
    onChange(opt);
    setOpen(false);
    setShowAllOnOpen(false);
    setActive(-1);
  };

  const handleKeyDown = e => {
    if (!showList) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive(0);
        setOpen(true);
        setShowAllOnOpen(true);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(i => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(i => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && active >= 0 && filtered[active]) {
      e.preventDefault();
      selectOption(filtered[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
      setShowAllOnOpen(false);
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <div className="relative">
        <input
          id={id}
          type="text"
          inputMode={inputMode}
          disabled={disabled}
          role="combobox"
          aria-expanded={showList}
          aria-controls={showList ? listId : undefined}
          aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          aria-autocomplete="list"
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          autoComplete="off"
          value={value || ''}
          placeholder={placeholder}
          onFocus={() => {
            setActive(-1);
            setShowAllOnOpen(true);
            setOpen(true);
          }}
          onBlur={() => {
            setOpen(false);
            setActive(-1);
            if (onBlur) onBlur();
          }}
          onChange={e => {
            onChange(e.target.value);
            setShowAllOnOpen(false);
            setOpen(true);
            setActive(-1);
          }}
          onKeyDown={handleKeyDown}
          className={`${className || inputClass(invalid)} pr-10`}
        />
        <button
          type="button"
          disabled={disabled}
          tabIndex={-1}
          aria-label="Toggle options"
          onMouseDown={e => e.preventDefault()}
          onClick={() => {
            const next = !showList;
            if (next) document.getElementById(id)?.focus();
            setActive(-1);
            setOpen(next);
            setShowAllOnOpen(next);
          }}
          className="absolute inset-y-0 right-0 flex items-center px-3 text-neutral-500 hover:text-brand-green-dark"
        >
          <svg
            className={`h-4 w-4 transition-transform duration-150 ${showList ? 'rotate-180 text-brand-green' : ''}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </button>
      </div>

      {showList && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 mt-1.5 max-h-80 w-full overflow-y-auto rounded-xl border border-neutral-200 bg-white py-1.5 shadow-xl"
        >
          {filtered.map((opt, idx) => {
            const isSelected = String(value || '').trim().toLowerCase() === opt.toLowerCase();
            return (
              <li
                key={opt}
                id={`${listId}-${idx}`}
                role="option"
                aria-selected={isSelected}
                onMouseDown={e => {
                  e.preventDefault();
                  selectOption(opt);
                }}
                onMouseEnter={() => setActive(idx)}
                className={`cursor-pointer px-4 py-3 text-base transition-colors ${
                  idx === active || isSelected
                    ? 'bg-brand-green-tint font-semibold text-brand-green-dark'
                    : 'text-neutral-800 hover:bg-neutral-50'
                }`}
              >
                {opt}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
