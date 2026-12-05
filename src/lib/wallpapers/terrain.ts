import type { SceneFactory } from './scene.ts';
import { contourLabels, contourOf, elevationOf, INDEX_EVERY, INTERVAL, LAND, type Point, surveyRoutes } from './terrainMap.ts';

// The side of one marching-squares cell, in px.
const CELL = 8;
// One pass of the scan line, and the wait before the next, in seconds.
const SWEEP = 5;
const REST = 9;
// How far the afterglow trails behind the scan line at most, and the share of the viewport height it may cover.
const TRAIL = 600;
const TRAIL_SHARE = 0.45;
// The width just behind the scan line that flashes before it settles into the afterglow colour.
const FLASH = 24;
// How long a survey point stays lit after the scan line crosses it, in seconds. Longer than the lines around it.
const LINGER = 4;

// Drawn like a topographic sheet: a contour line at every interval of height, each fifth one heavier and numbered,
// the sea left blank, and dashed routes between survey points.
export const terrain: SceneFactory = (palette, still) => {
	// Cool survey ink recedes; warm amber marks newly scanned terrain.
	const terrainInk = palette.dark ? '#91a5b8' : '#40566b';
	const accent = palette.dark ? '245, 180, 26' : '190, 113, 12';
	const readout = palette.dark ? '#ffd38a' : '#86500c';
	// Like a P7 radar tube: a flash under the beam, then a long amber afterglow. On white paper the flash is the darker tone.
	const flash = palette.dark ? '255, 242, 210' : '128, 76, 0';
	const elevation = elevationOf(42);
	// Canvases of their own, so a frame costs two blits and the contours are traced only when the window changes.
	const base = document.createElement('canvas');
	const glow = document.createElement('canvas');
	// The strip of `glow` behind the scan line, faded for the frame being drawn.
	const afterglow = document.createElement('canvas');
	// The `!` is safe: a 2D context is only refused when the canvas already has another kind, and this one is new.
	const strip = afterglow.getContext('2d')!;
	let fade: CanvasGradient | undefined;
	let head: CanvasGradient | undefined;
	let trail = TRAIL;
	let points: Point[] = [];
	let width = 0;
	let height = 0;
	let ratio = 1;
	let margin = 0;
	let clock = 0;

	const outline = (edges: [Point, Point][]) => {
		const path = new Path2D();
		for (const [from, to] of edges) {
			path.moveTo(...from);
			path.lineTo(...to);
		}
		return path;
	};

	const diamond = (context: CanvasRenderingContext2D, [x, y]: Point, size: number) => {
		context.beginPath();
		context.moveTo(x, y - size);
		context.lineTo(x + size, y);
		context.lineTo(x, y + size);
		context.lineTo(x - size, y);
		context.closePath();
	};

	const render = () => {
		// Sampled one cell beyond each edge, so outlines run off the canvas.
		const columns = Math.ceil(width / CELL) + 3;
		const rows = Math.ceil(height / CELL) + 3;
		const heights = new Float32Array(columns * rows);
		for (let row = 0; row < rows; row++) {
			for (let column = 0; column < columns; column++) {
				heights[row * columns + column] = elevation((column - 1) * CELL, (row - 1) * CELL);
			}
		}
		const field = { heights, columns, rows };
		const summit = heights.reduce((highest, height) => Math.max(highest, height), 0);
		const coast = outline(contourOf(field, LAND, CELL, [-CELL, -CELL]).edges);
		const plain = new Path2D();
		const index = new Path2D();
		const indexLines: { level: number; edges: [Point, Point][] }[] = [];
		for (let step = 1; step * INTERVAL < summit; step++) {
			const level = step * INTERVAL;
			const { edges } = contourOf(field, level, CELL, [-CELL, -CELL]);
			if (step % INDEX_EVERY === 0) {
				index.addPath(outline(edges));
				indexLines.push({ level, edges });
			} else plain.addPath(outline(edges));
		}
		const routes = surveyRoutes({ width, height, margin }, elevation, (() => { let seed = 42; return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); })());
		points = routes.flat();
		const labels = contourLabels(indexLines, { width, height, margin }, points);

		for (const canvas of [base, glow]) {
			canvas.width = width * ratio;
			canvas.height = height * ratio;
		}
		// The `!` is safe: a 2D context is only refused when the canvas already has another kind, and these two are new.
		const paper = base.getContext('2d')!;
		paper.setTransform(ratio, 0, 0, ratio, 0, 0);
		paper.fillStyle = paper.strokeStyle = terrainInk;
		paper.font = `500 10px ${palette.font}`;

		paper.lineWidth = 1;
		paper.globalAlpha = 0.05;
		paper.stroke(plain);
		paper.globalAlpha = 0.15;
		paper.lineWidth = 1.3;
		paper.stroke(index);
		paper.globalAlpha = 0.25;
		paper.lineWidth = 1.6;
		paper.stroke(coast);
		paper.lineWidth = 1;

		paper.textAlign = 'center';
		paper.textBaseline = 'middle';
		for (const { at, angle, level } of labels) {
			const text = String(Math.round(level * 1000));
			paper.save();
			paper.translate(...at);
			paper.rotate(angle);
			// The line is broken under its number, as on a printed sheet.
			paper.globalCompositeOperation = 'destination-out';
			paper.globalAlpha = 1;
			const gap = paper.measureText(text).width + 8;
			paper.fillRect(-gap / 2, -6, gap, 12);
			paper.globalCompositeOperation = 'source-over';
			paper.globalAlpha = 0.5;
			paper.fillText(text, 0, 0.5);
			paper.restore();
		}
		paper.textAlign = 'start';
		paper.textBaseline = 'alphabetic';

		// The `!` is safe for the same reason as above.
		const light = glow.getContext('2d')!;
		light.setTransform(ratio, 0, 0, ratio, 0, 0);
		light.strokeStyle = light.fillStyle = `rgb(${accent})`;
		light.lineWidth = 1.4;
		light.stroke(coast);
		light.stroke(index);
		light.globalAlpha = 0.45;
		light.lineWidth = 1;
		light.stroke(plain);
		light.setLineDash([3, 6]);
		for (const route of routes) {
			light.beginPath();
			route.forEach(([x, y], i) => i ? light.lineTo(x, y) : light.moveTo(x, y));
			light.stroke();
		}
		light.setLineDash([]);

		trail = Math.min(TRAIL, height * TRAIL_SHARE);
		afterglow.width = width * ratio;
		afterglow.height = trail * ratio;
		strip.setTransform(ratio, 0, 0, ratio, 0, 0);
		// Eased, so the afterglow has no edge where it ends.
		fade = strip.createLinearGradient(0, trail, 0, 0);
		for (let stop = 0; stop <= 8; stop++) fade.addColorStop(stop / 8, `rgba(0, 0, 0, ${(stop / 8) ** 2 * 0.9})`);
		head = strip.createLinearGradient(0, FLASH, 0, 0);
		head.addColorStop(0, `rgba(${flash}, 0)`);
		head.addColorStop(1, `rgb(${flash})`);
	};

	return {
		// Hidden behind the text, so headings stay easy to read.
		column: 'hidden',
		minMargin: 48,
		maxRatio: 1.5,
		get time() { return clock; },
		set time(value: number) { clock = value; },
		resize(view) {
			({ width, height, ratio, margin } = view);
			ratio = Math.min(ratio, 1.5);
			render();
		},
		frame(context, elapsed) {
			clock += elapsed;
			if (margin < 48) return;
			context.clearRect(0, 0, width, height);
			context.drawImage(base, 0, 0, width, height);

			if (still || !fade || !head) return;
			const phase = clock % (SWEEP + REST);
			const speed = (height + trail) / SWEEP;
			const scan = height - phase * speed;
			if (phase < SWEEP) {
				strip.globalCompositeOperation = 'source-over';
				strip.clearRect(0, 0, width, trail);
				strip.drawImage(glow, 0, scan * ratio, width * ratio, trail * ratio, 0, 0, width, trail);
				// The front is at the top of the strip; the afterglow follows below it.
				strip.globalCompositeOperation = 'source-atop';
				strip.fillStyle = head;
				strip.fillRect(0, 0, width, FLASH);
				strip.globalCompositeOperation = 'destination-in';
				strip.fillStyle = fade;
				strip.fillRect(0, 0, width, trail);
				context.drawImage(afterglow, 0, scan, width, trail);
				if (scan >= 0 && scan < height) {
					context.fillStyle = `rgba(${flash}, 0.6)`;
					context.fillRect(0, scan, margin, 1);
					context.fillRect(width - margin, scan, margin, 1);
				}
			}

			for (const point of points) {
				const lit = (point[1] - scan) / speed;
				if (lit < 0 || lit > LINGER) continue;
				context.globalAlpha = (1 - lit / LINGER) ** 2;
				context.fillStyle = `rgb(${lit * speed < FLASH ? flash : accent})`;
				diamond(context, point, 5);
				context.fill();
				// A measured return: a brief expanding diamond, then a persistent readout.
				context.strokeStyle = `rgb(${accent})`;
				context.lineWidth = 1;
				context.globalAlpha = Math.max(0, 1 - lit / 1.4) * 0.65;
				diamond(context, point, 5 + 24 * (1 - Math.exp(-lit * 3)));
				context.stroke();
				context.globalAlpha = Math.sin(Math.min(1, lit / 0.25) * Math.PI / 2) * (1 - lit / LINGER);
				context.fillStyle = readout;
				context.font = `500 10px ${palette.font}`;
				context.fillText(`${Math.round(elevation(...point) * 1000)} m`, point[0] + 12, point[1] - 10);
			}
			context.globalAlpha = 1;
			if (phase >= SWEEP + LINGER) return (SWEEP + REST - phase) * 1000;
		},
	};
};
