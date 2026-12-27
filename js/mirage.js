// Animated "mirage" background: a soft, grainy ribbon of colour drifting
// across the screen, drawn with a tiny WebGL shader (no libraries, no video).
// Falls back to a still CSS gradient (see .no-webgl in styles.css) if WebGL is
// unavailable; the still gradient is never shown otherwise, so it can't flash.
(function () {
    const canvas = document.querySelector('.mirage');
    const fallBack = () => document.documentElement.classList.add('no-webgl');
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
    if (!gl) {
        console.warn('mirage: WebGL unavailable, showing the still background');
        fallBack();
        return;
    }

    const vertexSource = `
        attribute vec2 position;
        void main() { gl_Position = vec4(position, 0.0, 1.0); }
    `;

    const fragmentSource = `
        #ifdef GL_FRAGMENT_PRECISION_HIGH
        precision highp float;
        #else
        precision mediump float;
        #endif

        uniform vec2 resolution;
        uniform float time;
        uniform vec3 top, upper, lower, base; // the ribbon's colours, from top to bottom
        uniform float bloom;  // 0 = a tight band behind the title, 1 = filling the screen
        uniform float anchor; // height of the title's centre (0 = bottom, 1 = top)
        uniform vec4 sun;     // the way in: its centre and radius in pixels, and how far it's open

        float hash(vec2 p) {
            p = fract(p * vec2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
        }

        // Like smoothstep, but its curvature also eases in and out, so the start and
        // end of a blend leave no visible line.
        float ease(float a, float b, float x) {
            float t = clamp((x - a) / (b - a), 0.0, 1.0);
            return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
        }

        void main() {
            vec2 uv = gl_FragCoord.xy / resolution;
            float aspect = resolution.x / resolution.y;
            float portrait = clamp(1.0 / aspect, 1.0, 2.2);
            float t = time;

            // The ribbon behaves like silk in a breeze: waves roll along its
            // length while its thickness swells and pinches independently.
            // At rest it lies close behind the title; in the gallery it's all over. Inside
            // the sun, as that opens, it's already the gallery's sky.
            float away = length(gl_FragCoord.xy - sun.xy);
            float disc = sun.z > 0.0 ? 1.0 - smoothstep(sun.z - 1.2, sun.z + 1.2, away) : 0.0;
            float out_ = mix(bloom, 1.0, disc * sun.w);
            float b = out_ * out_ * (3.0 - 2.0 * out_);
            float x = uv.x;
            float waves = mix(0.5, 1.0, b);
            float centre = mix(anchor, 0.48, b) + mix(0.14, 0.40, b) * (x - 0.5) / portrait
                + waves * (0.090 * sin(x * 2.2 - t * 0.42)
                         + 0.055 * sin(x * 1.3 + t * 0.27 + 1.7)
                         + 0.025 * sin(x * 4.3 + t * 0.61 + 0.6));

            float swell = 0.5 + 0.5 * sin(x * 2.7 + t * 0.47 + 2.0);
            float pinch = 0.55 + 0.45 * sin(x * 1.6 - t * 0.31 + 0.4);
            // (Kept smooth on purpose: an earlier sqrt() here creased the ribbon into a
            // thin line that travelled right to left whenever the swell bottomed out.)
            float shape = mix(0.25, 1.0, swell) * pinch;
            float half_width = mix(0.075 + 0.10 * shape, 0.10 + 0.19 * shape, b) / pow(portrait, 0.15);

            float d = uv.y - centre;

            // Every curve below is smooth all the way through, with no point where an
            // easing starts or stops. On a black sky the eye picks out any such point
            // as a faint line that slides along with the ribbon.

            // Position across the ribbon for colouring (0 = top, 1 = bottom), with a
            // smooth minimum width so the colours never squeeze together where it pinches.
            float k = 0.5 - 0.5 * d / sqrt(half_width * half_width + 0.011);

            vec3 colour = mix(top, upper, ease(-0.1, 0.45, k));
            colour = mix(colour, lower, ease(0.25, 0.80, k));
            colour = mix(colour, base, ease(0.65, 1.20, k));

            // How strongly the ribbon shows: a soft glow, full in the middle and dying
            // away smoothly. The top dissolves a little more gently than the bottom.
            float spreadTop = mix(0.07, 0.12, b) + 1.3 * half_width;
            float spreadBottom = mix(0.06, 0.11, b) + 1.2 * half_width;
            float above = 1.0 / (1.0 + exp(-d / 0.04));
            float u = d / mix(spreadBottom, spreadTop, above);
            float edge = exp(-u * u * (0.6 + 0.4 * u * u));

            vec3 c = colour * edge * 0.95; // over true black, for OLED screens

            // The sun: bright at the top, and from its middle down it breaks up into
            // slits of haze like the title, each gap a little wider than the last. The
            // slits sink slowly, as if it's setting. Opening, it turns into the sky.
            if (sun.z > 0.0) {
                float q = clamp(0.5 - (gl_FragCoord.y - sun.y) / (2.0 * sun.z), 0.0, 1.0);
                float s = clamp((q - 0.40) / 0.60, 0.0, 1.0);
                float soft = 0.02 + 4.5 / sun.z;
                float gap = s * 0.66;
                float slits = s > 0.0 ? smoothstep(gap - soft, gap + soft, fract(s * 5.0 - t * 0.10)) : 1.0;
                vec3 light = mix(min(lower * 1.15 + vec3(0.10, 0.12, 0.08), 1.0), base * 1.05, ease(0.0, 1.0, q));
                float shut = 1.0 - sun.w;
                c += light * exp(-max(0.0, away - sun.z) / (sun.z * 0.55)) * 0.34 * (1.0 - disc) * shut;
                c = mix(c, light, disc * slits * shut);
                // Its edge glows while it opens
                c += light * (exp(-abs(away - sun.z) / 26.0) * 2.4 * shut + exp(-abs(away - sun.z) / 44.0) * 0.55) * sun.w;
                edge = max(edge, disc * shut);
            }

            // Fine, subtle grain, mostly within the ribbon (fixed to the pixel grid so
            // it doesn't flicker). The empty sky gets none, so it stays pure black.
            c += (hash(gl_FragCoord.xy) - 0.5) * 0.03 * edge;
            c = max(c, 0.0);

            gl_FragColor = vec4(c, 1.0);
        }
    `;

    function compile(type, source) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
        console.warn('mirage: shader failed to compile', gl.getShaderInfoLog(shader));
        return null;
    }

    const vs = compile(gl.VERTEX_SHADER, vertexSource);
    const fs = compile(gl.FRAGMENT_SHADER, fragmentSource);
    if (!vs || !fs) {
        fallBack();
        return;
    }

    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        console.warn('mirage: shader failed to link', gl.getProgramInfoLog(program));
        fallBack();
        return;
    }
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'position');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    const uResolution = gl.getUniformLocation(program, 'resolution');
    const uTime = gl.getUniformLocation(program, 'time');
    const uBloom = gl.getUniformLocation(program, 'bloom');
    const uAnchor = gl.getUniformLocation(program, 'anchor');
    const uSun = gl.getUniformLocation(program, 'sun');
    const uColours = ['top', 'upper', 'lower', 'base'].map((name) => gl.getUniformLocation(program, name));

    // The sky's colours: it drifts from the ones it has to the ones it's given
    const numbers = (colours) => colours.map((hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255));
    let wanted = numbers((window.SKIES && window.SKIES.dusk) || ['#4d4299', '#94458c', '#eb7352', '#cc5445']);
    let colours = wanted;

    // Render at the screen's real pixel density (up to 2x) so the grain stays
    // fine instead of being stretched into visible specks. Pages where the sky is
    // only a dim backdrop (the gallery) can ask for less, to keep things smooth.
    const maxResolution = Number(canvas.dataset.maxResolution) || 2;
    function resize() {
        const ratio = Math.min(window.devicePixelRatio || 1, maxResolution);
        const width = Math.round(canvas.clientWidth * ratio);
        const height = Math.round(canvas.clientHeight * ratio);
        if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
            gl.viewport(0, 0, width, height);
        }
        gl.uniform2f(uResolution, width, height);
    }

    // Pages without a title (the gallery) start fully bloomed. Arriving from the
    // splash page, pick up the ribbon exactly where it was so the motion carries on.
    const title = document.querySelector('.title');
    const bloom = title ? 0 : 1;
    let time = 20; // start mid-drift rather than at t = 0
    let continuing = false;
    try {
        const handoff = JSON.parse(sessionStorage.getItem('mirage') || 'null');
        sessionStorage.removeItem('mirage');
        if (handoff && !title) {
            time = handoff.time;
            if (handoff.colours) colours = wanted = handoff.colours;
            continuing = true;
        }
    } catch (e) {}
    let last = null;

    function anchorHeight() {
        if (!title) return 0.5;
        const rect = title.getBoundingClientRect();
        return 1 - (rect.top + rect.height / 2) / window.innerHeight;
    }

    // The sun on the entry page stands where its link is. It swells a little when
    // it's pointed at, gives way when it's pressed, and then opens until it fills
    // the screen, however big that is.
    const place = document.querySelector('.sun');
    let size = 1, sizeGoal = 1, opening = null;
    function sunNow(now, dt) {
        if (!place) return [0, 0, 0, 0];
        const rect = place.getBoundingClientRect(), dense = canvas.width / canvas.clientWidth;
        const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
        size += (sizeGoal - size) * (1 - Math.exp(-dt * 14));
        let r = rect.width / 2 * size, open = 0;
        if (opening) {
            const p = Math.min(1, (now - opening.start) / opening.duration);
            const far = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)) + 300;
            r *= Math.pow(far / r, easeInOut(p)); // evenly to the eye, like coming closer
            open = Math.min(1, Math.max(0, (p - 0.12) / 0.5));
            open = open * open * (3 - 2 * open);
            if (p === 1) opening.done();
        }
        return [x * dense, canvas.height - y * dense, r * dense, open];
    }

    function easeInOut(p) {
        return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    }

    function draw(now) {
        const dt = last === null ? 0 : Math.min(now - last, 100) / 1000;
        time += dt;
        last = now;
        const near = 1 - Math.exp(-dt * 4);
        if (colours !== wanted) colours = colours.map((c, i) => c.map((v, k) => v + (wanted[i][k] - v) * near));
        resize();
        gl.uniform1f(uTime, time);
        uColours.forEach((place, i) => gl.uniform3fv(place, colours[i]));
        gl.uniform1f(uBloom, bloom);
        gl.uniform1f(uAnchor, anchorHeight());
        gl.uniform4fv(uSun, sunNow(now, dt));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // On phones and tablets that are set to less movement the sky stands still, and
    // is only drawn again when something about it changes
    const calm = window.matchMedia('(prefers-reduced-motion: reduce) and (hover: none) and (pointer: coarse)').matches;
    let running = false;
    function loop(now) {
        running = false;
        draw(now);
        if (!calm || opening) run();
    }

    function run() {
        if (running) return;
        running = true;
        requestAnimationFrame(loop);
    }

    if (calm) window.addEventListener('resize', run);

    window.mirage = {
        // Give the sky other colours: four of them, from top to bottom
        paint(sky) {
            if (!sky) return;
            wanted = numbers(sky);
            if (calm) colours = wanted;
            run();
        },
        // The sun: how big it is (1 = at rest), and opening it, on the way in
        swell(to) {
            sizeGoal = to;
            if (calm) size = to;
            run();
        },
        openSun(duration) {
            return new Promise((done) => {
                opening = { duration: calm ? 1 : duration, start: performance.now(), done };
                run();
            });
        },
        reset() {
            opening = null;
            size = sizeGoal = 1;
            run();
        },
        handoff() {
            // Remember where the ribbon is in its motion, plus a small snapshot of
            // it, so the next page can show the same sky from its very first frame.
            // A plain gradient of its colours too: that draws instantly, while
            // phones can take a moment to decode the snapshot image.
            let still = null, sky = null;
            try {
                draw(performance.now());
                const small = document.createElement('canvas');
                small.width = 320;
                small.height = Math.round(320 * canvas.height / canvas.width);
                const ctx = small.getContext('2d');
                ctx.drawImage(canvas, 0, 0, small.width, small.height);
                still = small.toDataURL('image/jpeg', 0.8);
                const column = (x) => {
                    const stops = [];
                    for (let i = 0; i <= 16; i++) {
                        const y = Math.min(small.height - 1, Math.round(i / 16 * small.height));
                        const [r, g, b] = ctx.getImageData(x, y, 1, 1).data;
                        stops.push(`rgb(${r},${g},${b}) ${(i / 16 * 100).toFixed(1)}%`);
                    }
                    return 'linear-gradient(' + stops.join(',') + ')';
                };
                sky = column(Math.round(small.width / 2));
            } catch (e) {}
            try { sessionStorage.setItem('mirage', JSON.stringify({ time, still, sky, colours })); } catch (e) {}
        },
    };

    // Draw the first frame straight away, before the page is first shown. Arriving
    // from the splash page, show it instantly so the ribbon simply carries on;
    // otherwise fade it in.
    draw(performance.now());
    if (continuing) canvas.classList.add('is-continuing');
    requestAnimationFrame(() => canvas.classList.add('is-ready'));
    run();
})();
