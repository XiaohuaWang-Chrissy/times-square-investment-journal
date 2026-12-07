<script lang="ts">
	import { onMount } from 'svelte';
	import { todayInNewYork, url } from '#lib/site.ts';

	// Front page only; other pages get the compact header in SiteNav.
	let { stuck = $bindable(false) }: { stuck?: boolean } = $props();

	// Today's date in New York. Pages are prerendered, so the browser refreshes it on load
	// and keeps it current past midnight for tabs left open.
	let today = $state(todayInNewYork());
	let mast: HTMLElement;

	onMount(() => {
		today = todayInNewYork();
		const tick = setInterval(() => (today = todayInNewYork()), 60_000);
		const io = new IntersectionObserver(([e]) => (stuck = !e.isIntersecting));
		io.observe(mast);
		return () => {
			clearInterval(tick);
			io.disconnect();
		};
	});
</script>

<header class="mast" bind:this={mast}>
	<div class="wrap">
		<a class="wordmark" href={url('/')} aria-label="Times Square Investment Journal, home">
			<span class="first">Times Square</span>
			<span>Investment <em>Journal</em></span>
		</a>
		<div class="side">
			<p class="tagline">A take on business from Times Square</p>
			<p class="dateline">{today}</p>
			<p class="sponsor">Sponsored by NYC News Service and CUNY Newmark J&#8209;School</p>
		</div>
	</div>
</header>

<style>
	.mast .wrap {
		display: grid;
		grid-template-columns: 1fr auto;
		align-items: end;
		gap: 24px;
		padding-block: 36px 20px;
	}
	.wordmark {
		font-family: var(--f-display);
		font-size: clamp(30px, 6.4vw + 12px, 84px);
		line-height: 0.92;
		letter-spacing: -0.015em;
	}
	.wordmark span {
		display: block;
	}
	/* Optical alignment: the T's stem sits well inside its crossbar, so with both lines set flush
	   left "Times" looks indented. Hang the first line until the T's stem stands over the I's. */
	.wordmark .first {
		margin-left: -0.19em;
	}
	.wordmark em {
		font-style: normal;
		color: var(--accent);
	}
	.side {
		text-align: right;
		display: grid;
		gap: 2px;
		padding-bottom: 4px;
	}
	/* All three lines in the text serif, like a printed masthead: the motto in italic, then the
	   date and the sponsors in small upright type. */
	.tagline {
		font: italic 400 19px/1.3 var(--f-text);
		color: var(--ink-2);
		margin-bottom: 6px;
	}
	.dateline,
	.sponsor {
		font: 400 15px/1.4 var(--f-text);
		text-wrap: balance;
	}
	.dateline {
		color: var(--ink);
	}
	.sponsor {
		color: var(--muted);
	}
	@media (max-width: 720px) {
		.mast .wrap {
			grid-template-columns: minmax(0, 1fr);
			gap: 14px;
			padding-block: 24px 16px;
		}
		.side {
			text-align: left;
		}
		.tagline {
			font-size: 17px;
			margin-bottom: 4px;
		}
	}
</style>
