// Rows that scroll sideways on small screens: the section menu and the search filters.

/**
 * Svelte action: keep data-rail="left right" in step with the scroll position, so app.css can fade
 * the edges that have more items behind them. Put data-rail on the element in the markup too, so the
 * row is styled the same before the page has hydrated.
 */
export function rail(node: HTMLElement) {
	const update = () => {
		const max = node.scrollWidth - node.clientWidth;
		const edges = [];
		if (node.scrollLeft > 1) edges.push('left');
		if (node.scrollLeft < max - 1) edges.push('right');
		node.dataset.rail = edges.join(' ');
	};
	update();
	node.addEventListener('scroll', update, { passive: true });
	// Items change width too (search filter counts), which changes whether the row overflows.
	const ro = new ResizeObserver(update);
	ro.observe(node);
	for (const child of node.children) ro.observe(child);
	return {
		destroy() {
			node.removeEventListener('scroll', update);
			ro.disconnect();
		}
	};
}

/** Scroll the row that holds `item` so the item sits in the middle, bringing the next ones into view. */
export function centerInRail(item: Element | null | undefined, smooth = true) {
	const row = item?.closest<HTMLElement>('[data-rail]');
	if (!item || !row || row.scrollWidth <= row.clientWidth) return;
	const start = item.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft;
	const left = start - (row.clientWidth - item.getBoundingClientRect().width) / 2;
	const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
	row.scrollTo({ left, behavior: smooth && !still ? 'smooth' : 'instant' });
}
