<script lang="ts">
	import type { Post } from '#lib/site.ts';

	let { posts }: { posts: Post[] } = $props();

	// One entry per symbol, so a two-company story shows both tickers on the tape.
	const items = $derived(
		posts.flatMap((p) => p.tickers.map((sym) => ({ sym, text: p.tape, href: p.href })))
	);
</script>

{#if items.length}
	<section class="ticker" aria-label="Companies in this edition">
		<div class="tag"><span>In this edition</span></div>
		<div class="tape">
			<div class="track">
				{#each [false, true] as copy (copy)}
					<div class="run" aria-hidden={copy || undefined}>
						{#each items as it (it.sym + it.href)}
							<a href={it.href} tabindex={copy ? -1 : undefined}>
								<b>{it.sym}</b><span>{it.text}</span>
							</a>
						{/each}
					</div>
				{/each}
			</div>
		</div>
	</section>
{/if}

<style>
	.ticker {
		background: var(--band);
		color: var(--band-ink);
		overflow: hidden;
		display: flex;
		align-items: stretch;
	}
	.tag {
		flex: none;
		display: flex;
		align-items: center;
		padding: 0 18px 0 var(--gutter);
		font: var(--t-label);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--band);
		background: var(--orange);
	}
	.tape {
		overflow: hidden;
		flex: 1;
		min-width: 0;
	}
	.track {
		display: flex;
		width: max-content;
		animation: tape 70s linear infinite;
	}
	.tape:hover .track,
	.tape:focus-within .track {
		animation-play-state: paused;
	}
	.run {
		display: flex;
	}
	a {
		display: inline-flex;
		align-items: baseline;
		gap: 10px;
		padding: 12px 22px;
		font: var(--t-meta);
		white-space: nowrap;
		color: var(--band-ink);
		border-right: 1px solid rgba(255, 255, 255, 0.1);
	}
	b {
		font: var(--t-label);
		letter-spacing: 0.04em;
		color: var(--orange);
	}
	a:hover span {
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	@keyframes tape {
		to {
			transform: translateX(-50%);
		}
	}
	/* On phones the label would take a third of the width; a strip of orange keeps the look. */
	@media (max-width: 600px) {
		.tag {
			width: 6px;
			padding: 0;
		}
		.tag span {
			display: none;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.tape {
			overflow-x: auto;
		}
		.track {
			animation: none;
		}
		.run[aria-hidden] {
			display: none;
		}
	}
</style>
