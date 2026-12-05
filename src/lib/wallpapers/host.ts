import type { Scene, SceneFactory, View } from './scene.ts';

interface Options {
	// Builds the scene anew when the page changes theme, since a scene reads the palette when it is built.
	followTheme?: boolean;
	// Holds the scene at this many seconds in and stops there, so one moment of its motion can be looked at.
	frozenAt?: number;
}

// Runs a scene on a canvas that covers the window. Returns the scene first built; with
// `followTheme` a theme change puts another in its place.
export function mountScene<S extends Scene>(
	canvas: HTMLCanvasElement,
	factory: SceneFactory<S>,
	{ followTheme = false, frozenAt }: Options = {},
): S | undefined {
	const context = canvas.getContext('2d');
	if (!context) return undefined;

	const root = document.documentElement;
	const motion = matchMedia('(prefers-reduced-motion: reduce)');
	let still = motion.matches;
	let paused = still || frozenAt !== undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let request = 0;
	let enabled = true;
	let scene: S;
	let running = false;
	let last = 0;

	const frame = (now: number) => {
		// Capped, so a tab that comes back after a pause does not leap ahead.
		const elapsed = Math.min((now - last) / 1000, 0.05);
		last = now;
		const delay = scene.frame(context, elapsed);
		running = false;
		if (!paused && !document.hidden && enabled) {
			if (delay) timer = setTimeout(() => {
				if (scene.time !== undefined) scene.time += delay / 1000;
				wake();
			}, delay);
			else wake();
		}
	};

	// The loop stops when the tab is hidden, and starts again from here.
	const wake = () => {
		if (running || document.hidden || !enabled) return;
		clearTimeout(timer);
		running = true;
		last = performance.now();
		request = requestAnimationFrame(frame);
	};

	const view = (): View => {
		const style = getComputedStyle(root);
		const column = parseFloat(style.getPropertyValue('--column')) * parseFloat(style.fontSize);
		return {
			width: innerWidth,
			height: innerHeight,
			ratio: Math.min(devicePixelRatio || 1, scene.maxRatio ?? Infinity),
			margin: (innerWidth - column) / 2,
		};
	};

	const resize = () => {
		clearTimeout(timer);
		cancelAnimationFrame(request);
		running = false;
		const next = view();
		enabled = next.margin >= (scene.minMargin ?? -Infinity);
		if (!enabled) { canvas.width = canvas.height = 0; return; }
		canvas.width = next.width * next.ratio;
		canvas.height = next.height * next.ratio;
		context.setTransform(next.ratio, 0, 0, next.ratio, 0, 0);
		scene.resize(next);
		wake();
	};

	const build = () => {
		const previousTime = scene?.time;
		const style = getComputedStyle(root);
		scene = factory(
			{
				ink: style.getPropertyValue('--ink').trim(),
				dark: root.dataset.theme === 'dark',
				font: `${style.getPropertyValue('--font-ui').trim()}, sans-serif`,
			},
			still,
		);
		if (previousTime !== undefined) scene.time = previousTime;
		if (scene.column) canvas.dataset.column = scene.column;
		else delete canvas.dataset.column;
		resize();
		// In the steps the loop would take at most, since a scene that simulates depends on the step.
		for (let left = frozenAt ?? 0; left > 0; left -= 0.05) scene.frame(context, Math.min(left, 0.05));
		return scene;
	};

	const first = build();
	addEventListener('resize', resize);
	document.addEventListener('visibilitychange', () => {
		clearTimeout(timer); cancelAnimationFrame(request); running = false;
		if (!document.hidden) wake();
	});
	motion.addEventListener('change', () => { still = motion.matches; paused = still || frozenAt !== undefined; build(); });
	if (followTheme) new MutationObserver(build).observe(root, { attributeFilter: ['data-theme'] });
	if (!paused) {
		addEventListener(
			'pointermove',
			(event) => {
				if (scene.move && !paused) { scene.move(event.clientX, event.clientY); wake(); }
			},
			{ passive: true },
		);
	}
	return first;
}
