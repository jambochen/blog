// Times are schematic units, not measurements: they only keep the order of events and make
// CreateProcess() visibly slower than fork(). Coordinates are in the figure's 360-wide viewBox.

export const PAGES = ['code', 'lib', 'data', '', ''] as const;
export const PAGE_W = 64;
export const PAGE_H = 14;
const PITCH = 16;
export const PARENT_X = 4;
export const CHILD_X = 276;
export const BOX_W = 80;
export const PARENT_PAGE_X = PARENT_X + 8;
export const CHILD_PAGE_X = CHILD_X + 8;
export const DISK_X = 140;
export const DISK_W = 44;
// The page the fork() child writes to; a middle data page, so the parent's `data` label stays in view.
export const WRITTEN = 3;

export const pageY = (row: number) => 46 + row * PITCH;

export const FORK = {
	appear: [0, 0.4],
	share: [0.4, 1],
	write: 1.2,
	copy: [1.3, 1.9],
	ready: 2,
} as const;
export const SPAWN = {
	appear: [0, 0.4],
	// code and lib from disk, then the three data pages from the parent, one after another.
	moves: [
		[0.6, 1.8],
		[1.8, 3],
		[3.2, 4.8],
		[4.8, 6.4],
		[6.4, 8],
	],
	ready: 8.2,
} as const;
export const END = SPAWN.ready;

export const AXIS_X0 = 100;
export const AXIS_X1 = 316;
export const axisX = (time: number) => AXIS_X0 + ((AXIS_X1 - AXIS_X0) * time) / END;

// The moments a reader can step to, and where playback pauses so the early fork() finish registers.
export const EVENTS = [FORK.share[1], FORK.ready, SPAWN.moves[1][1], END];
export const HOLDS = [FORK.ready];

const NARRATION = [
	[0, '兩邊同時從父行程建立一個子行程。'],
	[FORK.share[1], 'fork() 的子行程沒有自己的記憶體頁，每一頁都指向父行程的同一頁。'],
	[FORK.write, '子行程寫入一頁 data，只有這一頁複製到子行程。'],
	[FORK.ready, 'fork() 的子行程已就緒；CreateProcess() 的子行程還在從磁碟載入 code 與 lib。'],
	[SPAWN.moves[2][0], '父行程的 data 無法共用，只能經由連線逐頁送給 CreateProcess() 的子行程。'],
	[END, 'CreateProcess() 的子行程這時才就緒。兩者就緒的時間差，是每建立一個行程都要多付的固定成本。'],
] as const;

export const FINAL_NARRATION = NARRATION.at(-1)![1]; // `!` is safe: the list above is not empty.

export interface Page {
	x: number;
	opacity: number;
	landed: boolean;
}

export interface Frame {
	phase: number;
	narration: string;
	fork: {
		child: number;
		ready: boolean;
		// Where each shared line ends on the parent's side; it always starts at the child's slot.
		shares: { x: number; opacity: number }[];
		writing: boolean;
		copy: Page;
		bar: number;
	};
	spawn: { child: number; ready: boolean; pages: Page[]; bar: number };
	guide: boolean;
	gap: boolean;
}

const progress = (time: number, [from, to]: readonly [number, number]) =>
	Math.min(1, Math.max(0, (time - from) / (to - from)));
const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);

const travel = (time: number, span: readonly [number, number], from: number): Page => {
	const k = progress(time, span);
	return {
		x: from + (CHILD_PAGE_X - from) * ease(k),
		// A page in transit fades in where it leaves, so a disk read does not look like a page already in memory.
		opacity: time < span[0] ? 0 : Math.min(1, k * 5),
		landed: k >= 1,
	};
};

export function frameAt(time: number): Frame {
	const t = Math.min(END, Math.max(0, time));
	const phase = t <= 0 ? 0 : NARRATION.filter(([at]) => t >= at).length;

	const copy = travel(t, FORK.copy, PARENT_PAGE_X);
	const shares = PAGES.map((_, row) => {
		// Staggered, so the lines read as one per page rather than a single block.
		const k = ease(progress(t, [FORK.share[0] + row * 0.06, FORK.share[1] - (PAGES.length - 1 - row) * 0.06]));
		const reach = CHILD_PAGE_X - (CHILD_PAGE_X - PARENT_PAGE_X - PAGE_W) * k;
		// Once the page has its own copy, the line points at that copy and shrinks as it arrives.
		const x = row === WRITTEN && copy.opacity > 0 ? Math.min(CHILD_PAGE_X, copy.x + PAGE_W) : reach;
		return { x, opacity: k > 0 && x < CHILD_PAGE_X ? 1 : 0 };
	});

	const pages = SPAWN.moves.map((span, row) => travel(t, span, row < 2 ? DISK_X + DISK_W : PARENT_PAGE_X));

	return {
		phase,
		narration: phase === 0 ? '' : NARRATION[phase - 1][1],
		fork: {
			child: progress(t, FORK.appear),
			ready: t >= FORK.ready,
			shares,
			writing: t >= FORK.write,
			copy,
			bar: axisX(Math.min(t, FORK.ready)),
		},
		spawn: {
			child: progress(t, SPAWN.appear),
			ready: t >= SPAWN.ready,
			pages,
			bar: axisX(Math.min(t, SPAWN.ready)),
		},
		guide: t >= FORK.ready,
		gap: t >= END,
	};
}
