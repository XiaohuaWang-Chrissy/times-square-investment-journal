<script lang="ts">
	import { formatDate, type Post } from '#lib/site.ts';

	let { posts, title = 'Latest from the newsroom' }: { posts: Post[]; title?: string } = $props();
</script>

<aside class="latest" aria-labelledby="h-latest">
	<h2 id="h-latest" class="label">{title}</h2>
	<ol>
		{#each posts as p (p.href)}
			<li class="story">
				<h3><a class="headline-link" href={p.href}>{p.title}</a></h3>
				<time class="meta" datetime={p.date}>{formatDate(p.date)}</time>
			</li>
		{/each}
	</ol>
</aside>

<style>
	.latest {
		background: var(--surface);
		border: 1px solid var(--rule);
		padding: 22px 22px 8px;
		align-self: start;
	}
	h2 {
		margin-bottom: 14px;
	}
	ol {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: grid;
		gap: 6px;
		padding-block: 14px;
		border-top: 1px solid var(--rule);
	}
	h3 {
		font: 400 18px/1.2 var(--f-display);
	}
</style>
