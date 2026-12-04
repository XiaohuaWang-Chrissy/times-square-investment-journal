#!/usr/bin/env node
// Import stories that reporters submitted through the Google Form.
//
//   npm run import:form            # reads the responses Sheet, published as CSV
//   npm run import:form -- --csv path/to/test.csv
//
// The responses sheet is published as CSV (File → Share → Publish to web); its link lives in
// submissions.config.json. Each row becomes a story in src/lib/data/submissions.json. Rows are
// stories the teacher has already edited, so everything in the tab is published.
//
// Story text: a Google Doc link (shared "Anyone with the link") is converted to HTML, keeping
// paragraphs, headings, lists, links, bold/italic and images; pasted text becomes paragraphs.
// Photos: Drive links from the form's file upload (folder shared "Anyone with the link").
// Every image is saved under static/img/form/, so nothing depends on Google links later.

import { mkdir, readFile, readdir, rm, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'node-html-parser';
import sharp from 'sharp';
import { DATA, ROOT, decode, stripTags } from './shared.mjs';

const IMG_DIR = path.join(ROOT, 'static/img/form');
const OUT = path.join(DATA, 'submissions.json');
// Overridable so the script can be tested against a local server.
const DOCS = process.env.DOCS_BASE ?? 'https://docs.google.com';
const DRIVE = process.env.DRIVE_BASE ?? 'https://drive.google.com';

const SECTIONS = {
	'company insights': 'companies',
	stocks: 'stocks-2',
	earnings: 'earnings',
	previews: 'previews',
	'personal finance': 'personal-finance'
};

/** URL slug from a headline; long ones are cut at a word boundary near 80 characters. */
export function slugify(s) {
	const slug = decode(s)
		.toLowerCase()
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.replace(/['’]/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '');
	return slug.length <= 80 ? slug : slug.slice(0, 80).replace(/-[^-]*$/, '');
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------- CSV ----------
export function parseCsv(text) {
	const rows = [];
	let row = [];
	let field = '';
	let quoted = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (quoted) {
			if (c === '"' && text[i + 1] === '"') (field += '"'), i++;
			else if (c === '"') quoted = false;
			else field += c;
		} else if (c === '"') quoted = true;
		else if (c === ',') row.push(field), (field = '');
		else if (c === '\n' || c === '\r') {
			if (c === '\r' && text[i + 1] === '\n') i++;
			row.push(field), rows.push(row), (row = []), (field = '');
		} else field += c;
	}
	if (field || row.length) row.push(field), rows.push(row);
	return rows.filter((r) => r.some((f) => f.trim()));
}

/** Find columns by what their question says, so small wording changes in the form don't matter. */
function columns(header) {
	const find = (...words) => header.findIndex((h) => words.some((w) => h.toLowerCase().includes(w)));
	const photo = header.findIndex((h) => /photo|image|picture|配图/i.test(h) && !/caption|credit|说明/i.test(h));
	return {
		time: find('timestamp', 'time stamp', 'submitted', 'date', '时间', '日期'),
		title: find('headline', 'title', '标题'),
		author: find('author', 'byline', '作者'),
		body: find('story', 'body', 'text', 'article', '正文'),
		photo,
		caption: find('caption', 'credit', '说明'),
		tickers: find('ticker'),
		sections: find('section', '栏目'),
		edited: find('edited', 'lock', 'final')
	};
}

const isTrue = (v) => /^(true|yes|y|1)$/i.test((v ?? '').trim());

/** "11/10/2026 14:03:22" (US Sheets) or "2026-11-10 14:03:22" → "2026-11-10"; null if neither. */
function sheetDate(value) {
	const us = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
	if (us) return `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`;
	// Sheets in Chinese locale write "2026-12-3 下午09:43:20": month and day aren't zero-padded.
	const iso = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
	return iso ? `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}` : null;
}

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

/**
 * Ticker symbols from the form field. "cost, DASH" is a list, so every entry counts; a field that
 * reads like a sentence ("UBER Reckons with Driver…", pasted by mistake) keeps only the words
 * typed in capitals.
 */
export function tickerList(field) {
	const words = field.split(/[\s,;/]+/).filter(Boolean);
	const sentence = words.length > 4 || words.some((w) => /^[A-Z][a-z]/.test(w));
	const symbols = sentence ? words.filter((w) => /^[A-Z.]{1,6}$/.test(w)) : words.map((w) => w.toUpperCase());
	return [...new Set(symbols.filter((w) => /^[A-Z.]{1,6}$/.test(w)))];
}

// ---------- downloads ----------
const exists = (f) => access(f).then(() => true, () => false);

/**
 * Download a photo and make it web-ready: phone photos arrive at 4000+ px and several MB, in
 * Display P3 with an embedded HDR gain map that makes them glare on HDR screens. Re-encoding
 * to sRGB at most 1800 px drops the gain map and other metadata (after applying EXIF rotation).
 * Images with transparency stay PNG; everything else becomes JPEG.
 */
async function saveImage(url, name) {
	for (const ext of ['jpg', 'png']) if (await exists(path.join(IMG_DIR, `${name}.${ext}`))) return `/img/form/${name}.${ext}`;
	let img;
	let hasAlpha;
	try {
		({ img, hasAlpha } = await readImage(url));
	} catch (e) {
		// iPhone HEIC photos (and other formats sharp can't decode) come from Drive as
		// application/octet-stream. Drive renders its own JPEG of them, so use that instead.
		const id = url.startsWith(DRIVE) && driveId(url);
		if (!id) throw e;
		({ img, hasAlpha } = await readImage(`${DRIVE}/thumbnail?id=${id}&sz=w1800`).catch(() => {
			throw new Error(`${e.message}; Drive couldn't convert it either, please upload a JPEG or PNG`);
		}));
	}
	img = img.rotate().resize({ width: 1800, height: 1800, fit: 'inside', withoutEnlargement: true }).toColourspace('srgb');
	const ext = hasAlpha ? 'png' : 'jpg';
	const data = hasAlpha ? await img.png({ compressionLevel: 9 }).toBuffer() : await img.jpeg({ quality: 82, mozjpeg: true }).toBuffer();
	await mkdir(IMG_DIR, { recursive: true });
	await writeFile(path.join(IMG_DIR, `${name}.${ext}`), data);
	return `/img/form/${name}.${ext}`;
}

async function readImage(url) {
	const res = await fetch(url);
	const type = (res.headers.get('content-type') ?? '').split(';')[0];
	if (!res.ok || !type.startsWith('image/')) throw new Error(`not an image (HTTP ${res.status}, ${type || 'no type'})`);
	try {
		const img = sharp(Buffer.from(await res.arrayBuffer()), { animated: false });
		const { hasAlpha, compression } = await img.metadata();
		if (compression === 'hevc') throw new Error('HEIC'); // sharp's prebuilt binaries can't decode HEVC
		return { img, hasAlpha };
	} catch {
		throw new Error(`can't read this ${type} file`);
	}
}

const driveId = (link) => link.match(/[?&]id=([\w-]+)/)?.[1] ?? link.match(/\/d\/([\w-]+)/)?.[1] ?? null;

/**
 * Whether two saved images (site paths like /img/form/x.jpg) show the same picture, even when
 * downloaded twice at different sizes: compares a 64-bit "difference hash" of each.
 */
async function samePicture(a, b) {
	const hash = async (p) => {
		const px = await sharp(path.join(ROOT, 'static', p)).resize(9, 8, { fit: 'fill' }).grayscale().raw().toBuffer();
		return Array.from({ length: 64 }, (_, i) => px[Math.floor(i / 8) * 9 + (i % 8)] > px[Math.floor(i / 8) * 9 + (i % 8) + 1]);
	};
	try {
		const [x, y] = await Promise.all([hash(a), hash(b)]);
		return x.filter((bit, i) => bit !== y[i]).length <= 6;
	} catch {
		return false;
	}
}

// ---------- embeds ----------
// Datawrapper's own script for resizing its charts to fit their content.
const DATAWRAPPER_RESIZE =
	'<script type="text/javascript">!function(){"use strict";window.addEventListener("message",(function(a){if(void 0!==a.data["datawrapper-height"]){var e=document.querySelectorAll("iframe");for(var t in a.data["datawrapper-height"])for(var r=0;r<e.length;r++)if(e[r].contentWindow===a.source){var i=a.data["datawrapper-height"][t]+"px";e[r].style.height=i}}}))}();</script>';

const onlyUrl = (t) => /^https?:\/\/\S+$/.test(t);

/**
 * A story line that stands for something other than a paragraph, or null for an ordinary one.
 * Charts and videos are rebuilt from their IDs (never from pasted HTML), so a submission can't
 * put arbitrary code on the site. Returns '' for leftover pieces of pasted embed code.
 */
async function specialBlock(line, nextImage, warn) {
	const t = decode(line).trim();
	const pastedCode = /<iframe\b/i.test(t);

	const dw = t.match(/datawrapper\.dwcdn\.net\/([A-Za-z0-9]{5})\/(\d+)/) ?? t.match(/datawrapper\.de\/_\/([A-Za-z0-9]{5})/);
	if (dw && (pastedCode || onlyUrl(t))) {
		const title = esc(t.match(/\btitle="([^"]*)"/)?.[1] ?? 'Chart');
		const height = Number(t.match(/\bheight="(\d+)"/)?.[1]) || 400;
		return `<iframe title="${title}" aria-label="${title}" id="datawrapper-chart-${dw[1]}" src="https://datawrapper.dwcdn.net/${dw[1]}/${dw[2] ?? 1}/" scrolling="no" frameborder="0" style="width: 0; min-width: 100% !important; border: none;" height="${height}" data-external="1"></iframe>${DATAWRAPPER_RESIZE}`;
	}
	const fl = t.match(/(?:public\.flourish\.studio|flo\.uri\.sh)\/(visualisation|story)\/(\d+)/);
	if (fl && (pastedCode || onlyUrl(t)))
		return `<iframe title="Interactive graphic" src="https://flo.uri.sh/${fl[1]}/${fl[2]}/embed" scrolling="no" frameborder="0" style="width: 100%; border: none;" height="520"></iframe>`;
	const yt = t.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{11})/);
	if (yt && (pastedCode || onlyUrl(t)))
		return `<iframe title="Video" src="https://www.youtube-nocookie.com/embed/${yt[1]}" frameborder="0" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe>`;

	// Generic iframe pasted as HTML in a story line.
	if (pastedCode) {
		const srcAttr = t.match(/\bsrc\s*=\s*(["'])(.*?)\1/i)?.[2] ?? t.match(/\bsrc\s*=\s*([^\s>]+)/i)?.[1] ?? '';
		const src = srcAttr.startsWith('//') ? `https:${srcAttr}` : srcAttr;
		if (/^https?:\/\//i.test(src)) {
			const title = esc(t.match(/\btitle\s*=\s*(["'])(.*?)\1/i)?.[2] ?? 'Embedded content');
			const height = Math.max(180, Number(t.match(/\bheight\s*=\s*(["']?)(\d{2,4})\1/i)?.[2]) || 520);
			return `<iframe title="${title}" src="${esc(src)}" loading="lazy" frameborder="0" style="width: 100%; border: none;" height="${height}"></iframe>`;
		}
		warn('an iframe was skipped because its src was missing or not an http(s) URL');
		return '';
	}

	// A Google Drive link to a photo, on its own line, becomes a photo in the story.
	if (onlyUrl(t) && /drive\.google\.com\//.test(t) && driveId(t)) {
		try {
			return `<figure><img src="${await nextImage(`${DRIVE}/uc?export=download&id=${driveId(t)}`)}" alt="" /></figure>`;
		} catch (e) {
			warn(`a photo link in the story was skipped (${e.message}); share the photo as "Anyone with the link"`);
			return '';
		}
	}
	// The rest of a pasted embed code (its <script> part, or an embed we don't support).
	if (pastedCode || /<\/?script\b/i.test(t) || /^!function\(\)/.test(t)) return '';
	return null;
}

// ---------- story text ----------
/** Pasted story text → paragraphs, with links, charts, videos and Drive photos on their own lines. */
export async function textToHtml(text, saveImg = async () => '', warn = () => {}) {
	const safeHref = (href) => {
		const h = decode(href).trim();
		return /^(https?:\/\/|mailto:)/i.test(h) ? h : null;
	};
	const linkify = (s) => {
		const placeholders = [];
		const keep = (html) => {
			const token = `__LINK_${placeholders.length}__`;
			placeholders.push({ token, html });
			return token;
		};

		// Accept raw HTML links from pasted text, but only keep safe href schemes.
		let t = s.replace(/<a\b[^>]*\bhref\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi, (_, _q, href, label) => {
			const ok = safeHref(href);
			if (!ok) return stripTags(label || '');
			return keep(`<a href="${esc(ok)}">${esc(stripTags(label || ok).trim() || ok)}</a>`);
		});

		// Also accept Markdown links: [label](https://example.com)
		t = t.replace(/\[([^\]]+)]\((https?:\/\/[^)\s]+)\)/g, (_, label, href) => {
			const ok = safeHref(href);
			if (!ok) return label;
			return keep(`<a href="${esc(ok)}">${esc(label.trim() || ok)}</a>`);
		});

		t = esc(t).replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)"']/g, (u) => `<a href="${u}">${u}</a>`);
		for (const { token, html } of placeholders) t = t.replace(token, html);
		return t;
	};
	let n = 0;
	const out = [];
	for (const line of text.split(/\n+/).map((p) => p.trim()).filter(Boolean)) {
		const special = await specialBlock(line, (url) => saveImg(url, ++n), warn);
		if (special === null) out.push(`<p>${linkify(line)}</p>`);
		else if (special) out.push(special);
	}
	return out.join('\n');
}

/** Google Docs' HTML export → the site's article HTML. `saveImg(src, n)` returns a local path. */
export async function cleanGoogleDoc(html, saveImg, warn = () => {}) {
	const root = parse(html);
	// Docs marks bold and italic with generated classes (.c3{font-weight:700}).
	const css = root.querySelectorAll('style').map((s) => s.text).join('\n');
	const bold = new Set();
	const italic = new Set();
	for (const m of css.matchAll(/\.([\w-]+)\{([^}]*)\}/g)) {
		if (/font-weight:\s*(700|bold)/.test(m[2])) bold.add(m[1]);
		if (/font-style:\s*italic/.test(m[2])) italic.add(m[1]);
	}
	let imgCount = 0;
	const figures = [];

	async function inline(node) {
		if (node.nodeType === 3) return esc(decode(node.rawText));
		const tag = node.rawTagName?.toLowerCase();
		if (tag === 'img') {
			const local = await saveImg(node.getAttribute('src'), ++imgCount);
			const alt = esc(node.getAttribute('alt') ?? '');
			figures.push(`<figure><img src="${local}" alt="${alt}" /></figure>`);
			return '';
		}
		if (tag === 'br') return '<br>';
		if (tag === 'sup' && node.querySelectorAll('a').some((a) => /^#cmnt/.test(a.getAttribute('href') ?? ''))) return ''; // comment markers
		let inner = '';
		for (const c of node.childNodes) inner += await inline(c);
		if (!inner.trim()) return inner;
		if (tag === 'a') {
			let href = node.getAttribute('href') ?? '';
			if (href.startsWith('#')) return inner; // footnote or comment anchors
			const q = href.match(/^https:\/\/www\.google\.com\/url\?q=([^&]+)/);
			if (q) href = decodeURIComponent(q[1]);
			return `<a href="${esc(href)}">${inner}</a>`;
		}
		const classes = (node.getAttribute('class') ?? '').split(/\s+/);
		if (tag === 'b' || tag === 'strong' || classes.some((c) => bold.has(c))) inner = `<strong>${inner}</strong>`;
		if (tag === 'i' || tag === 'em' || classes.some((c) => italic.has(c))) inner = `<em>${inner}</em>`;
		return inner;
	}

	const out = [];
	async function block(node) {
		const tag = node.rawTagName?.toLowerCase();
		if (!tag) return;
		// Comments the teacher left in the Doc are exported at the bottom, each starting with an
		// anchor id="cmnt1"; leave them out. (In-text markers use id="cmnt_ref1" and are dropped inline.)
		const isComment = (el) => /^cmnt\d/.test(el.getAttribute?.('id') ?? '');
		if (isComment(node) || node.querySelectorAll?.('a').some(isComment)) return;
		if (tag === 'p' || /^h[1-6]$/.test(tag)) {
			const html = (await inline(node)).replace(/(<br>\s*)+$/, '').trim();
			const text = stripTags(html);
			// A chart, video or Drive photo link (or pasted embed code) on its own line.
			const special = tag === 'p' && text ? await specialBlock(text, (url) => saveImg(url, ++imgCount), warn) : null;
			if (special !== null) {
				if (special) out.push(special);
				out.push(...figures.splice(0));
				return;
			}
			// Doc headings become the article's subheads: Heading 1–2 → h2, smaller → h3.
			const as = tag === 'p' ? 'p' : tag === 'h1' || tag === 'h2' ? 'h2' : 'h3';
			if (text) out.push(`<${as}>${html}</${as}>`);
			out.push(...figures.splice(0));
		} else if (tag === 'ul' || tag === 'ol') {
			const items = [];
			for (const li of node.querySelectorAll('li')) items.push(`<li>${(await inline(li)).trim()}</li>`);
			out.push(`<${tag}>${items.join('')}</${tag}>`, ...figures.splice(0));
		} else if (tag === 'table') {
			const rows = [];
			for (const tr of node.querySelectorAll('tr')) {
				const cells = [];
				for (const td of tr.querySelectorAll('td, th')) cells.push(`<td>${(await inline(td)).trim()}</td>`);
				rows.push(`<tr>${cells.join('')}</tr>`);
			}
			out.push(`<table>${rows.join('')}</table>`, ...figures.splice(0));
		} else if (tag !== 'hr' && tag !== 'style' && tag !== 'script') {
			for (const c of node.childNodes) await block(c);
		}
	}
	for (const c of (root.querySelector('body') ?? root).childNodes) await block(c);
	return out.join('\n');
}

// ---------- main ----------
async function main() {
	const argv = process.argv.slice(2);
	const csvArg = argv[argv.indexOf('--csv') + 1];
	let csv;
	if (argv.includes('--csv')) csv = await readFile(csvArg, 'utf8');
	else {
		const { sheetCsvUrl } = JSON.parse(await readFile(path.join(ROOT, 'submissions.config.json'), 'utf8'));
		if (!sheetCsvUrl) throw new Error('No Sheet link yet: put the published CSV link in submissions.config.json.');
		const res = await fetch(sheetCsvUrl);
		if (!res.ok) throw new Error(`Couldn't read the Sheet (HTTP ${res.status}). Is the tab still published to the web?`);
		csv = await res.text();
	}

	const [header, ...rows] = parseCsv(csv);
	const col = columns(header);
	for (const need of ['title', 'author', 'body']) if (col[need] < 0) throw new Error(`The Sheet has no "${need}" column. Headers: ${header.join(' | ')}`);

	const archive = JSON.parse(await readFile(path.join(DATA, 'posts.json'), 'utf8'));
	// Without a usable timestamp, a story keeps the date it got when first imported.
	const previous = JSON.parse(await readFile(OUT, 'utf8').catch(() => '{"posts":[],"authors":{}}'));
	const firstImported = new Map(previous.posts.map((p) => [p.slug, p.date]));
	const previousBySlug = new Map(previous.posts.map((p) => [p.slug, p]));
	const taxonomy = JSON.parse(await readFile(path.join(DATA, 'taxonomy.json'), 'utf8'));
	const taken = new Set(archive.map((p) => p.slug));
	// Match form names to existing archive authors, including names fixed by hand in editorial.json
	// (some WordPress accounts only had a username, e.g. "chrissywang70" → "Chrissy Wang").
	const editorial = JSON.parse(await readFile(path.join(DATA, 'editorial.json'), 'utf8'));
	const authorByName = new Map([
		...Object.entries(taxonomy.authors).map(([slug, a]) => [a.name.trim().toLowerCase(), slug]),
		...Object.entries(editorial.names?.authors ?? {}).map(([slug, name]) => [name.trim().toLowerCase(), slug])
	]);

	const posts = [];
	const authors = { ...(previous.authors ?? {}) };
	const problems = [];
	let skippedEdited = 0;
	for (const row of rows) {
		const get = (k) => (col[k] >= 0 ? (row[col[k]] ?? '').trim() : '');
		const title = get('title');
		if (!title) continue;
		const lockSlug = slugify(title);
		if (col.edited >= 0 && isTrue(get('edited'))) {
			skippedEdited++;
			if (taken.has(lockSlug)) continue;
			const keep = previousBySlug.get(lockSlug);
			if (keep) {
				posts.push(keep);
				taken.add(keep.slug);
			} else {
				problems.push(`"${title}": EDITED=true but no existing local story with slug "${lockSlug}" to keep.`);
			}
			continue;
		}
		let slug = slugify(title);
		for (let n = 2; taken.has(slug); n++) slug = `${slugify(title)}-${n}`;
		taken.add(slug);

		const name = get('author').replace(/^by:?\s+/i, '');
		const authorSlug = authorByName.get(name.toLowerCase()) ?? slugify(name);
		authors[authorSlug] = { name };

		let content = '';
		const body = get('body');
		const inlineImage = (src, n) => saveImage(src, `${slug}-${n}`);
		const warn = (message) => problems.push(`"${title}": ${message}`);
		const docId = body.match(/docs\.google\.com\/document\/d\/([\w-]+)/)?.[1];
		try {
			if (docId) {
				const res = await fetch(`${DOCS}/document/d/${docId}/export?format=html`);
				const html = await res.text();
				if (!res.ok || /accounts\.google\.com|ServiceLogin/.test(res.url + html.slice(0, 2000)))
					throw new Error('the Google Doc isn’t shared as "Anyone with the link"');
				content = await cleanGoogleDoc(html, inlineImage, warn);
			} else content = await textToHtml(body, inlineImage, warn);
		} catch (e) {
			problems.push(`"${title}": story text skipped, ${e.message}`);
			continue;
		}

		let image = null;
		let imageAlt = null;
		const photoId = get('photo') && driveId(get('photo').split(',')[0]);
		if (photoId) {
			try {
				image = await saveImage(`${DRIVE}/uc?export=download&id=${photoId}`, slug);
			} catch (e) {
				problems.push(`"${title}": photo skipped, ${e.message}; share the form's upload folder as "Anyone with the link"`);
			}
		}
		// An image placed at the very top of the Google Doc is the story's photo, unless one was
		// uploaded. If the uploaded photo is that same picture, drop the copy from the story so it
		// doesn't appear twice; a different picture stays in the story.
		const lead = content.match(/^<figure><img src="([^"]+)" alt="([^"]*)" \/><\/figure>\n?/);
		if (lead && !image) {
			image = lead[1];
			imageAlt = lead[2] || null;
			content = content.slice(lead[0].length);
		} else if (lead && (await samePicture(image, lead[1]))) {
			imageAlt = lead[2] || null;
			content = content.slice(lead[0].length);
		}

		// Summary from the paragraphs only, so subheads and list items don't run into it.
		const words = stripTags((content.match(/<p>[\s\S]*?<\/p>/g) ?? [content]).join(' ')).split(' ');
		posts.push({
			id: null,
			slug,
			date: sheetDate(get('time')) ?? firstImported.get(slug) ?? today(),
			title,
			author: authorSlug,
			categories: [
				'news',
				...get('sections')
					.split(',')
					.map((s) => SECTIONS[s.trim().toLowerCase()])
					.filter(Boolean)
			],
			excerpt: words.length > 55 ? words.slice(0, 55).join(' ') + '…' : words.join(' '),
			content,
			image,
			imageAlt,
			// The site prints "Photo: …" itself, so drop one the reporter typed.
			imageCredit: get('caption').replace(/^(photo|image)s?\s*(by|credit)?\s*:?\s*/i, '') || null,
			tickers: tickerList(get('tickers'))
		});
	}

	await writeFile(
		OUT,
		JSON.stringify(
			{
				_note: 'Generated by scripts/import-form.mjs from the Google Form responses. Rows marked EDITED=true are skipped and keep their existing local version by slug.',
				authors,
				posts
			},
			null,
			'\t'
		) + '\n'
	);
	// Remove photos of stories that were deleted from the Sheet, so they aren't published anyway.
	const used = new Set(posts.flatMap((p) => [p.image, ...[...p.content.matchAll(/src="([^"]+)"/g)].map((m) => m[1])]));
	const stale = (await readdir(IMG_DIR).catch(() => [])).filter((f) => !used.has(`/img/form/${f}`));
	for (const f of stale) await rm(path.join(IMG_DIR, f));

	console.log(`Imported ${posts.length} submitted ${posts.length === 1 ? 'story' : 'stories'}.`);
	if (col.edited >= 0) console.log(`Skipped ${skippedEdited} row${skippedEdited === 1 ? '' : 's'} marked EDITED=true.`);
	if (stale.length) console.log(`Removed ${stale.length} photo${stale.length === 1 ? '' : 's'} no longer used by any story.`);
	if (problems.length) console.log(`Needs attention:\n  ${problems.join('\n  ')}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	main().catch((e) => {
		console.error(e.message || e);
		process.exit(1);
	});
}
