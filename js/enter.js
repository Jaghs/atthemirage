// The way in: a sun under the title. Pressed, it swells until it fills the screen,
// and what's inside it is the gallery's sky, so the gallery simply carries on.
(function () {
    const link = document.querySelector('.enter');
    if (!link) return;
    // On your own computer there's no web server to find "gallery", so link
    // straight to the file there. The real site keeps the clean address.
    const live = location.hostname.endsWith('atthemirage.com');
    if (!live) link.setAttribute('href', 'gallery.html');

    const DURATION = 1000;
    // The version tag added when the site is published (see site.yml), so the
    // gallery's files are fetched ahead of time under the same name the gallery uses
    const script = document.currentScript;
    const version = ((script && script.src.match(/\?v=[a-z0-9]+/)) || [''])[0];

    link.addEventListener('click', (event) => {
        // Let ctrl/cmd/shift-clicks open a new tab or window as usual.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        if (!window.mirage) return; // no animated background: just follow the link
        event.preventDefault();
        document.body.classList.add('is-leaving');
        window.mirage.openSun(DURATION).then(() => {
            window.mirage.handoff();
            window.location.href = link.href;
        });
    });

    // It answers at once: bigger when it's pointed at, a bit smaller when pressed
    let over = false;
    const swell = (to) => window.mirage && window.mirage.swell(to);
    link.addEventListener('pointerenter', (event) => {
        over = event.pointerType === 'mouse';
        if (over) swell(1.12);
    });
    link.addEventListener('pointerleave', () => {
        over = false;
        swell(1);
    });
    link.addEventListener('pointerdown', () => swell(0.94));
    link.addEventListener('pointerup', () => swell(over ? 1.12 : 1));
    link.addEventListener('pointercancel', () => swell(1));
    link.addEventListener('focus', () => link.matches(':focus-visible') && swell(1.12));
    link.addEventListener('blur', () => swell(1));

    // As soon as the splash page has loaded, quietly fetch what the gallery needs
    // (its page, styles, code and the wall's tiny photos) so it opens from the cache.
    window.addEventListener('load', () => {
        if (navigator.connection && navigator.connection.saveData) return;
        [link.getAttribute('href'), 'css/gallery.css' + version, 'js/gallery.js' + version].forEach((href) => {
            const link = document.createElement('link');
            link.rel = 'prefetch';
            link.href = href;
            document.head.append(link);
        });
        (window.PHOTOS || []).forEach((photo) => {
            const img = new Image();
            img.fetchPriority = 'low';
            img.src = photo.wall;
        });
    });

    // Coming back with the browser's back button can restore this page exactly as
    // it was left (faded out, fully bloomed), so put it back to its resting state.
    window.addEventListener('pageshow', (event) => {
        if (!event.persisted) return;
        document.body.classList.remove('is-leaving');
        if (window.mirage) window.mirage.reset();
    });
})();
