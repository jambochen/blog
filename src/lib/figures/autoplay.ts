// The share of the figure, or of the viewport for a figure taller than it, that must be on screen,
// so the reader sees the start of the motion rather than its tail entering from the bottom edge.
const SHOWN = 0.6;
const STEPS = Array.from({ length: 11 }, (_, i) => i / 10);

/** Calls `play` once, the first time most of `target` is on screen; returns a function that stops waiting. */
export function playOnceInView(target: Element, play: () => void): () => void {
	// Without motion the figure already opens on its conclusion, so there is nothing to play.
	if (matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
	const observer = new IntersectionObserver(
		([entry]) => {
			const viewport = entry.rootBounds?.height ?? window.innerHeight;
			if (entry.intersectionRatio < SHOWN && entry.intersectionRect.height < viewport * SHOWN) return;
			observer.disconnect();
			play();
		},
		{ threshold: STEPS },
	);
	observer.observe(target);
	return () => observer.disconnect();
}
