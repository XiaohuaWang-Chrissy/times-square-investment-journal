<script lang="ts">
	import { page } from '$app/state';
	import { afterNavigate } from '$app/navigation';
	import { sections, url } from '#lib/site.ts';
	import { centerInRail, rail } from '#lib/rail.ts';

	/**
	 * On the front page this is the section bar under the big masthead (it picks up a small nameplate
	 * once the masthead has scrolled away). On every other page it is the whole header: `compact`
	 * puts the nameplate at its start instead.
	 */
	let { stuck = false, compact = false }: { stuck?: boolean; compact?: boolean } = $props();

	const home = url('/');
	const searchHref = url('/search/');
	const isActive = (href: string) => page.url.pathname.startsWith(href);
	let links: HTMLElement;

	// On phones the sections scroll sideways. Keep the current one in view, so arriving on
	// "Personal Finance" shows it selected, and tapping a section near the edge slides the next ones out.
	afterNavigate(({ type }) => {
		const smooth = type !== 'enter';
		const current = links.querySelector('[aria-current="page"]');
		if (current) centerInRail(current, smooth);
		else links.scrollTo({ left: 0, behavior: smooth ? 'smooth' : 'instant' });
	});
</script>

<nav class="nav" class:stuck class:compact aria-label="Sections">
	<div class="wrap">
		{#if compact}
			<a class="brand" href={home}>Times Square Investment Journal</a>
		{/if}
		<div class="links" data-rail="" use:rail bind:this={links}>
			{#each sections as s (s.slug)}
				<a
					href={s.href}
					aria-current={isActive(s.href) ? 'page' : undefined}
					onclick={(e) => centerInRail(e.currentTarget)}>{s.name}</a
				>
			{/each}
		</div>
		{#if !compact}
			<a class="mini" href={home} aria-hidden="true" tabindex="-1">Times Square Investment Journal</a>
		{/if}
		<a class="search" href={searchHref} aria-current={isActive(searchHref) ? 'page' : undefined}>
			<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></svg>
			<span class="search-text">Search</span>
		</a>
	</div>
</nav>

<style>
	.nav {
		position: sticky;
		top: env(safe-area-inset-top, 0px);
		z-index: 9;
		background: color-mix(in srgb, var(--paper) 92%, transparent);
		backdrop-filter: blur(10px);
		-webkit-backdrop-filter: blur(10px);
		border-top: 4px solid var(--orange);
		border-bottom: 1px solid var(--rule);
	}
	.wrap {
		display: flex;
		align-items: center;
		gap: 4px;
	}
	/* Sections scroll sideways on phones while Search stays put. Lock the vertical axis
	   (overflow-x: auto alone makes it scrollable too, and iOS then lets the links bounce up and
	   down inside the bar), and keep a swipe that reaches the end from dragging the page or
	   triggering back navigation. */
	.links {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 4px;
		overflow-x: auto;
		overflow-y: hidden;
		overscroll-behavior-x: contain;
		scrollbar-width: none;
	}
	.links::-webkit-scrollbar {
		display: none;
	}
	a {
		font: var(--t-ui);
		padding: 15px 14px 13px;
		white-space: nowrap;
		color: var(--ink-2);
		border-bottom: 2px solid transparent;
	}
	.links a:first-child {
		padding-left: 0;
	}
	a:hover {
		color: var(--ink);
	}
	a[aria-current='page'] {
		color: var(--ink);
		border-bottom-color: var(--accent);
	}
	.brand {
		flex: none;
		font: 400 21px/1 var(--f-display);
		letter-spacing: -0.005em;
		color: var(--ink);
		padding: 13px 22px 13px 0;
		margin-right: 18px;
		border-right: 1px solid var(--rule);
	}
	.mini {
		font: 400 17px/1 var(--f-display);
		color: var(--ink);
		opacity: 0;
		pointer-events: none;
		transition: opacity 0.2s;
	}
	.stuck .mini {
		opacity: 1;
		pointer-events: auto;
	}
	.search {
		flex: none;
		display: flex;
		align-items: center;
		gap: 6px;
		padding-right: 0;
	}
	.search svg {
		width: 17px;
		height: 17px;
		fill: none;
		stroke: currentColor;
		stroke-width: 2.2;
		stroke-linecap: round;
	}
	@media (max-width: 1100px) {
		.mini {
			display: none;
		}
		/* Header on inner pages: nameplate and Search on top, the sections in a row of their own. */
		.compact .wrap {
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto;
			grid-template-areas: 'brand search' 'links links';
			gap: 0 12px;
		}
		.compact .brand {
			grid-area: brand;
			justify-self: start;
			padding: 14px 0 12px;
			margin: 0;
			border: 0;
		}
		.compact .search {
			grid-area: search;
		}
		.compact .links {
			grid-area: links;
			border-top: 1px solid var(--rule);
			margin-inline: calc(-1 * var(--gutter)) calc(-1 * var(--gutter-r));
			padding-inline: var(--gutter) var(--gutter-r);
		}
	}
	@media (max-width: 720px) {
		.search-text {
			display: none;
		}
		.nav:not(.compact) .search {
			padding-left: 12px;
			border-left: 1px solid var(--rule);
		}
		/* Two rows would take too much of a phone screen, so the inner-page header scrolls away. */
		.compact {
			position: relative;
		}
		/* The nameplate is about 15 times its font size wide; leave room for the search icon. */
		.compact .brand {
			font-size: clamp(15px, (100vw - 76px) / 15, 19px);
		}
	}
</style>
