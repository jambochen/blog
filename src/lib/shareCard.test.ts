import { describe, expect, it } from 'vitest';
import { breakLines, shareCard, titleWords } from './shareCard.ts';

describe('titleWords', () => {
	it('keeps a word the segmenter leaves in single characters together', () => {
		expect(titleWords('從火災檢測到智慧監控：Jetson Orin與生成式AI的完美搭配')).toContain('智慧監控：');
		expect(titleWords('Jetson開發者必裝的一個實用工具')).toContain('開發者必裝的');
	});

	it('never splits a Latin word', () => {
		const words = titleWords('Jetson AI Lab實戰啟航19-NanoLLM開發平臺(7)：Plugins解析');
		expect(words).toContain('19-NanoLLM');
		expect(words).toContain('Plugins');
	});

	it('keeps a short Latin name in a Chinese title on one line, but not a long one', () => {
		expect(titleWords('Jetson AI Lab實戰啟航11-SAM2應用')[0]).toBe('Jetson AI Lab');
		expect(titleWords('使用 NVIDIA NIM 和 Microsoft Phi-3-Vision 進行')).toContain('Phi-3-Vision');
	});

	it('breaks an English title at every space', () => {
		expect(titleWords('A Modern Game of Life')).toEqual(['A', ' ', 'Modern', ' ', 'Game', ' ', 'of', ' ', 'Life']);
	});

	it('never begins a line with a closing mark or ends a title on one character', () => {
		expect(titleWords('電腦科學、數學與統計的筆記。')).toEqual(['電腦', '科學、', '數學與', '統計的', '筆記。']);
		expect(titleWords('Jetson AI Lab實戰啟航21-強大的DeepStream 7').at(-1)).toBe('DeepStream 7');
	});

	it('keeps the listed terms whole, even where the dictionary would cut them or glue them to a neighbour', () => {
		expect(titleWords('Jetson AI Lab實戰啟航21-強大的DeepStream 7')).toContain('實戰啟航');
		expect(titleWords('解鎖AI視覺與大模型的無限潛能')).toContain('大模型的');
		expect(titleWords('從食品包裝到多領域應用的實踐指南')).toContain('多領域');
	});
});

describe('breakLines', () => {
	it('prefers an even break to one that leaves a lone short word', () => {
		const words = titleWords('我為什麼用 Rust 做科學計算');
		expect(breakLines(words, 550, 58, 0.96)).toEqual(['我為什麼用 Rust', '做科學計算']);
		expect(breakLines(words, 550, 72, 0.96)).toHaveLength(3);
	});

	it('keeps a word whole and gives up when one is wider than a line', () => {
		expect(breakLines(['實戰啟航', '21-'], 100, 40)).toBeUndefined();
		expect(breakLines(['實戰啟航', '21-'], 200, 40)).toEqual(['實戰啟航', '21-']);
	});
});

describe('shareCard', () => {
	// The longest title: under its series name no size fits, which once threw instead of trying the next placement.
	it('draws a card whose title fits no size under the series name', async () => {
		const card = await shareCard({
			title: '使用 NVIDIA NIM 和 Microsoft Phi-3-Vision 進行高效 OCR 識別：從食品包裝到多領域應用的實踐指南',
			context: 'NVIDIA邊緣運算探索：解鎖AI視覺與大模型的無限潛能',
			number: 13,
			siteName: 'Jambo',
		});
		expect(card.headers.get('Content-Type')).toBe('image/png');
	});
});
