import { useState, useEffect, useRef } from 'react';
import { usePrefersReducedMotion } from '../lib/motion.js';

const SLIDES = [
  {
    src: '/gallery/images/6152070404600696392.jpg',
    title: 'Statewide Volunteer Rallies & Foundation Day'
  },
  {
    src: '/gallery/images/6152070404600696394.jpg',
    title: 'Rapid Disaster Relief & Field Operations'
  },
  {
    src: '/gallery/images/6152070404600696400.jpg',
    title: 'Empowering Changemakers in Every District'
  },
  {
    src: '/gallery/images/6152070404600696407.jpg',
    title: 'District Administration Partnerships'
  },
  {
    src: '/gallery/images/6152070404600696488.jpg',
    title: 'ALERT Community First Responder Network'
  }
];

const SLIDE_DURATION = 6500;
const total = SLIDES.length;
const controlClass = 'grid size-11 min-h-[44px] min-w-[44px] shrink-0 place-items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2';

export default function HeroSlideshow({ variant }) {
  const bleed = variant === 'full-bleed';
  const gallery = variant === 'gallery';
  const control = controlClass + (bleed
    ? ' text-white hover:bg-white/15 focus-visible:outline-brand-yellow'
    : ' text-brand-green-dark hover:bg-brand-green-dark hover:text-white focus-visible:outline-brand-green-dark');
  const reduced = usePrefersReducedMotion();
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(!gallery);
  const [hovered, setHovered] = useState(false);
  const [loaded, setLoaded] = useState([]);
  const touchStart = useRef(null);
  const ready = loaded.includes(current);
  const rotating = playing && !reduced && !hovered && ready;
  const next = (current + 1) % total;
  const previous = (current - 1 + total) % total;

  useEffect(() => {
    if (!rotating) return;
    const timer = setTimeout(() => setCurrent(next), SLIDE_DURATION);
    return () => clearTimeout(timer);
  }, [rotating, next]);

  function select(index) {
    setPlaying(false);
    setCurrent(index);
  }

  function markLoaded(index) {
    setLoaded(indices => indices.includes(index) ? indices : [...indices, index]);
  }

  return (
    <figure
      role="region"
      aria-roledescription="carousel"
      aria-label="TNV volunteers in the field"
      className={'w-full min-w-0 overflow-hidden ' + (bleed
        ? 'relative col-start-1 row-start-1 flex flex-col justify-end text-white'
        : 'rounded-card bg-brand-yellow-tint text-brand-green-dark')}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={event => {
        if (!event.target.closest('[data-rotation-control]')) setPlaying(false);
      }}
      onKeyDown={event => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        select(event.key === 'ArrowLeft' ? previous : next);
      }}
    >
      <div
        className={'isolate touch-pan-y overflow-hidden bg-brand-green-dark ' + (bleed
          ? 'absolute inset-0'
          : gallery ? 'relative aspect-[4/3] sm:aspect-video' : 'relative aspect-[4/3] sm:aspect-[16/10]')}
        onTouchStart={event => {
          const { clientX, clientY } = event.touches[0];
          touchStart.current = { clientX, clientY };
        }}
        onTouchCancel={() => { touchStart.current = null; }}
        onTouchEnd={event => {
          if (!touchStart.current) return;
          const dx = event.changedTouches[0].clientX - touchStart.current.clientX;
          const dy = event.changedTouches[0].clientY - touchStart.current.clientY;
          touchStart.current = null;
          if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) select(dx < 0 ? next : previous);
        }}
      >
        {SLIDES.map((slide, index) => {
          const active = index === current;
          if (!active && (!loaded.length || (index !== next && index !== previous))) return null;
          return (
            <img
              key={slide.src}
              src={slide.src}
              alt={active ? slide.title : ''}
              aria-hidden={!active}
              fetchPriority={index === 0 && !loaded.length ? 'high' : active ? 'auto' : 'low'}
              onLoad={() => markLoaded(index)}
              onError={() => markLoaded(index)}
              className={'absolute inset-0 size-full object-cover motion-safe:transition-opacity motion-safe:duration-500 ' +
                (active ? 'opacity-100' : 'pointer-events-none opacity-0')}
            />
          );
        })}
        {bleed && <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-neutral-950/65 lg:bg-transparent lg:bg-gradient-to-r lg:from-neutral-950/95 lg:via-neutral-950/65 lg:to-transparent" />}
      </div>

      <figcaption className={bleed ? 'relative border-t border-white/25 bg-neutral-950/80' : 'relative'}>
       <div className={'grid gap-2 pb-2 pt-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-4 sm:py-4 ' + (bleed ? 'container-page lg:pr-44 xl:pr-48' : 'px-4 sm:px-5')}>
        <p aria-live={playing && !reduced ? 'off' : 'polite'} aria-atomic="true"
          className="min-h-[2.5em] content-center text-base font-bold leading-tight sm:text-lg">
          {SLIDES[current].title}
        </p>
        <div className="flex items-center gap-1">
          {!gallery && !reduced && (
            <button type="button" data-rotation-control aria-label={playing ? 'Pause slideshow' : 'Play slideshow'}
              onClick={() => setPlaying(value => !value)} className={control}>
              <svg aria-hidden="true" className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round">
                {playing ? <path d="M9 5v14M15 5v14" /> : <path d="m9 5 11 7-11 7z" />}
              </svg>
            </button>
          )}
          <span className="ml-auto px-2 text-sm font-semibold tabular-nums sm:ml-0" aria-label={'Slide ' + (current + 1) + ' of ' + total}>
            {String(current + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}
          </span>
          <button type="button" aria-label="Previous slide" onClick={() => select(previous)} className={control}>
            <svg aria-hidden="true" className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5m7-7-7 7 7 7" />
            </svg>
          </button>
          <button type="button" aria-label="Next slide" onClick={() => select(next)} className={control}>
            <svg aria-hidden="true" className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12h14m-7-7 7 7-7 7" />
            </svg>
          </button>
        </div>
       </div>
        {gallery && (
          <div className="grid grid-cols-5 gap-2 border-t border-brand-green-dark/20 p-3 sm:px-5" aria-label="Choose a photo">
            {SLIDES.map((slide, index) => (
              <button key={slide.src} type="button" aria-label={slide.title} aria-current={index === current ? 'true' : undefined}
                onClick={() => select(index)}
                className={'relative aspect-video min-h-[44px] overflow-hidden rounded-md border-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-green-dark ' +
                  (index === current ? 'border-brand-green-dark' : 'border-transparent opacity-70 hover:opacity-100')}>
                <img src={slide.src} alt="" loading="lazy" fetchPriority="low" className="size-full object-cover" />
              </button>
            ))}
          </div>
        )}
        {rotating && (
          <div key={current} aria-hidden="true" className={'absolute inset-x-0 bottom-0 h-0.5 origin-left ' + (bleed ? 'bg-brand-yellow' : 'bg-brand-green')}
            style={{ animation: 'slideProgress ' + SLIDE_DURATION + 'ms linear' }} />
        )}
      </figcaption>
    </figure>
  );
}
