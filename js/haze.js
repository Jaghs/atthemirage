// Draws the wall's photos as if they're seen through hot air: they ripple while the
// wall moves and are perfectly still when it stands still, they shimmer away into the
// haze at the bottom of the screen, and there's colour only where the light falls
// (around the mouse, or in the middle of a phone's screen). gallery.js says where
// each photo is; the buttons themselves stay ordinary, unseen parts of the page.
// Without WebGL 2 there's no haze, and gallery.js shows plain pictures instead.
window.createHaze = function (canvas) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
    if (!gl) return null;

    const vertexSource = `#version 300 es
        in vec2 corner;               // 0 to 1 across the photo
        uniform vec4 box;             // where it is on the screen, in CSS pixels: left, top, width, height
        uniform vec2 view;
        uniform vec2 pull;            // how fast the wall moves, -1 to 1 each way
        out vec2 uv;
        out vec2 at;
        void main() {
            uv = corner;
            at = box.xy + corner * box.zw;
            // In motion the middle of the wall lags behind a little and the sides bend
            // away, like cloth; standing still every photo is exactly in its place
            vec2 off = (at - view * 0.5) / (view * 0.5);
            float far = dot(off, off);
            vec2 p = at - pull * 70.0 * max(0.0, 1.0 - far * 0.55);
            p += off * far * length(pull) * 22.0;
            gl_Position = vec4(p.x / view.x * 2.0 - 1.0, 1.0 - p.y / view.y * 2.0, 0.0, 1.0);
        }`;

    const fragmentSource = `#version 300 es
        precision highp float;
        in vec2 uv;
        in vec2 at;
        uniform sampler2D photo;
        uniform vec4 box;
        uniform vec2 view;
        uniform vec2 pull;
        uniform float time;
        uniform float seed;
        uniform float melt;           // 0 = there, 1 = gone into the haze
        uniform float lit;            // 1 = pointed at
        uniform vec3 light;           // where the light falls, and how far
        uniform float ground;         // how high the haze at the bottom reaches
        out vec4 colour;

        float hash(vec2 p) {
            p = fract(p * vec2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
        }

        // Soft, cloudy, without any pattern
        float cloud(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                       mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
        }

        void main() {
            vec2 from = uv;
            float heat = min(1.0, length(pull));

            // Hot air: only while it moves
            from.x += (sin(at.y * 0.050 + time * 7.0) * 0.020 + sin(at.y * 0.13 - time * 11.0) * 0.010) * heat;

            // Melting: the photo is drawn out by the air and goes in clouds, not all at once
            float there = 1.0;
            if (melt > 0.001) {
                vec2 drift = at * vec2(0.011, 0.020) + seed * 7.3;
                float a = cloud(drift + vec2(0.0, time * 0.9)), b = cloud(drift * 2.3 - vec2(0.0, time * 0.6));
                from += (vec2(a, b) - 0.5) * vec2(0.55, 0.34) * melt;
                there *= 1.0 - smoothstep(-0.30, 0.30, melt * 1.6 - 0.30 - (a * 0.65 + b * 0.35));
            }

            // Near the ground the air shimmers, more and more, until nothing is left,
            // like a road in the heat
            float low = clamp((at.y - (view.y - ground)) / ground, 0.0, 1.0);
            if (low > 0.0) {
                float sway = sin(at.y * 0.16 - time * 2.2 + sin(at.x * 0.012 + time * 0.7) * 1.6) + 0.5 * sin(at.y * 0.37 + time * 3.1);
                from.x += sway * 0.034 * low * low;
                there *= 1.0 - smoothstep(0.10, 0.92, low + (cloud(vec2(at.x * 0.010, at.y * 0.035 - time * 0.5)) - 0.5) * 0.34);
            }
            // At the top it simply fades out behind what's written there
            there *= smoothstep(8.0, 84.0, at.y);

            // Its own edges, with slightly round corners
            vec2 q = abs((from - 0.5) * box.zw) - box.zw * 0.5 + 4.0;
            there *= 1.0 - smoothstep(-0.6, 0.6, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 4.0);
            if (there < 0.004) discard;

            vec3 real = texture(photo, from).rgb;
            float grey = dot(real, vec3(0.2126, 0.7152, 0.0722));
            // The light has a soft, wavering edge
            float wave = sin(at.x * 0.017 + time * 0.9) * sin(at.y * 0.021 - time * 0.7) * light.z * 0.12;
            float shine = 1.0 - smoothstep(light.z * 0.30, light.z, distance(at, light.xy) + wave);
            shine = light.z > 1.0 ? shine : 0.0;
            float warm = max(shine, lit);
            float deep = mix(grey, grey * grey * (3.0 - 2.0 * grey), 0.35) * 0.92; // b&w with some depth
            vec3 c = mix(vec3(deep), real * 1.03, warm);
            colour = vec4(c, 1.0) * there;
        }`;

    function compile(type, source) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
        console.warn('haze: shader failed to compile', gl.getShaderInfoLog(shader));
        return null;
    }
    const vs = compile(gl.VERTEX_SHADER, vertexSource), fs = compile(gl.FRAGMENT_SHADER, fragmentSource);
    if (!vs || !fs) return null;
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);

    // Each photo is a fine net rather than one flat piece, so it can bend
    const FINE = 10, net = [];
    for (let y = 0; y < FINE; y++) {
        for (let x = 0; x < FINE; x++) {
            const a = [x, y], b = [x + 1, y], c = [x, y + 1], d = [x + 1, y + 1];
            [a, b, c, c, b, d].forEach(([u, v]) => net.push(u / FINE, v / FINE));
        }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(net), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, 'corner');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

    const u = {};
    ['box', 'view', 'pull', 'time', 'seed', 'melt', 'lit', 'light', 'ground'].forEach((name) => (u[name] = gl.getUniformLocation(program, name)));
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // ---- the photos, handed to the graphics card one or two at a time, so it never stutters
    const textures = new Map(), waiting = [];
    const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
    function load(url) {
        if (textures.has(url)) return textures.get(url);
        const img = new Image(), entry = { url, texture: null };
        entry.ready = new Promise((resolve) => (entry.done = resolve));
        img.src = url;
        img.decode().then(() => waiting.push([entry, img]), () => {
            textures.delete(url);
            entry.done(false);
        });
        textures.set(url, entry);
        return entry;
    }
    function hand([entry, img]) {
        entry.texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, entry.texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4);
        entry.done(true);
    }
    // Hands over what has arrived; also before the wall is shown
    function take(most) {
        for (let i = 0; i < most && waiting.length; i++) hand(waiting.shift());
    }

    let lost = false;
    canvas.addEventListener('webglcontextlost', (event) => {
        event.preventDefault();
        lost = true;
    });

    return {
        load,
        take,
        get lost() { return lost; },
        // tiles: [{ left, top, width, height, photo, melt, lit, seed }]
        draw(tiles, { time, pull, light, ground }) {
            const dense = Math.min(window.devicePixelRatio || 1, 2);
            const w = canvas.clientWidth, h = canvas.clientHeight;
            const wide = Math.round(w * dense), high = Math.round(h * dense);
            if (canvas.width !== wide || canvas.height !== high) {
                canvas.width = wide;
                canvas.height = high;
                gl.viewport(0, 0, wide, high);
            }
            take(2);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.uniform2f(u.view, w, h);
            gl.uniform2f(u.pull, pull[0], pull[1]);
            gl.uniform1f(u.time, time);
            gl.uniform3f(u.light, light[0], light[1], light[2]);
            gl.uniform1f(u.ground, ground);
            for (const t of tiles) {
                if (!t.photo.texture || t.melt > 0.995) continue;
                gl.bindTexture(gl.TEXTURE_2D, t.photo.texture);
                gl.uniform4f(u.box, t.left, t.top, t.width, t.height);
                gl.uniform1f(u.melt, t.melt);
                gl.uniform1f(u.lit, t.lit);
                gl.uniform1f(u.seed, t.seed);
                gl.drawArrays(gl.TRIANGLES, 0, net.length / 2);
            }
        },
    };
};
