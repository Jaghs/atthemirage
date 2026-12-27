// The entry page: the name turns into "Enter" when you come near, and pressing it, or
// anywhere on the sky, dissolves it while the ribbon blooms out to fill the screen.
// The gallery then opens with the ribbon carrying on where it left off.
(function () {
    const link = document.querySelector('.enter');
    if (!link) return;
    // On your own computer there's no web server to find "gallery", so link
    // straight to the file there. The real site keeps the clean address.
    const live = location.hostname.endsWith('atthemirage.com');
    if (!live) link.setAttribute('href', 'gallery.html');

    const DURATION = 1000; // matches the dissolve animation in styles.css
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
        window.mirage.bloomTo(1, DURATION).then(() => {
            window.mirage.handoff();
            window.location.href = link.href;
        });
    });

    // Near: with a mouse on it, or from the keyboard. A touch screen has no "near", so
    // there the name turns into the word by itself, once it has been read.
    const near = (yes) => link.classList.toggle('is-near', yes);
    link.addEventListener('pointerenter', (event) => event.pointerType === 'mouse' && near(true));
    link.addEventListener('pointerleave', (event) => event.pointerType === 'mouse' && near(false));
    link.addEventListener('focus', () => link.matches(':focus-visible') && near(true));
    link.addEventListener('blur', () => near(false));
    if (window.matchMedia('(hover: none)').matches) setTimeout(() => near(true), 1600);

    // Anywhere on the sky counts
    document.querySelector('.hero').addEventListener('click', (event) => {
        if (!link.contains(event.target)) link.click();
    });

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
