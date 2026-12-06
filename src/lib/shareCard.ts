import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import satori from 'satori';
import sharp from 'sharp';

// The size link previews are cut to; other proportions get cropped.
const WIDTH = 1200;
const HEIGHT = 630;
const MARGIN = 72;

// Chat apps show a link preview as the square in the middle of the card, so all the text sits in a column inside it.
const COLUMN_WIDTH = 550;
const COLUMN_LEFT = (WIDTH - COLUMN_WIDTH) / 2;
const RULE_TOP = 52;
const RULE_HEIGHT = 10;
const COLUMN_TOP = RULE_TOP + RULE_HEIGHT + 32;
const COLUMN_BOTTOM = HEIGHT - 46;

const NUMBER_SIZES = [168, 136, 112];
// Barlow's figures fill about this much of the em, so the line box ends where the digits do.
const NUMBER_LEADING = 0.78;
// Barlow's figures are proportional, and the series name beside them takes what they leave of the column.
const DIGIT_EMS = [0.507, 0.309, 0.48, 0.471, 0.505, 0.471, 0.472, 0.431, 0.478, 0.463];
const NUMBER_GAP = 24;
const CONTEXT_SIZE = 34;
const CONTEXT_LEADING = 1.15;
const CONTEXT_GAP = 12;
const HEAD_GAP = 24;
// Below this a title cannot be read when a feed shows the card at a third of its size.
const MIN_TITLE_SIZE = 52;
const TITLE_SIZES = [120, 104, 92, 80, 72, 64, 58, MIN_TITLE_SIZE];
// Only for a title that fits nowhere else.
const OVERLONG_TITLE_SIZES = [48, 44, 40];
const TITLE_LEADING = 1.2;
const SITE_SIZE = 36;
const SITE_LEADING = 1.2;
const UNDERLINE_GAP = 8;
const UNDERLINE_HEIGHT = 6;
const SITE_BLOCK = SITE_SIZE * SITE_LEADING + UNDERLINE_GAP + UNDERLINE_HEIGHT;
const SITE_GAP = 24;
const TEXT_HEIGHT = COLUMN_BOTTOM - COLUMN_TOP - SITE_BLOCK - SITE_GAP;

// The light page's colours in `global.css`. A card is one picture for every reader, so it does not follow a theme.
const PAPER = '#fff';
const INK = '#16191d';
const MUTED = '#59616b';
const AMBER = '#eda900';

const UI = 'Barlow Semi Condensed';
const FONTS = resolve('node_modules/@fontsource');

type Font = { name: string; data: Buffer; weight: 500 | 900; style: 'normal' };

// Satori draws glyphs as outlines and so needs the font files themselves, in a format older than the WOFF2 the pages load.
// The mincho face comes cut into about a hundred files that each hold part of its glyphs, and Satori takes a glyph
// from the first font of a name only, so each file goes by a name of its own and a title is set in all of them.
function loadFonts() {
	const folder = resolve(FONTS, 'noto-serif-tc/files');
	const slices = readdirSync(folder)
		.filter((file) => /^noto-serif-tc-(latin|\d+)-900-normal\.woff$/.test(file))
		// Latin leads, so a Latin letter is not taken from a file of full-width forms.
		.sort((a, b) => Number(b.includes('latin')) - Number(a.includes('latin')))
		.map((file, index): Font => ({ name: `Mincho ${index}`, data: readFileSync(resolve(folder, file)), weight: 900, style: 'normal' }));
	const ui: Font = {
		name: UI,
		data: readFileSync(resolve(FONTS, 'barlow-semi-condensed/files/barlow-semi-condensed-latin-500-normal.woff')),
		weight: 500,
		style: 'normal',
	};
	return { fonts: [ui, ...slices], mincho: slices.map(({ name }) => name).join(', ') };
}
const { fonts, mincho } = loadFonts();

const HAN = /\p{Script=Han}/u;
const LATIN = /^[\x21-\x7e]+$/;
// Full-width marks that may not begin a line.
const CLOSING = /^[\p{Pe}\p{Pf}\p{Po}]+$/u;
const LATIN_NAME_EMS = 8;
const segmenter = new Intl.Segmenter('zh-Hant', { granularity: 'word' });

// Terms the segmenter's dictionary cuts in two, or glues to a neighbour, that read wrongly when a line ends inside them.
// Each needs a title that shows the miss, so the list grows by looking at the rendered cards.
const WHOLE_WORDS = ['實戰啟航', '大模型', '多領域', '邊緣運算', '開發平台', '開發平臺'];
const WHOLE_WORD = new RegExp(`(${WHOLE_WORDS.join('|')})`);

function segments(title: string): string[] {
	return title
		.split(WHOLE_WORD)
		.flatMap((part, index) => (index % 2 === 1 ? [part] : [...segmenter.segment(part)].map(({ segment }) => segment)));
}

/**
 * Splits a title into the pieces a line may break between.
 *
 * The segmenter's dictionary leans on simplified Chinese and leaves many traditional words in single characters
 * (監|控, 套|件, 必|裝). A single character is taken as the end of the word before it, which also covers suffixes and
 * particles (開發者, 生成式, 統計的); at the start of a title, or after Latin text, it begins the next word instead.
 * A last piece of one character joins the one before, so a title never ends on a line holding one character.
 */
export function titleWords(title: string): string[] {
	const words: string[] = [];
	let prefix = false;
	for (const segment of segments(title)) {
		const last = words.at(-1);
		const han = HAN.test(segment);
		const single = han && [...segment].length === 1;
		// A version number stays with its name, as in DeepStream 7.
		if (/^\d+$/.test(segment) && last === ' ' && LATIN.test(words.at(-2) ?? '')) {
			words.splice(-2, 2, `${words.at(-2)} ${segment}`);
			prefix = false;
			continue;
		}
		const joins: boolean =
			last !== undefined &&
			((han && (prefix || (single && /\p{Script=Han}$/u.test(last)))) ||
				(LATIN.test(segment) && /[\x21-\x7e]$/.test(last)) ||
				(!LATIN.test(segment) && CLOSING.test(segment) && last !== ' '));
		if (joins) words[words.length - 1] = last + segment;
		else words.push(segment);
		prefix = single && !joins;
	}
	// In a Chinese title a short Latin name such as Jetson AI Lab is read as one word.
	if (HAN.test(title)) {
		const latin = (word: string) => /^[\x21-\x7e ]+$/.test(word) && word !== ' ';
		for (let index = 0; index + 2 < words.length; ) {
			const [first, space, second] = words.slice(index, index + 3);
			const phrase = `${first} ${second}`;
			if (latin(first) && space === ' ' && latin(second) && ems(phrase) <= LATIN_NAME_EMS) words.splice(index, 3, phrase);
			else index++;
		}
	}
	const tail = words.at(-1);
	if (words.length > 1 && tail !== undefined && [...tail].length === 1) words.splice(-2, 2, words.slice(-2).join(''));
	return words;
}

// A Han character or full-width mark is one em wide. The rest are the averages of the mincho face's Latin glyphs at
// weight 900, wider than a text face's.
function ems(text: string): number {
	let sum = 0;
	for (const char of text) {
		if (char === ' ') sum += 0.25;
		else if (/[A-Z]/.test(char)) sum += 0.75;
		else if (/[a-z0-9]/.test(char)) sum += 0.62;
		else if (/[\x21-\x7e]/.test(char)) sum += 0.4;
		else sum += 1;
	}
	return sum;
}

// Breaks `words` into lines of at most `width` px at `size` px. Of the breaks with the fewest lines it takes the one
// whose lines are most even, so a short word is not left alone between two long lines. Satori's own balancing cannot
// be steered, which is why the lines are set one by one. Undefined when a word is wider than a line.
export function breakLines(words: string[], width: number, size: number, margin = 1): string[] | undefined {
	const perLine = (width / size) * margin;
	const best: { lines: number; cost: number; from: number }[] = [{ lines: 0, cost: 0, from: 0 }];
	for (let end = 1; end <= words.length; end++) {
		for (let start = end - 1; start >= 0; start--) {
			const text = words.slice(start, end).join('').trim();
			const slack = perLine - ems(text);
			if (slack < 0) break;
			const before = best[start];
			if (before === undefined || words[start] === ' ') continue;
			const candidate = { lines: before.lines + 1, cost: before.cost + slack ** 2, from: start };
			const current = best[end];
			if (current === undefined || candidate.lines < current.lines || (candidate.lines === current.lines && candidate.cost < current.cost))
				best[end] = candidate;
		}
		if (best[end] === undefined) return undefined;
	}
	const lines: string[] = [];
	for (let end = words.length; end > 0; end = best[end].from) lines.unshift(words.slice(best[end].from, end).join('').trim());
	return lines;
}

// A line before the last holding one Latin word, this much shorter than the longest, reads as a stray word. The last
// line is short by nature, and a short Han line is a clause that fell there.
const STRAY_RATIO = 0.55;
// The least a title may shrink to keep a stray word out of its middle.
const MIN_STRAY_SHRINK = 0.6;

const hasStrayLine = (titleLines: string[]) => {
	const widest = Math.max(...titleLines.map(ems));
	return titleLines.slice(0, -1).some((line) => LATIN.test(line) && ems(line) < STRAY_RATIO * widest);
};

interface Head {
	numberSize: number;
	context?: { lines: string[]; beside: boolean };
}

// The series name sits beside the number while it takes at most this many lines there.
const MAX_BESIDE_LINES = 2;

function placements(context: string[] | undefined, number: number | undefined, numberSize: number): Head[] {
	if (context === undefined) return [{ numberSize }];
	const underLines = breakLines(context, COLUMN_WIDTH, CONTEXT_SIZE) ?? [context.join('')];
	const under: Head = { numberSize, context: { lines: underLines, beside: false } };
	if (number === undefined) return [under];
	const numberWidth = [...String(number).padStart(2, '0')].reduce((sum, digit) => sum + DIGIT_EMS[Number(digit)], 0) * numberSize;
	const besideLines = breakLines(context, COLUMN_WIDTH - numberWidth - NUMBER_GAP, CONTEXT_SIZE);
	if (besideLines === undefined) return [under];
	const beside: Head = { numberSize, context: { lines: besideLines, beside: true } };
	// A long name beside the number is a tall, narrow block; it moves below unless that leaves the title too small.
	return besideLines.length <= MAX_BESIDE_LINES ? [beside, under] : [under, beside];
}

function headHeight({ numberSize, context }: Head, number: number | undefined) {
	const contextHeight = context ? context.lines.length * CONTEXT_SIZE * CONTEXT_LEADING : 0;
	if (number === undefined) return contextHeight + (context ? HEAD_GAP : 0);
	const numberHeight = numberSize * NUMBER_LEADING;
	return (context?.beside ? Math.max(numberHeight, contextHeight) : numberHeight + (context ? CONTEXT_GAP : 0) + contextHeight) + HEAD_GAP;
}

// The number keeps its full size unless the title would then drop below the smallest readable size.
function layOut(titleWords: string[], contextWords: string[] | undefined, number: number | undefined) {
	const heads = (number === undefined ? [0] : NUMBER_SIZES).flatMap((numberSize) => placements(contextWords, number, numberSize));
	const candidates = heads.map((head) => {
		const room = TEXT_HEIGHT - headHeight(head, number);
		// The widths are averages, so a title line is taken as a little narrower than it is: a title one line longer
		// than counted would run into the site name.
		const fitted = [...TITLE_SIZES, ...OVERLONG_TITLE_SIZES].flatMap((titleSize) => {
			const titleLines = breakLines(titleWords, COLUMN_WIDTH, titleSize, 0.96);
			return titleLines && titleLines.length * titleSize * TITLE_LEADING <= room ? [{ titleSize, titleLines }] : [];
		});
		// A smaller size is worth it to lose a stray word, as long as the title stays close to its largest size.
		const largest = fitted[0];
		// A head that leaves too little room fits no size at all; the search moves on to the next head.
		const smallest = largest && Math.max(MIN_TITLE_SIZE, largest.titleSize * MIN_STRAY_SHRINK);
		const clean = largest && fitted.find(({ titleSize, titleLines }) => titleSize >= smallest && !hasStrayLine(titleLines));
		// No word of a real title is wider than the column at the smallest size; the fallback only keeps the type total.
		const titleSize = Math.min(...OVERLONG_TITLE_SIZES);
		return { ...head, ...(clean ?? largest ?? { titleSize, titleLines: [titleWords.join('')] }) };
	});
	return (
		candidates.find(({ titleSize }) => titleSize >= MIN_TITLE_SIZE) ??
		candidates.reduce((best, candidate) => (candidate.titleSize > best.titleSize ? candidate : best))
	);
}

type Style = Record<string, string | number>;
type Node = { type: 'div'; props: { style: Style; children?: Node[] | string } };

// Satori lays out only flex containers, so every element is one.
const box = (style: Style, children?: Node[] | string): Node => ({
	type: 'div',
	props: { style: { display: 'flex', ...style }, children },
});

export interface Card {
	title: string;
	// The series the post belongs to.
	context?: string;
	// The episode number, set large above the title as in a post's header on a narrow screen.
	number?: number;
	siteName: string;
}

const lines = (rows: string[], style: Style = {}) => box({ flexDirection: 'column', ...style }, rows.map((row) => box({ whiteSpace: 'nowrap' }, row)));

export async function shareCard({ title, context, number, siteName }: Card): Promise<Response> {
	const { numberSize, context: placed, titleSize, titleLines } = layOut(titleWords(title), context === undefined ? undefined : titleWords(context), number);

	const contextStyle: Style = { fontSize: CONTEXT_SIZE, lineHeight: CONTEXT_LEADING, color: MUTED };
	const contextBlock = (style: Style) => placed && lines(placed.lines, { ...contextStyle, ...style });
	const head: Node[] = [];
	if (number === undefined) {
		const block = contextBlock({ marginBottom: HEAD_GAP });
		if (block) head.push(block);
	} else {
		const beside = placed?.beside ? contextBlock({ flex: 1, marginLeft: NUMBER_GAP }) : undefined;
		const under = placed?.beside === false ? contextBlock({ marginTop: CONTEXT_GAP }) : undefined;
		const numberBox = box(
			{ fontFamily: UI, fontWeight: 500, fontSize: numberSize, lineHeight: NUMBER_LEADING, letterSpacing: -2 },
			String(number).padStart(2, '0'),
		);
		head.push(
			box({ flexDirection: 'column', marginBottom: HEAD_GAP }, [
				box({ alignItems: 'flex-end' }, beside ? [numberBox, beside] : [numberBox]),
				...(under ? [under] : []),
			]),
		);
	}

	const card = box(
		{ width: WIDTH, height: HEIGHT, background: PAPER, color: INK, fontFamily: mincho, fontWeight: 900, position: 'relative' },
		[
			box({ position: 'absolute', left: MARGIN, top: RULE_TOP, width: WIDTH - 2 * MARGIN, height: RULE_HEIGHT, background: INK }),
			box(
				{
					position: 'absolute',
					left: COLUMN_LEFT,
					top: COLUMN_TOP,
					width: COLUMN_WIDTH,
					height: COLUMN_BOTTOM - COLUMN_TOP,
					flexDirection: 'column',
				},
				[
					...head,
					lines(titleLines, { fontSize: titleSize, lineHeight: TITLE_LEADING }),
					box({ flex: 1 }),
					box({ flexDirection: 'column', alignItems: 'flex-start' }, [
						box({ fontSize: SITE_SIZE, lineHeight: SITE_LEADING }, siteName),
						box({ width: 84, height: UNDERLINE_HEIGHT, marginTop: UNDERLINE_GAP, background: AMBER }),
					]),
				],
			),
		],
	);

	const svg = await satori(card, { width: WIDTH, height: HEIGHT, fonts });
	const png = await sharp(Buffer.from(svg)).png().toBuffer();
	return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
}
