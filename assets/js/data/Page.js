import URLHelper from '../helpers/URL.js';

/**
 * Coordinate browser history updates and chromeless page fetches.
 *
 * The module emits lifecycle events so UI components can react to navigation
 * requests and completed loads.
 */
let mostRecentRequest = window.location.href;
let pendingRequest = null;
const clickRequestPrefix = Date.now().toString(36) + Math.random().toString(36).slice(2);
let clickRequestId = 0;

const Page = {
	/**
	 * Request a new page, update browser history state, and emit page events.
	 *
	 * Cancels the previous in-flight request when users navigate rapidly.
	 *
	 * @param {string} url Target URL to request.
	 * @param {string} type Navigation origin (for example `click`, `keyup`, `popstate`).
	 * @returns {void}
	 */
	request (url, type) {
		url = URLHelper.absolutise(url);

		if (pendingRequest !== null) {
			pendingRequest.abort();
		}

		if (type !== 'popstate') {
			if (type === 'keyup' && window.history.state !== null && window.history.state.type === 'keyup') {
				history.replaceState({ url, type: 'keyup' }, null, url);
			} else {
				history.pushState({ url, type, from: mostRecentRequest }, null, url);
			}
		}

		window.dispatchEvent(new CustomEvent('bl:page:request', {
			detail: {
				oldURL: mostRecentRequest,
				newURL: url
			}
		}));
		mostRecentRequest = url;

		const request = new XMLHttpRequest();
		pendingRequest = request;
		const requestURL = new URL(url);
		requestURL.hash = '';
		requestURL.search += requestURL.search ? '&chromeless=1' : '?chromeless=1';
		request.open('GET', requestURL.href, true);
		if (type === 'click') {
			const requestId = `${clickRequestPrefix}-${++clickRequestId}`;
			const controller = navigator.serviceWorker?.controller;
			request.setRequestHeader('X-Blueline-Page-Request', requestId);
			if (controller) {
				// Chromium does not propagate an aborted XHR's signal to the service worker.
				request.addEventListener('abort', function () {
					controller.postMessage({ type: 'cancelPageRequest', requestId });
				});
			}
		}
		request.onload = function () {
			const content = this.response;
			if (pendingRequest === request) {
				window.dispatchEvent(new CustomEvent('bl:page:loaded', {
					detail: {
						URL: url,
						content
					}
				}));
			}
		};
		request.onloadend = function () {
			if (pendingRequest === request) {
				pendingRequest = null;
			}
		};
		request.send();
	}
};

export default Page;
