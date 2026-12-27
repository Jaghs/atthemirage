// The gallery: an endless wall of photos you can drag in any direction. Clicking
// a photo flies it into a large view with its details beside it (below it on
// phones); clicking the large photo zooms in, and the zoom follows the mouse.
(function () {
    // On your own computer, the title links to the splash page file itself
    // (the real site uses the clean address "/")
    if (!location.hostname.endsWith('atthemirage.com')) {
        const home = document.querySelector('.site-mark');
        if (home) home.setAttribute('href', 'index.html');
    }
    const photos = window.PHOTOS || [];
    if (!photos.length) return;

    const wall = document.querySelector('.wall');
    const plane = wall.querySelector('.wall-plane');
    const hint = document.querySelector('.wall-hint');
    const viewer = document.querySelector('.viewer');
    const stage = viewer.querySelector('.viewer-stage');
    const viewImg = viewer.querySelector('.viewer-img');
    const heading = viewer.querySelector('.viewer-heading');
    const countEl = viewer.querySelector('.viewer-count');
    const closeButton = viewer.querySelector('.viewer-close');
    // Phones and upright tablets show an open photo stacked above its details
    const phone = window.matchMedia('(orientation: portrait) and (max-width: 1100px)');
    // A mouse or trackpad: photos show their colours when pointed at
    const hovers = window.matchMedia('(hover: hover)').matches;

    const mod = (a, n) => ((a % n) + n) % n;

    // The title's font has no accented letters: "café" is set as CAFE rather than
    // with one letter from another font
    const plain = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

    // Someone who asked their phone to save data gets no more than what's needed
    const saving = !!(navigator.connection && navigator.connection.saveData);

    // Photo files are asked for once; the ones in "ready" can be shown at once
    const asked = new Map(), ready = new Set();
    function fetchPhoto(url) {
        if (!asked.has(url)) {
            const img = new Image();
            img.src = url;
            asked.set(url, img.decode().then(() => ready.add(url), () => asked.delete(url)));
        }
        return asked.get(url);
    }

    // ------------------------------------------------------------------ haze

    // The wall is drawn through hot air (haze.js); plain pictures if that can't be
    const canvas = document.querySelector('.haze');
    let haze = null;
    try { haze = window.createHaze && window.createHaze(canvas); } catch (e) {}
    document.body.classList.toggle('has-haze', !!haze);

    // Everything on the wall melts into the haze, or comes back out of it, starting
    // at one point and spreading from there
    let veil = { from: 1, to: 1, start: 0, takes: 1, spread: 0, x: 0, y: 0 };
    function melt(to, { takes = 420, spread = 260, x = window.innerWidth / 2, y = window.innerHeight / 2 } = {}) {
        const now = performance.now();
        veil = { from: meltAt(veil.x, veil.y, now), to, start: now, takes, spread, x, y };
    }
    function meltAt(x, y, now) {
        const far = Math.hypot(x - veil.x, y - veil.y) / Math.hypot(window.innerWidth, window.innerHeight);
        const p = Math.min(1, Math.max(0, (now - veil.start - far * veil.spread) / veil.takes));
        return veil.from + (veil.to - veil.from) * (1 - Math.pow(1 - p, 3));
    }

    // The light: around the mouse, or in the middle of a touch screen
    const light = { x: window.innerWidth / 2, y: window.innerHeight * 0.45, r: 0, goal: 0, toX: window.innerWidth / 2, toY: window.innerHeight * 0.45 };
    if (hovers) {
        document.addEventListener('pointermove', (event) => {
            if (event.pointerType !== 'mouse') return;
            light.toX = event.clientX;
            light.toY = event.clientY;
            light.goal = Math.min(620, Math.max(320, window.innerWidth * 0.27));
        }, { passive: true });
        document.addEventListener('mouseleave', () => (light.goal = 0));
    }

    let pullX = 0, pullY = 0, wasX = 0, wasY = 0, wasAt = 0;
    function drawHaze(now) {
        const dt = Math.min(50, now - wasAt || 16);
        wasAt = now;
        // How fast the wall moves, whoever moves it, softened
        const x = isSet() ? 0 : offX, y = isSet() ? -wall.scrollTop : offY;
        const soft = 1 - Math.exp(-dt / 90), clip = (v) => Math.max(-1, Math.min(1, v));
        pullX += (clip((x - wasX) / dt / 2.6) - pullX) * soft;
        pullY += (clip((y - wasY) / dt / 2.6) - pullY) * soft;
        if (Math.abs(x - wasX) + Math.abs(y - wasY) > 4000) pullX = pullY = 0; // it jumped, unseen
        wasX = x;
        wasY = y;
        if (!hovers) {
            light.toX = window.innerWidth / 2;
            light.toY = window.innerHeight * 0.45;
            light.goal = Math.min(window.innerWidth * 0.62, 340);
        }
        const near = 1 - Math.exp(-dt / 70);
        light.x += (light.toX - light.x) * near;
        light.y += (light.toY - light.y) * near;
        light.r += (light.goal - light.r) * near * 0.6;
        const shown = [];
        const w = window.innerWidth, h = window.innerHeight, set = isSet(), down = set ? -wall.scrollTop : offY;
        for (const tile of tiles) {
            const left = tile.x + (set ? 0 : offX) + (cellW - tile.width) / 2;
            const top = tile.y + down + (cellH - tile.height) / 2;
            if (left > w + 60 || top > h + 60 || left + tile.width < -60 || top + tile.height < -60) continue;
            tile.lit += ((tile.over && !dragging ? 1 : 0) - tile.lit) * near;
            if (tile.lifted) continue;
            const grow = tile.lit * 0.03;
            shown.push({
                left: left - tile.width * grow / 2, top: top - tile.height * grow / 2,
                width: tile.width * (1 + grow), height: tile.height * (1 + grow),
                photo: tile.texture, lit: tile.lit, seed: tile.index,
                melt: meltAt(left + tile.width / 2, top + tile.height / 2, now),
            });
        }
        haze.draw(shown, { time: now / 1000 % 1000, pull: calm ? [0, 0] : [pullX, pullY], light: [light.x, light.y, light.r], ground: Math.min(260, h * 0.27) });
    }
    const calm = window.matchMedia('(prefers-reduced-motion: reduce) and (hover: none) and (pointer: coarse)').matches;

    // ---------------------------------------------------------------- places

    // A place for each country that has photos, with the most photographed first
    // (ties in alphabetical order), so the list sorts itself as photos are added
    const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const countOf = (name) => photos.filter((p) => p.group === name).length;
    const groupNames = [...new Set(photos.map((p) => p.group).filter(Boolean))]
        .sort((a, b) => countOf(b) - countOf(a) || a.localeCompare(b));

    // "all" shows the endless wall; a place lays its photos out once, centred.
    // "chosen" is what was picked last: the wall follows once it has faded out.
    let group = 'all';
    let chosen = 'all';
    // Everywhere: all the photos in a random order, shuffled fresh on each visit
    // (and kept for the rest of the visit, so switching places doesn't reshuffle)
    let randomOrder = photos.map((_, i) => i);
    for (let i = randomOrder.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [randomOrder[i], randomOrder[j]] = [randomOrder[j], randomOrder[i]];
    }

    // The photos (by index) shown for a place, or every photo for Everywhere
    function photosFor(name) {
        if (name === 'all') return randomOrder.slice();
        return photos.map((_, i) => i).filter((i) => photos[i].group === name);
    }

    let list = randomOrder.slice(); // the photos (by index) in the current tab
    const isSet = () => group !== 'all';

    // The sky takes the colours of the place, or of the photo that's open
    function setSky(colours) {
        if (window.mirage) window.mirage.paint(colours);
    }
    const placeSky = (name) => window.SKIES[name] || window.SKIES.dusk;

    // ------------------------------------------------------------------ wall

    // The wall is a real scrolling area, so dragging and flicking it run on the
    // browser's own scrolling (full refresh rate, e.g. 120Hz on a ProMotion
    // iPhone, with native momentum). It's enormous, so it never runs out, and only
    // a screenful of tiles exists, moved ahead of you while they're off screen.
    const SPACE = 120000;
    const ORIGIN = SPACE / 2;
    const OVERSCAN = 2; // spare rows/columns of tiles beyond each edge of the screen

    let cellW = 0, cellH = 0, boxW = 0, boxH = 0;
    let cols = 0, rows = 0;
    let tiles = [];
    let offX = 0, offY = 0; // how far the wall has moved from where it started
    let velX = 0, velY = 0; // mouse-drag momentum
    let dirty = true;

    // Which photo sits in a given cell: along a row they follow each other, and
    // each row starts "shift" photos further on than the row above it.
    let shift = 0;
    const photoAt = (col, row) => list[mod(col + row * shift, list.length)];

    // How many columns apart the same photo comes back, at the closest, within
    // this many rows. Further apart than the screen is wide: never seen twice.
    function apart(step, down) {
        let closest = list.length;
        for (let row = 1; row < down; row++) {
            const over = mod(row * step, list.length);
            closest = Math.min(closest, over, list.length - over);
        }
        return closest;
    }

    // Keeps the shift there is while it's good enough for the screen, so the wall
    // isn't dealt again whenever the window changes size
    function chooseShift(across, down) {
        if (shift && apart(shift, down) >= Math.min(across, list.length)) return;
        let best = 0;
        for (let step = 1; step < list.length; step++) {
            const far = apart(step, down);
            if (far > best) {
                best = far;
                shift = step;
            }
        }
    }

    // Photos from the same trip (a set of portraits, say) never sit beside or
    // above each other: each spot takes the first photo that differs from those
    // around it.
    function spreadOut(order) {
        const trip = (i) => photos[i].group + photos[i].date;
        const left = order.slice(), out = [], n = order.length;
        while (left.length) {
            const at = out.length;
            const around = [1, shift - 1, shift, shift + 1]
                .flatMap((gap) => [out[at - gap], out[at + gap - n]])
                .filter((i) => i !== undefined).map(trip);
            const pick = left.findIndex((i) => !around.includes(trip(i)));
            out.push(left.splice(Math.max(0, pick), 1)[0]);
        }
        return out;
    }

    function measure() {
        const w = window.innerWidth;
        // Small photos on phones, including on their side (short screens)
        const short = window.innerHeight < 560;
        // (whole pixels, so the wall can be moved without anything shifting a hair)
        cellW = w < 600 || short ? 150 : Math.round(Math.min(280, Math.max(200, w * 0.16)));
        boxW = cellW * 0.7;
        boxH = cellW * 1.2 * 0.7;
        cellH = Math.round(boxH + cellW * 1.2 * 0.3);
        if (isSet()) {
            // Just this place's photos, under its name: bigger than on the wall (the
            // fewer, the bigger), and two beside each other on a phone
            const most = list.length <= 3 ? 380 : list.length <= 6 ? 320 : 272;
            const across = w < 600 ? 2 : Math.max(2, Math.round((w - 48) / most));
            cellW = Math.floor(Math.min(most, (w - (w < 600 ? 16 : 48)) / across));
            const gap = w < 600 ? 12 : 28;
            boxW = cellW - gap;
            boxH = boxW * 4 / 3;
            cellH = Math.round(boxH + gap);
            const fitCols = Math.max(1, Math.floor((w - 16) / cellW));
            rows = Math.ceil(list.length / fitCols);
            cols = Math.ceil(list.length / rows); // balanced rows, e.g. 4 + 3 rather than 6 + 1
        } else {
            const across = Math.ceil(w / cellW) + 1, down = Math.ceil(window.innerHeight / cellH) + 1;
            cols = across + OVERSCAN * 2;
            rows = down + OVERSCAN * 2;
            chooseShift(across, down);
        }
    }

    function fit(photo, maxW, maxH) {
        const ratio = photo.width / photo.height;
        return ratio > maxW / maxH
            ? { width: maxW, height: maxW / ratio }
            : { width: maxH * ratio, height: maxH };
    }

    // The scrollable area, and the scroll position matching offX / offY
    function sizePlane() {
        if (isSet()) {
            const top = setTop();
            plane.style.width = '100%';
            plane.style.height = Math.max(window.innerHeight, top + rows * cellH + 110) + 'px';
        } else {
            plane.style.width = SPACE + 'px';
            plane.style.height = SPACE + 'px';
        }
    }

    function applyScroll() {
        if (isSet()) return;
        wall.scrollLeft = ORIGIN - offX;
        wall.scrollTop = ORIGIN - offY;
    }

    wall.addEventListener('scroll', () => {
        if (isSet()) return;
        offX = ORIGIN - wall.scrollLeft;
        offY = ORIGIN - wall.scrollTop;
        dirty = true;
        clearTimeout(resting);
        resting = setTimeout(recentre, 400);
    }, { passive: true });

    // The wall repeats itself every so many columns and rows. Once it's standing
    // still far from the middle, it goes back by exactly that much: the same photos
    // in the same places, and never an edge to run into.
    let resting = null;
    function recentre() {
        if (isSet() || dragging || viewerOpen || closing) return;
        const wide = list.length * cellW, high = list.length * cellH;
        const x = Math.round(offX / wide) * wide, y = Math.round(offY / high) * high;
        if (!x && !y) return;
        offX -= x;
        offY -= y;
        applyScroll();
        render();
    }

    // Moves the wall, as little as possible, so that this photo is where the photo
    // of the given cell is now. Returns the photo's own cell.
    function bringTo(index, cell, sameRow) {
        const wanted = list.indexOf(index), here = cell.col + cell.row * shift, n = list.length;
        let best = null;
        for (let down = sameRow ? 0 : -3; down <= (sameRow ? 0 : 3); down++) {
            let over = mod(wanted - here - down * shift, n);
            if (over > n / 2) over -= n;
            const far = Math.abs(over) * cellW + Math.abs(down) * cellH;
            if (!best || far < best.far) best = { over, down, far };
        }
        offX -= best.over * cellW;
        offY -= best.down * cellH;
        applyScroll();
        render();
        return { col: cell.col + best.over, row: cell.row + best.down };
    }

    // The cell nearest the middle of the screen
    const middleCell = () => ({
        col: Math.round((window.innerWidth / 2 - offX) / cellW - 0.5),
        row: Math.round((window.innerHeight / 2 - offY) / cellH - 0.5),
    });

    const tileAt = (cell) => tiles.find((t) => t.col === cell.col && t.row === cell.row);

    function buildTiles() {
        plane.textContent = '';
        tiles = [];
        if (isSet()) plane.append(placeHead);
        sizePlane();
        const count = isSet() ? list.length : rows * cols;
        for (let i = 0; i < count; i++) {
            const tile = document.createElement('button');
            tile.type = 'button';
            tile.className = 'tile';
            tile.style.width = cellW + 'px';
            tile.style.height = cellH + 'px';
            // The photo: a black-and-white copy, with the colour version laid
            // over it (invisible until hovered)
            const frame = document.createElement('span');
            frame.className = 'tile-photo';
            const img = document.createElement('img');
            img.decoding = 'async';
            img.draggable = false;
            const colour = document.createElement('img');
            colour.className = 'tile-colour';
            colour.decoding = 'async';
            colour.draggable = false;
            colour.alt = '';
            colour.fetchPriority = 'low'; // the black-and-white wall comes first
            frame.append(img, colour);
            const label = document.createElement('span');
            label.className = 'tile-label';
            tile.append(frame, label);
            const entry = { el: tile, img, colour, frame, label, index: -1, lit: 0, x: 0, y: 0 };
            frame.addEventListener('pointerenter', (event) => (entry.over = event.pointerType === 'mouse'));
            frame.addEventListener('pointerleave', () => (entry.over = false));
            tile.addEventListener('click', (event) => {
                if (suppressClick) {
                    suppressClick = false; // that was the end of a mouse drag
                    return;
                }
                open(entry, { keyboard: event.detail === 0 });
            });
            // A head start: by the time the finger is lifted, the photo is on its way
            tile.addEventListener('pointerdown', () => fetchPhoto(photos[entry.index].src));
            plane.append(tile);
            tiles.push(entry);
        }
        dirty = true;
    }

    function render() {
        if (isSet()) return renderSet();
        // Cells are laid out on the scrolling area itself; only the tiles near
        // the screen exist, and they're moved along while out of sight
        const firstCol = Math.floor(-offX / cellW) - OVERSCAN;
        const firstRow = Math.floor(-offY / cellH) - OVERSCAN;
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                const col = firstCol + c, row = firstRow + r;
                // A tile keeps its cell for as long as that's near the screen: only
                // the ones that fall off one side come back on the other
                const tile = tiles[mod(row, rows) * cols + mod(col, cols)];
                if (tile.col !== col || tile.row !== row) {
                    tile.col = col;
                    tile.row = row;
                    tile.x = col * cellW;
                    tile.y = row * cellH;
                    tile.el.style.transform = `translate(${ORIGIN + tile.x}px, ${ORIGIN + tile.y}px)`;
                }
                fillTile(tile, photoAt(col, row));
            }
        }
    }

    // Where the first row of photos starts: just under the header
    function belowPlaces() {
        return document.querySelector('.site-head').getBoundingClientRect().bottom + 6;
    }

    // Above a place's photos: its name, as wide as fits, and what's there
    const placeHead = document.createElement('div');
    placeHead.className = 'place-head';
    placeHead.innerHTML = '<h1 class="slits"></h1><p></p>';
    const MONTHS = 'January February March April May June July August September October November December'.split(' ');

    function describePlace() {
        const shown = list.map((i) => photos[i]);
        const towns = [...new Set(shown.map((p) => (p.place || '').split(',')[0]).filter(Boolean))];
        const when = shown.map((p) => (p.date || '').split(' ')).filter(([month]) => MONTHS.includes(month))
            .map(([month, year]) => Number(year) * 12 + MONTHS.indexOf(month)).sort((a, b) => a - b);
        const say = (n) => `${MONTHS[n % 12]} ${Math.floor(n / 12)}`;
        const first = when[0], last = when[when.length - 1];
        const time = !when.length ? '' : first === last ? say(first) : `${say(first)} to ${say(last)}`;
        placeHead.querySelector('p').textContent = [towns.slice(0, 4).join(', ') + (towns.length > 4 ? ' and more' : ''), time].filter(Boolean).join(' · ');
        const name = placeHead.querySelector('h1');
        name.textContent = plain(group);
        // The letters are measured once at 100 pixels, then set as big as fits
        name.style.fontSize = '100px';
        placeHead.style.width = 'max-content';
        document.body.append(placeHead);
        const wide = name.getBoundingClientRect().width;
        placeHead.style.width = '';
        const w = window.innerWidth;
        name.style.fontSize = Math.floor(Math.min((w - 48) / wide * 100, w < 600 ? 84 : Math.min(180, window.innerHeight * 0.2))) + 'px';
        headTall = placeHead.getBoundingClientRect().height;
        placeHead.remove();
    }
    let headTall = 0;

    // Where the endless wall starts, so the first row's photos (centred in their
    // cells) begin just below the places button
    function startY() {
        const tallest = Math.max(...list.map((i) => fit(photos[i], boxW, boxH).height));
        return belowPlaces() - (cellH - tallest) / 2;
    }

    function setTop() {
        // The name and the photos together in the middle, or from the top if they're taller
        const room = window.innerHeight - belowPlaces() - 40;
        const above = Math.max(window.innerWidth < 600 ? 12 : 20, (room - headTall - rows * cellH) / 2);
        placeHead.style.top = belowPlaces() + above + 'px';
        return belowPlaces() + above + headTall;
    }

    // A place's photos, centred on the screen (the last row centred too). Taller
    // than the screen? The page simply scrolls.
    function renderSet() {
        const top = setTop();
        tiles.forEach((tile, i) => {
            const row = Math.floor(i / cols);
            const inRow = row === rows - 1 ? list.length - row * cols : cols;
            const left = (window.innerWidth - inRow * cellW) / 2;
            const x = left + (i - row * cols) * cellW;
            tile.x = x;
            tile.y = top + row * cellH;
            tile.el.style.transform = `translate(${x}px, ${tile.y}px)`;
            fillTile(tile, list[i]);
        });
    }

    function fillTile(tile, index) {
        if (tile.index === index) return;
        const photo = photos[index];
        const size = fit(photo, boxW, boxH);
        tile.index = index;
        tile.width = size.width;
        tile.height = size.height;
        tile.frame.style.width = size.width + 'px';
        tile.frame.style.height = size.height + 'px';
        tile.label.textContent = photo.title;
        tile.el.setAttribute('aria-label', [photo.title, photo.place || photo.group].filter(Boolean).join(', '));
        tile.el.dataset.index = index;
        if (haze) {
            tile.texture = haze.load(photo.small);
            tile.texture.ready.then((there) => there && ready.add(photo.small));
            // On a place's own page photos are bigger: the sharper copy takes over
            if (isSet() && !saving) {
                const better = haze.load(photo.src);
                better.ready.then((there) => there && tile.index === index && (tile.texture = better));
            }
            return;
        }
        tile.img.src = photo.wall;
        tile.img.alt = '';
        if (isSet() && !saving) sharpen(tile, photo, index);
        // The colours are only ever seen by pointing at a photo
        tile.colour.hidden = !hovers || !photo.colour;
        if (tile.colour.hidden) tile.colour.removeAttribute('src');
        else tile.colour.src = photo.small;
    }

    // On a place's page photos are too big for the wall's tiny copies: those show
    // at once, and the sharper ones take their place as they arrive
    function sharpen(tile, photo, index) {
        fetchPhoto(photo.src).then(() => {
            if (tile.index !== index || !ready.has(photo.src)) return;
            tile.img.classList.add('is-sharp');
            tile.img.src = photo.src;
            if (!tile.colour.hidden) tile.colour.src = photo.src;
        });
    }

    function frame() {
        // Momentum after a mouse drag (touch and trackpads use native momentum)
        if (!dragging && (Math.abs(velX) > 0.05 || Math.abs(velY) > 0.05)) {
            offX += velX;
            offY += velY;
            velX *= 0.93;
            velY *= 0.93;
            applyScroll();
            dirty = true;
        }
        if (dirty) {
            render();
            dirty = false;
        }
        // (Behind an open photo, once everything has melted away, it can rest)
        if (haze && !haze.lost && !(viewerOpen && performance.now() > veil.start + veil.takes + veil.spread + 60)) drawHaze(performance.now());
        requestAnimationFrame(frame);
    }

    // Dragging with a mouse (touch screens and trackpads scroll natively)
    let dragging = false, pointerId = null, lastX = 0, lastY = 0, travelled = 0, lastMove = 0;
    let suppressClick = false;

    // Touching the wall while a photo is still flying back: it lands at once
    ['pointerdown', 'wheel'].forEach((type) => wall.addEventListener(type, () => landNow(), { passive: true, capture: true }));

    wall.addEventListener('pointerdown', (event) => {
        if (event.pointerType !== 'mouse' || event.button !== 0 || viewerOpen || isSet()) return;
        dragging = true;
        pointerId = event.pointerId;
        lastX = event.clientX;
        lastY = event.clientY;
        travelled = 0;
        velX = velY = 0;
        suppressClick = false;
    });

    wall.addEventListener('pointermove', (event) => {
        if (!dragging || event.pointerId !== pointerId) return;
        const dx = event.clientX - lastX, dy = event.clientY - lastY;
        lastX = event.clientX;
        lastY = event.clientY;
        offX += dx;
        offY += dy;
        applyScroll();
        velX = velX * 0.5 + dx * 0.5;
        velY = velY * 0.5 + dy * 0.5;
        lastMove = performance.now();
        travelled += Math.abs(dx) + Math.abs(dy);
        if (travelled > 6) {
            // Only now hold on to the mouse (holding it from the start would stop
            // a plain click from reaching the photo)
            if (!wall.hasPointerCapture(pointerId)) wall.setPointerCapture(pointerId);
            wall.classList.add('is-dragging');
            hint.classList.add('is-gone');
        }
        dirty = true;
    });

    function endDrag(event) {
        if (!dragging || event.pointerId !== pointerId) return;
        dragging = false;
        wall.classList.remove('is-dragging');
        if (performance.now() - lastMove > 80) velX = velY = 0; // paused before letting go
        suppressClick = travelled > 6;
    }

    wall.addEventListener('pointerup', endDrag);
    wall.addEventListener('pointercancel', endDrag);

    // Any touch or wheel movement counts as having found out how to explore
    ['touchmove', 'wheel'].forEach((type) => wall.addEventListener(type, () => hint.classList.add('is-gone'), { passive: true }));

    // Arrow keys move the wall when it has focus
    document.addEventListener('keydown', (event) => {
        if (viewerOpen || isSet()) return;
        const step = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
        if (!step || !wall.contains(document.activeElement)) return;
        event.preventDefault();
        velX = step[0] * 14;
        velY = step[1] * 14;
    });

    // ---------------------------------------------------------------- viewer

    let viewerOpen = false; // a photo is open, or on its way there
    let closing = false;    // a photo is on its way back to the wall
    let current = 0;
    let sourceCell = null;  // the cell of the wall the open photo came from
    let zoomed = false;
    let closedByKeyboard = false;

    // The best copy of a photo that's here already: if nothing else, the small
    // one from the wall. So there's never an empty frame to look at.
    const copies = (photo) => [photo.wall, photo.small, photo.src, photo.large];
    const bestCopy = (photo) => copies(photo).filter((url) => ready.has(url)).pop() || (haze ? photo.small : photo.wall);

    // Shows the open photo, and swaps in the sharper copies as they arrive
    function paint(photo) {
        const showBest = () => {
            const best = bestCopy(photo);
            if (viewerOpen && photos[current] === photo && viewImg.getAttribute('src') !== best) viewImg.src = best;
        };
        showBest();
        viewImg.alt = photo.title;
        fetchPhoto(photo.src).then(() => {
            showBest();
            if (!viewerOpen || photos[current] !== photo) return;
            fetchPhoto(photo.large).then(showBest);
            // The ones on either side, so moving on shows them straight away
            [1, -1].forEach((side) => fetchPhoto(photos[beside(side)].src));
        });
    }

    // The photo before (-1) or after (1) the open one
    const beside = (side) => list[mod(list.indexOf(current) + side, list.length)];

    function describe(photo, box) {
        const title = box.querySelector('.viewer-title');
        title.textContent = plain(photo.title);
        title.setAttribute('aria-label', photo.title);
        const say = (where, parts) => (box.querySelector(where).textContent = parts.filter(Boolean).join(' · '));
        say('.viewer-where', [photo.place || photo.group, photo.date]);
        // The camera, its settings and who took it: a line each, as far as there is one
        const specs = box.querySelector('.viewer-specs');
        specs.textContent = '';
        [photo.camera, [photo.settings, photo.focal].filter(Boolean).join(' · '), photo.credit && 'Photo by ' + photo.credit].filter(Boolean).forEach((line) => {
            const part = document.createElement('span');
            // "ISO 320" stays in one piece, and a line never starts with the dot
            part.textContent = line.replace(/(ISO|\d) (?=\d|s\b|mm)/g, '$1\u00a0').replace(/ · /g, '\u00a0· ');
            specs.append(part);
        });
    }

    // An unseen copy of the details, to know how tall a photo's will be before
    // they're shown: the photo can then go straight to its place
    const ghost = heading.cloneNode(true);
    ghost.classList.add('viewer-ghost');
    ghost.inert = true;
    ghost.querySelector('.viewer-title').removeAttribute('id');
    heading.after(ghost);
    function detailsHeight(photo) {
        ghost.style.width = heading.clientWidth + 'px';
        describe(photo, ghost);
        return ghost.getBoundingClientRect().height;
    }

    function fillDetails(photo, index) {
        shareLabel.textContent = 'Share';
        describe(photo, heading);
        countEl.textContent = `${list.indexOf(index) + 1} / ${list.length}`;
    }

    // Where a photo belongs when it's open, measured from the stage's corner
    function restingPlace(photo) {
        if (phone.matches) {
            // Sized so the whole photo, its title and its two lines fit on one screen
            const pad = 16, above = 68, gap = 24;
            const room = window.innerHeight - above - gap - detailsHeight(photo) - 24;
            const size = fit(photo, window.innerWidth - pad * 2, Math.max(room, window.innerHeight * 0.35));
            return { left: (window.innerWidth - size.width) / 2, top: above, ...size, stage: above + size.height + gap };
        }
        // In the middle of the screen, with a column of sky on either side: the words
        // stand in the left one, the arrows in the right one
        const box = stage.getBoundingClientRect();
        const pad = parseFloat(getComputedStyle(viewer).getPropertyValue('--column')) || 300;
        // On short screens (a phone on its side) the photo uses the full height
        const padY = window.innerHeight < 560 ? 12 : Math.max(24, window.innerHeight * 0.035);
        const size = fit(photo, box.width - pad * 2, box.height - padY * 2);
        return { left: (box.width - size.width) / 2, top: (box.height - size.height) / 2, ...size };
    }

    function place(img, photo) {
        const at = restingPlace(photo);
        ['left', 'top', 'width', 'height'].forEach((side) => (img.style[side] = at[side] + 'px'));
        return at;
    }

    const makeRoom = (at) => at.stage && stage.style.setProperty('--stage-height', at.stage + 'px');

    // The transform that shows the open photo at a spot on the screen
    function lookLike(spot) {
        const box = stage.getBoundingClientRect(), style = viewImg.style;
        return `translate(${spot.left - box.left - parseFloat(style.left)}px, ${spot.top - box.top - parseFloat(style.top)}px) scale(${spot.width / parseFloat(style.width)})`;
    }

    // ---- movement: the photo itself moves, on the springs named in styles.css,
    // and anything new it's asked to do starts from wherever it is at that moment

    const MOVING = ['is-flying', 'is-landing', 'is-zoomed', 'is-unzooming'];
    let land = null; // ends the movement that's going on, there and then

    function move(how, change, done) {
        viewImg.classList.remove(...MOVING);
        viewImg.classList.add(how);
        change();
        const mine = land = () => {
            if (land !== mine) return; // something newer took over
            land = null;
            clearTimeout(late);
            viewImg.removeEventListener('transitionend', ended);
            if (done) done();
        };
        const ended = (event) => {
            if (event.target === viewImg && event.propertyName === 'transform') mine();
        };
        viewImg.addEventListener('transitionend', ended);
        const late = setTimeout(mine, 800);
    }

    // Stops the photo exactly where it is, however far it has moved or zoomed
    function hold() {
        const now = viewImg.getBoundingClientRect();
        land = null;
        zoomed = false;
        viewer.classList.remove('is-zoomed-in');
        viewImg.classList.remove(...MOVING);
        viewImg.style.transition = 'none';
        viewImg.style.transformOrigin = '';
        viewImg.style.transform = lookLike(now);
        viewImg.getBoundingClientRect();
        viewImg.style.transition = '';
    }

    // Puts the photo in its place without any movement
    function settle() {
        land = null;
        zoomed = false;
        viewer.classList.remove('is-zoomed-in');
        viewImg.classList.remove(...MOVING);
        viewImg.style.transform = viewImg.style.transformOrigin = viewImg.style.filter = '';
    }

    // A photo still flying back to the wall lands at once (see also "wall" above)
    function landNow() {
        if (closing && land) land();
    }

    const lift = (tile) => tiles.forEach((t) => {
        t.lifted = t === tile;
        t.el.classList.toggle('is-lifted', t.lifted);
    });

    function open(tile, { keyboard, reopened } = {}) {
        landNow();
        if (viewerOpen) return;
        viewerOpen = true;
        sourceCell = { col: tile.col, row: tile.row };
        current = tile.index;
        const photo = photos[current];
        const from = tile.frame.getBoundingClientRect();
        const inColour = haze ? tile.lit > 0.5 : !tile.colour.hidden && tile.colour.complete && tile.colour.naturalWidth > 0;
        if (inColour && !isSet()) ready.add(photo.small);
        // The rest of the wall melts away from around it
        melt(1, { takes: 260, spread: 420, x: from.left + from.width / 2, y: from.top + from.height / 2 });

        viewer.hidden = false;
        viewer.scrollTop = 0;
        fillDetails(photo, current);
        paint(photo);
        document.body.classList.add('is-viewing');

        settle();
        makeRoom(place(viewImg, photo));
        viewImg.style.transform = lookLike(from);
        // Starts as it looked on the wall (colour if hovered, b&w otherwise)
        viewImg.style.filter = inColour && (haze || tile.el.matches(':hover')) ? 'none' : 'grayscale(1)';
        lift(tile);
        viewImg.getBoundingClientRect(); // apply the starting position before animating

        viewer.classList.add('is-open');
        move('is-flying', () => {
            viewImg.style.transform = 'none';
            viewImg.style.filter = 'none';
        }, settle);
        setSky(photo.sky);
        // Keyboard users start at the close button; anyone else gets no ring around it
        (keyboard ? closeButton : viewer).focus({ preventScroll: true });
        // Visitor stats: which photos people open (nothing personal is recorded)
        if (window.goatcounter && window.goatcounter.count) {
            window.goatcounter.count({ path: 'photo/' + photo.id, title: photo.title, event: true });
        }
        // Opening a photo is a step in the browser's history, so the back button
        // (or swiping back on a phone) closes it instead of leaving the gallery
        if (!reopened) history.pushState({ photo: true }, '', location.pathname + '#photo-' + photo.id);
    }

    function onScreen(tile) {
        const spot = tile.el.getBoundingClientRect();
        return spot.right > 0 && spot.left < window.innerWidth && spot.bottom > 0 && spot.top < window.innerHeight;
    }

    // Opens a photo by its name in the address, from its place on the wall (which
    // moves to show it, if it isn't on the screen)
    function openPhoto(id, reopened) {
        const index = photos.findIndex((p) => p.id === id);
        if (!list.includes(index)) return;
        let tile = tiles.find((t) => t.index === index && (isSet() || onScreen(t)));
        if (!tile) tile = tileAt(bringTo(index, middleCell(), true));
        open(tile, { reopened });
    }

    // The close button, Escape and clicking outside use up the history step that
    // opening made, so back works as expected afterwards. They always play the
    // fly-back animation; the history step's own event is then ignored.
    let ignoreNextPop = false;
    function requestClose() {
        if (!viewerOpen) return;
        if (history.state && history.state.photo) {
            ignoreNextPop = true;
            history.back();
        }
        close();
    }

    // Was this "back" an edge swipe? Those always start with a finger at the very
    // edge of the screen moments before. A swipe animates the page itself, so the
    // photo closes instantly; any back button gets the fly-back animation.
    let lastEdgeTouch = -Infinity;
    document.addEventListener('touchstart', (event) => {
        const x = event.touches[0].clientX;
        if (x < 30 || x > window.innerWidth - 30) lastEdgeTouch = performance.now();
    }, { passive: true, capture: true });

    window.addEventListener('popstate', (event) => {
        if (ignoreNextPop) {
            ignoreNextPop = false;
            return;
        }
        if (viewerOpen) close(performance.now() - lastEdgeTouch < 1500);
        // The browser's forward button, back to a photo that was open
        else if (event.state && event.state.photo) openPhoto(fromHash().photo, true);
    });

    // Going back shouldn't make the browser move anything by itself
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

    // A reload while a photo was open: drop the leftover history step
    if (history.state && history.state.photo) history.replaceState(null, '', location.href);

    // The wall tile to fly back to: the one the photo came from. If you moved to
    // another photo while it was open, the wall (hidden behind the viewer) quietly
    // shifts so that same spot now holds the photo being closed.
    function returnTile() {
        if (isSet()) {
            const tile = tiles.find((t) => t.index === current);
            if (!tile) return null;
            // Further down than the screen: scroll there first
            const spot = tile.frame.getBoundingClientRect();
            if (spot.top < belowPlaces() || spot.bottom > window.innerHeight) {
                wall.scrollTop += spot.top + spot.height / 2 - window.innerHeight / 2;
            }
            return tile;
        }
        render();
        const from = tileAt(sourceCell);
        const cell = from && onScreen(from) ? sourceCell : middleCell(); // (the window changed size meanwhile)
        return tileAt(photoAt(cell.col, cell.row) === current ? cell : bringTo(current, cell)) || null;
    }

    // At once: Safari's edge swipe already slides the wall back into view from a
    // snapshot, so there the photo is simply gone, leaving the wall as it was
    function close(atOnce) {
        if (!viewerOpen) return;
        if (swapping) arrive();
        endSlide();
        viewerOpen = false;
        closing = true;
        setSky(placeSky(group));
        hold();
        const tile = returnTile();
        const home = tile ? tile.frame.getBoundingClientRect() : { left: window.innerWidth / 2, top: window.innerHeight / 2, width: 0, height: 0 };
        melt(0, { takes: 420, spread: 380, x: home.left + home.width / 2, y: home.top + home.height / 2 });
        const finish = () => {
            closing = false;
            viewer.hidden = true;
            settle();
            viewImg.style.opacity = '';
            lift(null);
            // Return keyboard focus to the photo, without a visible ring for mouse users
            if (tile && !atOnce) tile.el.focus({ preventScroll: true, focusVisible: closedByKeyboard });
            closedByKeyboard = false;
        };

        document.body.classList.toggle('is-instant', !!atOnce);
        viewer.classList.remove('is-open');
        document.body.classList.remove('is-viewing');
        if (atOnce) {
            finish();
            requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('is-instant')));
            return;
        }
        lift(tile);
        // From where it is now, back into the wall, in b&w like the wall
        move('is-landing', () => {
            if (tile) viewImg.style.transform = lookLike(tile.frame.getBoundingClientRect());
            else viewImg.style.opacity = '0';
            viewImg.style.filter = 'grayscale(1)';
        }, finish);
    }

    // Move to another photo inside the viewer. Pressing again before it's there
    // counts too: what appears is the photo that was asked for last.
    let swapping = null;
    function show(index) {
        if (!viewerOpen || index === current) return;
        endSlide();
        current = index;
        keepAddress();
        setSky(photos[index].sky);
        fetchPhoto(photos[index].src);
        if (swapping) return;
        viewImg.classList.add('is-swapping');
        fadeDetails(true);
        swapping = setTimeout(arrive, 120);
    }

    function arrive() {
        clearTimeout(swapping);
        swapping = null;
        const photo = photos[current];
        settle();
        paint(photo);
        makeRoom(place(viewImg, photo));
        fillDetails(photo, current);
        viewImg.getBoundingClientRect();
        viewImg.classList.remove('is-swapping');
        fadeDetails(false);
    }

    const fadeDetails = (away) => [heading, countEl].forEach((el) => el.classList.toggle('is-fading', away));

    // Keep the address pointing at the photo on screen
    function keepAddress() {
        if (!history.state || !history.state.photo) return;
        history.replaceState(history.state, '', location.pathname + '#photo-' + photos[current].id);
    }

    // Zoom: click the photo to look closer; the view follows the mouse
    const ZOOM = 2.6;

    // Where the pointer is on the photo, measured against the photo's resting
    // (unzoomed) place, which doesn't move while the zoom animates. Zooming
    // around that point keeps it under the pointer; moving pans evenly.
    function zoomOrigin(event) {
        const box = stage.getBoundingClientRect();
        const left = box.left + parseFloat(viewImg.style.left);
        const top = box.top + parseFloat(viewImg.style.top);
        const x = (event.clientX - left) / parseFloat(viewImg.style.width) * 100;
        const y = (event.clientY - top) / parseFloat(viewImg.style.height) * 100;
        return `${Math.max(0, Math.min(100, x))}% ${Math.max(0, Math.min(100, y))}%`;
    }

    function zoomOut() {
        zoomed = false;
        viewer.classList.remove('is-zoomed-in');
        move('is-unzooming', () => (viewImg.style.transform = 'none'), settle);
    }

    viewImg.addEventListener('click', (event) => {
        if (!viewerOpen || phone.matches) return;
        if (zoomed) return zoomOut();
        if (land) land(); // still on its way: it's there now
        zoomed = true;
        viewer.classList.add('is-zoomed-in');
        // Set the zoom point first, so it doesn't slide in from the corner
        viewImg.style.transformOrigin = zoomOrigin(event);
        viewImg.getBoundingClientRect();
        viewImg.classList.add('is-zoomed');
        viewImg.style.transform = `scale(${ZOOM})`;
    });

    // Touch: the photo follows the finger sideways (also from the details beside or
    // below it), with the next one right behind it; let go, it goes on or springs back
    const peek = document.createElement('img');
    peek.className = 'viewer-img viewer-peek';
    peek.alt = '';
    peek.hidden = true;
    stage.append(peek);

    let swipe = null;    // the finger on the photo
    let endSlide = () => {}; // puts a photo that's sliding by itself in its place, at once
    // Zoomed in with two fingers: one finger then looks around instead of swiping
    const pinched = () => !!window.visualViewport && window.visualViewport.scale > 1.01;

    // Shows the open photo this far to the side, and its neighbour next to it
    function slideTo(x, side) {
        const photo = photos[beside(side)];
        if (peek.hidden || peek.dataset.id !== photo.id) {
            peek.dataset.id = photo.id;
            peek.src = bestCopy(photo);
            place(peek, photo);
            peek.hidden = false;
            fetchPhoto(photo.src).then(() => {
                if (!peek.hidden && peek.dataset.id === photo.id && ready.has(photo.src)) peek.src = photo.src;
            });
        }
        viewImg.style.transform = `translateX(${x}px)`;
        peek.style.transform = `translateX(${x + side * window.innerWidth}px)`;
    }

    viewer.addEventListener('touchstart', (event) => {
        const { clientX: x, clientY: y } = event.touches[0];
        // Swipes from the screen's edges belong to Safari (back / forward)
        const edge = x < 30 || x > window.innerWidth - 30;
        if (swipe && swipe.side) letGo(false); // a second finger
        swipe = null;
        if (event.touches.length !== 1 || edge || pinched() || !viewerOpen || list.length < 2) return;
        endSlide();
        if (land) land();
        swipe = { x, y, dx: 0, side: 0, speed: 0, at: performance.now() };
    }, { passive: true });

    viewer.addEventListener('touchmove', (event) => {
        if (!swipe) return;
        const { clientX: x, clientY: y } = event.touches[0];
        if (!swipe.side) {
            const across = Math.abs(x - swipe.x), down = Math.abs(y - swipe.y);
            if (Math.max(across, down) < 8) return;
            if (down >= across) return void (swipe = null); // up and down scrolls to the details
            swipe.x += Math.sign(x - swipe.x) * 8; // so the photo doesn't start with a jump
        }
        // Sideways is ours. (Said here rather than with "touch-action: pan-y": with
        // that, Chrome loses the next tap after a few swipes.)
        if (event.cancelable) event.preventDefault();
        const dx = x - swipe.x, now = performance.now();
        swipe.speed = swipe.speed * 0.4 + (dx - swipe.dx) / Math.max(1, now - swipe.at) * 0.6;
        swipe.at = now;
        swipe.dx = dx;
        swipe.side = dx > 0 ? -1 : 1;
        slideTo(dx, swipe.side);
    }, { passive: false });

    ['touchend', 'touchcancel'].forEach((type) => viewer.addEventListener(type, () => {
        if (!swipe) return;
        const { side, dx, speed, at } = swipe;
        const quick = performance.now() - at < 80 && Math.abs(speed) > 0.3 && Math.sign(speed) === Math.sign(dx);
        if (side) letGo(type === 'touchend' && (quick || Math.abs(dx) > window.innerWidth * 0.3));
        swipe = null;
    }, { passive: true }));

    function letGo(onward) {
        const { side } = swipe;
        const photo = photos[onward ? beside(side) : current];
        stage.classList.add('is-sliding');
        slideTo(onward ? -side * window.innerWidth : 0, side);
        let details = null;
        const showDetails = () => {
            clearTimeout(details);
            details = null;
            makeRoom(restingPlace(photo));
            fillDetails(photo, current);
            fadeDetails(false);
        };
        if (onward) {
            current = beside(side);
            keepAddress();
            setSky(photo.sky);
            fadeDetails(true);
            details = setTimeout(showDetails, 120);
        }
        const mine = endSlide = () => {
            if (endSlide !== mine) return;
            endSlide = () => {};
            clearTimeout(late);
            viewImg.removeEventListener('transitionend', mine);
            stage.classList.remove('is-sliding');
            viewImg.style.transform = '';
            if (!onward) return void (peek.hidden = true);
            if (details) showDetails();
            // The open photo takes its neighbour's place, which goes once it's there
            place(viewImg, photo);
            paint(photo);
            viewImg.decode().catch(() => {}).then(() => {
                if (endSlide !== mine && peek.dataset.id === photo.id && photos[current] === photo) peek.hidden = true;
            });
        };
        viewImg.addEventListener('transitionend', mine);
        const late = setTimeout(mine, 600);
    }

    stage.addEventListener('mousemove', (event) => {
        if (zoomed) viewImg.style.transformOrigin = zoomOrigin(event);
    });

    closeButton.addEventListener('click', requestClose);

    // With a mouse: the arrows beside the count
    viewer.querySelectorAll('.viewer-step').forEach((button) => {
        button.addEventListener('click', () => show(beside(Number(button.dataset.step))));
    });

    // Clicking or tapping the empty space around the photo closes it, like the
    // back button (a swipe isn't a tap, so swiping between photos is unaffected)
    stage.addEventListener('click', (event) => {
        if (event.target === stage) requestClose();
    });

    document.addEventListener('keydown', (event) => {
        if (!viewerOpen) return;
        if (event.key === 'Escape') {
            closedByKeyboard = true;
            requestClose();
        }
        else if (event.key === 'ArrowRight') show(beside(1));
        else if (event.key === 'ArrowLeft') show(beside(-1));
    });

    // Keep keyboard focus inside the open photo
    viewer.addEventListener('keydown', (event) => {
        if (event.key !== 'Tab') return;
        const focusable = [...viewer.querySelectorAll('button:not([hidden]), [href]')]
            .filter((el) => el.offsetParent !== null);
        const first = focusable[0], last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    });

    window.addEventListener('resize', () => {
        landNow();
        if (isSet()) describePlace();
        measure();
        buildTiles();
        if (isSet()) wall.scrollTo(0, 0);
        else applyScroll();
        render();
        wall.classList.add('is-in');
        if (viewerOpen) {
            endSlide();
            settle();
            makeRoom(place(viewImg, photos[current]));
        }
    });


    // --------------------------------------------------------- places filter

    // One word at the top says where the photos are from. Pressing it melts the wall
    // away and opens the places: big names on the sky, which takes the colours of
    // the one that's pointed at.
    const whereButton = document.querySelector('.where');
    const atlas = document.querySelector('.atlas');
    const atlasList = atlas.querySelector('.atlas-list');
    const nameOf = (name) => (name === 'all' ? 'Everywhere' : name);
    const placeButtons = ['all', ...groupNames].map((name) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.group = name;
        const word = document.createElement('span');
        word.textContent = plain(nameOf(name));
        const count = document.createElement('sup');
        count.textContent = name === 'all' ? photos.length : countOf(name);
        button.append(word, count);
        const point = () => setSky(placeSky(name));
        button.addEventListener('pointerenter', (event) => event.pointerType === 'mouse' && point());
        button.addEventListener('focus', point);
        button.addEventListener('click', () => closeAtlas(name));
        atlasList.append(button);
        return button;
    });
    atlasList.addEventListener('pointerleave', () => atlasOpen && setSky(placeSky(chosen)));

    function markPlace() {
        placeButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.group === chosen)));
        whereButton.querySelector('.where-name').textContent = nameOf(chosen);
        whereButton.querySelector('.where-count').textContent = chosen === 'all' ? photos.length : countOf(chosen);
        whereButton.setAttribute('aria-label', `Places, now ${nameOf(chosen)}`);
        hint.textContent = chosen === 'all' ? 'Drag to explore' : '';
    }

    let atlasOpen = false, atlasGone = null;
    function openAtlas() {
        if (atlasOpen || viewerOpen) return;
        landNow();
        atlasOpen = true;
        clearTimeout(atlasGone);
        atlas.hidden = false;
        atlas.getBoundingClientRect(); // so it can fade in
        document.body.classList.add('is-choosing');
        whereButton.setAttribute('aria-expanded', 'true');
        velX = velY = 0;
        melt(1, { takes: 260, spread: 300, x: window.innerWidth, y: 0 });
        placeButtons.find((b) => b.dataset.group === chosen).focus({ preventScroll: true, focusVisible: false });
    }

    // With a place: that's where it goes. Without: everything as it was.
    function closeAtlas(name) {
        if (!atlasOpen) return;
        atlasOpen = false;
        document.body.classList.remove('is-choosing');
        whereButton.setAttribute('aria-expanded', 'false');
        atlasGone = setTimeout(() => (atlas.hidden = true), 220);
        if (name && name !== chosen) choose(name);
        else {
            setSky(placeSky(chosen));
            melt(0, { x: window.innerWidth, y: 0 });
        }
        whereButton.focus({ preventScroll: true, focusVisible: false });
    }

    whereButton.addEventListener('click', () => (atlasOpen ? closeAtlas() : openAtlas()));
    atlas.addEventListener('click', (event) => event.target.closest('button') || closeAtlas());
    document.addEventListener('keydown', (event) => {
        if (!atlasOpen) return;
        if (event.key === 'Escape') closeAtlas();
        // Up and down go through the places
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        placeButtons[mod(placeButtons.indexOf(document.activeElement) + step, placeButtons.length)].focus();
    });

    // Deals the photos again
    document.querySelector('.shuffle').addEventListener('click', () => {
        if (viewerOpen) return;
        closeAtlas();
        change(() => {
            for (let i = list.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [list[i], list[j]] = [list[j], list[i]];
            }
            if (!isSet()) list = randomOrder = spreadOut(list);
            else list = list.slice();
            layOut();
        });
    });

    // Set the place without animating (on load), or with the fade (on choosing)
    function applyGroup(name) {
        group = chosen = groupNames.includes(name) ? name : 'all';
        list = photosFor(group);
        layOut();
    }

    function layOut() {
        velX = velY = 0;
        if (isSet()) describePlace();
        measure();
        offX = isSet() ? 0 : (window.innerWidth % cellW) / 2;
        offY = isSet() ? 0 : startY();
        buildTiles();
        if (isSet()) wall.scrollTo(0, 0);
        else applyScroll();
        render();
    }

    // Changes what's on the wall while it's faded out. Asked for something else
    // while it's still fading? Then that is what appears.
    let changing = null;
    function change(what) {
        const waiting = !!changing;
        changing = what;
        if (waiting) return;
        landNow();
        wall.classList.add('is-switching');
        melt(1, { takes: 220, spread: 120 });
        setTimeout(() => {
            changing();
            changing = null;
            melt(0, { takes: 560, spread: 520 });
            requestAnimationFrame(() => wall.classList.remove('is-switching'));
        }, 260);
    }

    function choose(name) {
        if (name === chosen || viewerOpen) return;
        chosen = name; // so the highlight, the link and the sky change straight away
        markPlace();
        setHash();
        setSky(placeSky(name));
        velX = velY = 0;
        change(() => applyGroup(chosen));
    }

    // Links: gallery#japan, or plain gallery for everything
    function setHash() {
        const hash = chosen === 'all' ? '' : '#' + slug(chosen);
        history.replaceState(history.state, '', location.pathname + hash);
    }

    function fromHash() {
        const wanted = decodeURIComponent(location.hash.slice(1));
        if (wanted.startsWith('photo-')) return { group: 'all', photo: wanted.slice(6) };
        return { group: groupNames.find((name) => slug(name) === wanted) || 'all' };
    }

    window.addEventListener('hashchange', () => {
        const target = fromHash();
        if (target.photo) return; // set by opening a photo, not a place to go to
        choose(target.group);
    });

    // The letters of the names are measured again once the fonts are there
    if (document.fonts) {
        document.fonts.ready.then(() => {
            if (isSet()) layOut();
        });
    }

    // ------------------------------------------------- first visit on a phone

    // A one-time note explaining the wall; it goes as soon as they touch it
    function showTouchHint() {
        const note = document.querySelector('.touch-hint');
        if (!note || !window.matchMedia('(hover: none)').matches) return;
        try {
            if (localStorage.getItem('seen-touch-hint')) return;
            localStorage.setItem('seen-touch-hint', '1');
        } catch (e) { return; }
        note.hidden = false;
        setTimeout(() => note.classList.add('is-showing'), 900);
        const hide = () => {
            note.classList.remove('is-showing');
            setTimeout(() => (note.hidden = true), 600);
            wall.removeEventListener('touchstart', hide);
        };
        wall.addEventListener('touchstart', hide, { passive: true });
        setTimeout(hide, 6500);
    }

    // ----------------------------------------------------------------- start

    const initial = fromHash();
    group = chosen = initial.group;
    list = photosFor(group);
    setSky(placeSky(group));
    if (isSet()) describePlace();
    measure();
    if (!isSet()) list = randomOrder = spreadOut(randomOrder);
    // Start with a photo-filled view centred on the screen
    offX = isSet() ? 0 : (window.innerWidth % cellW) / 2;
    offY = isSet() ? 0 : startY();
    buildTiles();
    if (isSet()) wall.scrollTo(0, 0);
    else applyScroll();
    render();
    markPlace();

    // A shared photo link (gallery#photo-family-mart): the wall arrives with that
    // photo in the middle, and then it opens
    const linked = photos.findIndex((p) => p.id === initial.photo);
    if (initial.photo) history.replaceState(null, '', location.pathname); // so back returns to the wall
    if (linked >= 0) {
        bringTo(linked, middleCell(), true);
        fetchPhoto(photos[linked].src);
    }

    // Arriving: keep showing only the moving sky until every photo on the screen is
    // ready, then fade the whole wall in as one (a single cheap fade, rather than
    // dozens of photos animating while they load). The others follow by themselves.
    const prepared = Promise.all(tiles.filter(onScreen).map((tile) => (haze ? tile.texture.ready : tile.img.decode().catch(() => {}))));
    const handing = haze && setInterval(() => haze.take(3), 16);
    const atLeast = new Promise((resolve) => setTimeout(resolve, 150));
    const atMost = new Promise((resolve) => setTimeout(resolve, 4000));
    Promise.race([Promise.all([prepared, atLeast]), atMost]).then(() => {
        dirty = true;
        clearInterval(handing);
        melt(0, { takes: 900, spread: 900 });
        requestAnimationFrame(frame);
        requestAnimationFrame(() => {
            wall.classList.add('is-in');
            document.body.classList.add('is-arrived');
            // After the slow arrival fade, switch to the quick timing used when
            // photos open and close
            setTimeout(() => document.body.classList.add('is-settled'), 900);
            if (linked >= 0) setTimeout(() => openPhoto(photos[linked].id), 400);
            else showTouchHint();
        });
        // The rest of the wall, quietly, so there's never a gap however fast it's moved
        if (haze && !saving) photos.forEach((photo) => haze.load(photo.small));
        else if (!saving) {
            photos.forEach((photo) => {
                const img = new Image();
                img.fetchPriority = 'low';
                img.src = photo.wall;
            });
        }
    });

    // ------------------------------------------------------------------ share

    // Phones get the native share sheet; computers copy the link
    const shareButton = viewer.querySelector('.viewer-share');
    const shareLabel = shareButton.querySelector('span');
    shareButton.addEventListener('click', async () => {
        const photo = photos[current];
        const url = location.origin + '/p/' + photo.id;
        if (navigator.share && window.matchMedia('(hover: none)').matches) {
            try {
                await navigator.share({ title: photo.title + ' — at the mirage', url });
            } catch (e) {}
            return;
        }
        try {
            await navigator.clipboard.writeText(url);
            shareLabel.textContent = 'Link copied';
        } catch (e) {
            shareLabel.textContent = url;
        }
        clearTimeout(shareButton.reset);
        shareButton.reset = setTimeout(() => (shareLabel.textContent = 'Share'), 2000);
    });
})();
