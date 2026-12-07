<script lang="ts">
	const email = 'greg.david@journalism.cuny.edu';
</script>

<section class="newsroom" aria-labelledby="h-about">
	<div class="wrap">
		<div>
			<p class="label">About the Journal</p>
			<h2 id="h-about">Reported from a newsroom in Times Square.</h2>
		</div>
		<div>
			<p>
				The Times Square Investment Journal covers companies, markets and personal finance from a
				newsroom in the heart of Manhattan. The Journal is sponsored by the NYC News Service and the
				Craig Newmark Graduate School of Journalism at CUNY.
			</p>
			<p>
				Send comments and story tips to the editor at <a href="mailto:{email}">{email}</a>.
			</p>
		</div>
	</div>
</section>

<style>
	.newsroom {
		background: var(--band);
		color: var(--band-ink);
	}
	.wrap {
		display: grid;
		grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
		gap: 48px;
		padding-block: 56px;
	}
	.label {
		color: var(--orange);
		margin-bottom: 14px;
	}
	h2 {
		font: 400 clamp(30px, 3.4vw, 44px)/1.05 var(--f-display);
	}
	p:not(.label) {
		font-size: 17px;
		line-height: 1.6;
		color: color-mix(in srgb, var(--band-ink) 82%, transparent);
		max-width: 60ch;
	}
	p + p {
		margin-top: 1em;
	}
	a {
		color: var(--band-ink);
		text-decoration: underline;
		text-decoration-color: var(--orange);
		text-decoration-thickness: 1px;
		text-underline-offset: 4px;
		overflow-wrap: anywhere;
	}
	a:hover {
		color: var(--orange);
	}
	@media (max-width: 720px) {
		.wrap {
			grid-template-columns: minmax(0, 1fr);
			gap: 20px;
			padding-block: 44px;
		}
	}
</style>
