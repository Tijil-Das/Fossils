import { useEffect, useRef } from "react";

const CONFIG = {
    skyTop: [0.01, 0.01, 0.04],
    skyBottom: [0.04, 0.08, 0.18],
    sunColor: [0.85, 0.9, 1.0],
    sunPos: [0.85, 0.8],
    sunSize: 0.08,
    lightColor: [0.3, 0.4, 0.6],
    cloudShadow: [0.03, 0.04, 0.08],
    rayIntensity: 0.15,
    horizonY: 0.25,  // Lowered water level
    oceanColor: [0.02, 0.03, 0.08],
};

export default function MoonlightBackground() {
    const canvasRef = useRef(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        const gl = canvas.getContext("webgl");
        if (!gl) return;

        const resize = () => {
            canvas.width = window.innerWidth;
            canvas.height = window.innerHeight;
            gl.viewport(0, 0, canvas.width, canvas.height);
        };
        resize();
        window.addEventListener('resize', resize);

        const vsSource = `
            attribute vec2 position;
            void main() { gl_Position = vec4(position, 0.0, 1.0); }
        `;

        const fsSource = `
            precision highp float;

            uniform vec2 u_resolution;
            uniform float u_time;
            uniform vec3 u_skyTop;
            uniform vec3 u_skyBottom;
            uniform vec3 u_sunColor;
            uniform vec2 u_sunPos;
            uniform float u_sunSize;
            uniform vec3 u_lightColor;
            uniform vec3 u_cloudShadow;
            uniform float u_rayIntensity;
            uniform float u_horizonY;
            uniform vec3 u_oceanColor;

            float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
            float noise(vec2 p) {
                vec2 i = floor(p); vec2 f = fract(p);
                f = f * f * (3.0 - 2.0 * f);
                return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                           mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
            }

            float fbm(vec2 p) {
                float v = 0.0; float a = 0.5;
                for (int i = 0; i < 4; i++) { 
                    v += a * noise(p); 
                    p = mat2(0.8, -0.6, 0.6, 0.8) * p * 2.1; 
                    a *= 0.5; 
                }
                return v;
            }

            void main() {
                vec2 uv = gl_FragCoord.xy / u_resolution.xy;
                float aspect = u_resolution.x / u_resolution.y;
                vec2 p = vec2(uv.x * aspect, uv.y);
                float time = u_time * 0.15;

                float horizon = u_horizonY;
                vec2 sunPosC = vec2(u_sunPos.x * aspect, u_sunPos.y);
                float sunDist = length(p - sunPosC);

                if (uv.y > horizon) {
                    // NIGHT SKY
                    float skyY = (uv.y - horizon) / (1.0 - horizon);
                    vec3 sky = mix(u_skyBottom, u_skyTop, pow(skyY, 0.7));
                    
                    // Moon glow
                    float moonGlow = exp(-sunDist * 4.0) * 0.8;
                    sky += moonGlow * u_sunColor * u_rayIntensity;
                    
                    // Moon core with DETAILED craters
                    float moonCore = smoothstep(u_sunSize + 0.01, u_sunSize, sunDist);
                    vec3 moonColor = u_sunColor;
                    if (moonCore > 0.0) {
                        vec2 moonUV = (p - sunPosC) / u_sunSize;
                        
                        // Main craters
                        float crater1 = smoothstep(0.35, 0.2, length(moonUV - vec2(-0.3, 0.2)));
                        float crater2 = smoothstep(0.25, 0.15, length(moonUV - vec2(0.3, -0.2)));
                        float crater3 = smoothstep(0.2, 0.1, length(moonUV - vec2(0.1, 0.4)));
                        
                        // Noise craters for realistic texture
                        float craterNoise = fbm(moonUV * 4.0);
                        float smallCraters = smoothstep(0.6, 0.8, craterNoise) * 0.3;
                        
                        float craters = (crater1 + crater2 + crater3) * 0.15 + smallCraters;
                        moonColor = u_sunColor * (1.0 - craters);
                    }
                    
                    // Night clouds (Moonlight Profile - Cirrus)
                    // Scale: Small, scattered features (high freq)
                    vec2 cloudUV = vec2(p.x * 1.5, skyY * 1.5);
                    vec2 drift = vec2(time * 0.2, 0.0);  // Faster drift
                    
                    // Thicker wispy noise
                    float cover = fbm(cloudUV * 1.2 + drift);
                    float detail = fbm(cloudUV * 3.0 + drift * 0.5);
                    
                    // Increased density (0.5->0.35 start) and opacity (0.5->0.85 multiplier)
                    float cloudDensity = smoothstep(0.35, 0.8, mix(cover, detail, 0.4)) * 0.85;
                    vec3 cloudCol = mix(u_cloudShadow, u_lightColor * 0.6, smoothstep(0.3, 0.7, detail));
                    
                    vec3 skyWithMoon = sky + moonCore * moonColor * 1.5;
                    gl_FragColor = vec4(mix(skyWithMoon, cloudCol, cloudDensity), 1.0);
                } else {
                    // DARK OCEAN with waves
                    float depth = uv.y / horizon;
                    vec3 water = mix(u_oceanColor * 0.25, u_oceanColor * 0.55, depth);
                    
                    // Wave texture - MORE visible
                    float waveSpeed = time * 2.5;
                    vec2 swellUV = vec2(p.x * 0.6, depth * 5.0 + waveSpeed * 0.3);
                    float swell = fbm(swellUV);
                    vec2 rippleUV = vec2(p.x * 1.5, depth * 10.0 + waveSpeed * 0.6);
                    float ripple = fbm(rippleUV);
                    vec2 fineUV = vec2(p.x * 3.5, depth * 18.0 + waveSpeed);
                    float fine = fbm(fineUV);
                    float waves = swell * 0.4 + ripple * 0.35 + fine * 0.25;
                    
                    // MORE visible crest highlights (moonlit shimmer)
                    float crest = smoothstep(0.45, 0.65, waves);
                    float trough = smoothstep(0.45, 0.25, waves);
                    water += crest * u_lightColor * 0.2 * (0.5 + depth * 0.5);
                    water -= trough * vec3(0.03, 0.03, 0.04) * (0.5 + depth * 0.5);
                    
                    // Moon reflection - GLITTERING effect
                    float moonX = sunPosC.x;
                    float distFromMoonX = abs(p.x - moonX);
                    float pathWidth = u_sunSize * (1.2 + (1.0 - depth) * 2.5);
                    float reflectionStrength = smoothstep(pathWidth, 0.0, distFromMoonX);
                    reflectionStrength *= (0.3 + 0.7 * depth);  // Strongest at horizon
                    
                    // Glitter sparkles - high frequency noise for realistic water sparkle
                    vec2 sparkleUV = vec2(p.x * 8.0, depth * 30.0 + waveSpeed * 2.0);
                    float sparkle = noise(sparkleUV);
                    float glitter = smoothstep(0.7, 0.95, sparkle);  // Only brightest peaks
                    
                    // Combine stripes and glitter
                    float reflectionStripes = smoothstep(0.35, 0.7, fine);
                    reflectionStrength *= (0.3 + reflectionStripes * 0.5 + glitter * 0.4);
                    water += reflectionStrength * u_sunColor * 0.6;
                    
                    // Horizon blend
                    float mist = smoothstep(horizon * 0.5, horizon, uv.y);
                    gl_FragColor = vec4(mix(water, u_skyBottom, mist * 0.8), 1.0);
                }
            }
        `;

        function createShader(type, source) {
            const shader = gl.createShader(type);
            gl.shaderSource(shader, source);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
                console.error(gl.getShaderInfoLog(shader));
                return null;
            }
            return shader;
        }

        const vs = createShader(gl.VERTEX_SHADER, vsSource);
        const fs = createShader(gl.FRAGMENT_SHADER, fsSource);
        if (!vs || !fs) return;

        const program = gl.createProgram();
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);

        const positionLocation = gl.getAttribLocation(program, "position");
        const uRes = gl.getUniformLocation(program, "u_resolution");
        const uTime = gl.getUniformLocation(program, "u_time");

        const locs = {
            skyTop: gl.getUniformLocation(program, "u_skyTop"),
            skyBottom: gl.getUniformLocation(program, "u_skyBottom"),
            sunColor: gl.getUniformLocation(program, "u_sunColor"),
            sunPos: gl.getUniformLocation(program, "u_sunPos"),
            sunSize: gl.getUniformLocation(program, "u_sunSize"),
            lightColor: gl.getUniformLocation(program, "u_lightColor"),
            cloudShadow: gl.getUniformLocation(program, "u_cloudShadow"),
            rayIntensity: gl.getUniformLocation(program, "u_rayIntensity"),
            horizonY: gl.getUniformLocation(program, "u_horizonY"),
            oceanColor: gl.getUniformLocation(program, "u_oceanColor"),
        };

        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

        gl.useProgram(program);
        gl.enableVertexAttribArray(positionLocation);
        gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);

        let animationId;
        function render(time) {
            gl.viewport(0, 0, canvas.width, canvas.height);
            gl.uniform2f(uRes, canvas.width, canvas.height);
            gl.uniform1f(uTime, time * 0.001);

            gl.uniform3fv(locs.skyTop, CONFIG.skyTop);
            gl.uniform3fv(locs.skyBottom, CONFIG.skyBottom);
            gl.uniform3fv(locs.sunColor, CONFIG.sunColor);
            gl.uniform2fv(locs.sunPos, CONFIG.sunPos);
            gl.uniform1f(locs.sunSize, CONFIG.sunSize);
            gl.uniform3fv(locs.lightColor, CONFIG.lightColor);
            gl.uniform3fv(locs.cloudShadow, CONFIG.cloudShadow);
            gl.uniform1f(locs.rayIntensity, CONFIG.rayIntensity);
            gl.uniform1f(locs.horizonY, CONFIG.horizonY);
            gl.uniform3fv(locs.oceanColor, CONFIG.oceanColor);

            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
            animationId = requestAnimationFrame(render);
        }
        animationId = requestAnimationFrame(render);

        return () => {
            window.removeEventListener('resize', resize);
            if (animationId) cancelAnimationFrame(animationId);
        };
    }, []);

    return (
        <canvas
            ref={canvasRef}
            style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", zIndex: 0 }}
        />
    );
}
