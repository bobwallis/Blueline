import LocalStorage from '../helpers/LocalStorage.js';
import URLHelper from '../helpers/URL.js';

/**
 * Let users star favourite methods (stored in localStorage) and list them on the methods pages.
 */

const storageKey = 'starred_methods';

function methodURL (url) {
	return `${URLHelper.baseURL}methods/view/${encodeURIComponent(url)}`;
}

/**
 * Read the starred list.
 *
 * @returns {Array<{url: string, title: string}>}
 */
function getStarred () {
	try {
		const list = LocalStorage.getItem(storageKey);
		return Array.isArray(list) ? list : [];
	} catch (e) {
		return [];
	}
}

/**
 * Add the star toggle to the method page tab bar.
 *
 * @param {?HTMLElement} tabBar Method tab bar, if present.
 * @param {Array<{url: string, title: string}>} list Starred methods.
 * @returns {void}
 */
function addStarTab (tabBar, list) {
	if (!tabBar) {
		return;
	}
	const match = location.pathname.match(/\/methods\/view\/([^/.]+)/);
	const heading = document.querySelector('header.section h1');
	if (!match || !heading || tabBar.querySelector('.star')) {
		return;
	}

	const url = decodeURIComponent(match[1]);
	const title = heading.textContent.trim();
	const li = document.createElement('li');
	li.className = 'star';
	// Marked external so TabBar never treats the star as a content tab.
	li.setAttribute('data-external', 'true');
	li.setAttribute('role', 'button');

	const render = function (starredList) {
		const starred = starredList.some((m) => m.url === url);
		li.classList.toggle('starred', starred);
		li.setAttribute('aria-pressed', starred ? 'true' : 'false');
		li.title = starred ? 'Remove from starred methods' : 'Add to starred methods';
	};
	li.addEventListener('click', function () {
		const list = getStarred();
		const index = list.findIndex((m) => m.url === url);
		if (index === -1) {
			list.push({ url: url, title: title });
		} else {
			list.splice(index, 1);
		}
		LocalStorage.setItem(storageKey, list);
		render(list);
	});
	render(list);
	tabBar.appendChild(li);
}

/**
 * Fill any starred-methods placeholder with the user's list.
 *
 * @param {NodeListOf<Element>} containers Starred-method placeholders.
 * @param {Array<{url: string, title: string}>} list Starred methods.
 * @returns {void}
 */
function renderStarredLists (containers, list) {
	for (let i = 0; i < containers.length; i++) {
		const el = containers[i];
		el.hidden = list.length === 0;
		if (list.length === 0) {
			continue;
		}

		const heading = document.createElement('div');
		heading.className = 'category-heading';
		heading.innerHTML = '<h2>Starred Methods</h2>';
		const ul = document.createElement('ul');
		ul.className = 'method-list';
		const starred = !el.closest('[data-plain]');
		list.forEach(function (m) {
			const li = document.createElement('li');
			li.classList.toggle('starred', starred);
			const a = document.createElement('a');
			a.href = methodURL(m.url);
			a.textContent = m.title;
			li.appendChild(a);
			ul.appendChild(li);
		});
		el.appendChild(heading);
		el.appendChild(ul);
	}
}

/**
 * Flag starred methods in search and discover lists so CSS can show a star beside them.
 *
 * @param {NodeListOf<Element>} items Method list items.
 * @param {Array<{url: string, title: string}>} list Starred methods.
 * @returns {void}
 */
function markStarredListItems (items, list) {
	if (items.length === 0) {
		return;
	}
	const starredUrls = new Set(list.map((m) => methodURL(m.url)));
	items.forEach(function (li) {
		if (starredUrls.size === 0) {
			li.classList.remove('starred');
			return;
		}
		const a = li.querySelector('a');
		li.classList.toggle('starred', !!a && !li.closest('[data-plain]') && starredUrls.has(a.href));
	});
}

/**
 * Apply star UI to the current page.
 *
 * @returns {void}
 */
function update () {
	const tabBar = document.getElementById('method_tabBar_');
	const containers = document.querySelectorAll('.starred-methods');
	// Remove generated lists before selecting items, so they are not marked twice.
	containers.forEach((container) => {
		container.textContent = '';
	});
	const items = document.querySelectorAll('.method-list li, section.search li');
	if (!tabBar && containers.length === 0 && items.length === 0) {
		return;
	}
	const list = getStarred();
	addStarTab(tabBar, list);
	markStarredListItems(items, list);
	renderStarredLists(containers, list);
}

update();
window.addEventListener('bl:page:finished', update);
