// Slime Ramen: install as an app (PWA, Dennis 9 Dec 2026). The one copy of the browser side: tools/web_release.sh
// copies it next to the game (the site's play/install.js); the game's page loads it in its head, the landing page as
// play/install.js. The game reads window.slimeInstall through JavaScriptBridge (InstallApp), the landing page listens
// for the 'slimeinstall' event.
(function () {
	var me = document.currentScript ? document.currentScript.src : location.href;
	var s = window.slimeInstall = { prompt: null, installed: false };
	function changed() { window.dispatchEvent(new Event('slimeinstall')); }
	window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); s.prompt = e; changed(); });
	window.addEventListener('appinstalled', function () { s.installed = true; s.prompt = null; changed(); });
	s.standalone = function () {
		var mq = window.matchMedia;
		return (mq && (mq('(display-mode: standalone)').matches || mq('(display-mode: fullscreen)').matches))
			|| navigator.standalone === true;
	};
	s.ios = function () {
		return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
	};
	// 'standalone' (the app itself), 'installed', 'prompt' (the browser's own dialog is ready), 'ios' (Share, then Add
	// to Home Screen) or 'none' (no way to install from here: no prompt yet, a dismissed one, or a browser without).
	s.state = function () {
		if (s.standalone()) return 'standalone';
		if (s.installed) return 'installed';
		if (s.prompt) return 'prompt';
		return s.ios() ? 'ios' : 'none';
	};
	// Keeps the game for offline starts: the service worker next to this file (sw.js).
	s.keep = function () {
		if (!('serviceWorker' in navigator)) return;
		navigator.serviceWorker.register(new URL('sw.js', me).href).catch(function (e) { console.warn('sw', e); });
	};
	// Opens the browser's install dialog; false when there is none. A dismissed dialog is gone until the browser offers
	// a new one, so the button hides.
	s.ask = function () {
		var p = s.prompt;
		if (!p) return false;
		s.prompt = null;
		p.prompt();
		p.userChoice.then(function (c) {
			if (c && c.outcome === 'accepted') {
				s.installed = true;
				s.keep();
			}
			changed();
		});
		changed();
		return true;
	};
	// An app left open for days still looks for a new build each time it comes back to the front.
	document.addEventListener('visibilitychange', function () {
		if (document.visibilityState !== 'visible' || !('serviceWorker' in navigator)) return;
		navigator.serviceWorker.getRegistration(new URL('./', me).href).then(function (r) {
			if (r) r.update().catch(function () {});
		});
	});
})();
