import { useEffect, useRef } from "react";

const CONFIG = {
    skyTop: [0.15, 0.1, 0.35],
    skyBottom: [1.0, 0.4, 0.1],
    sunColor: [1.0, 0.6, 0.2],
    sunPos: [0.5, 0.3], // Lowered sun for sunset
    sunSize: 0.15,
    lightColor: [1.0, 0.6, 0.4],
    cloudShadow: [0.25, 0.1, 0.25],
    rayIntensity: 0.5,
    horizonY: 0.3, // Lowered horizon
    oceanColor: [0.1, 0.05, 0.2],
};

export default function EveningBackground() {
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
                float time = u_time * 0.04;

                float horizon = u_horizonY;
                vec2 sunPosC = vec2(u_sunPos.x * aspect, u_sunPos.y);
                float sunDist = length(p - sunPosC);

                if (uv.y > horizon) {
                    // SUNSET SKY
                    float skyY = (uv.y - horizon) / (1.0 - horizon);
                    vec3 sky = mix(u_skyBottom, u_skyTop, pow(skyY, 0.7));
                    
                    float sunGlow = exp(-sunDist * 3.0) * 1.5;
                    sky += sunGlow * u_sunColor * u_rayIntensity;
                    
                    float sunCore = smoothstep(u_sunSize + 0.015, u_sunSize, sunDist);
                    
                    // Sunset clouds (Evening Profile - Stratus)
                    // Scale: Stretched horizontally (p.x * 0.5) to look like wind-blown layers
                    vec2 cloudUV = vec2(p.x * 0.5, skyY * 2.0);
                    vec2 drift = vec2(time * 0.8, 0.0);  // FASTER movement
                    
                    // High frequency detail for streaks
                    float cover = fbm(cloudUV * 2.0 + drift * 0.4);
                    float detail = fbm(cloudUV * 6.0 + drift * 1.2);
                    
                    // MORE clouds - lowered threshold from 0.45 to 0.3
                    float cloudDensity = smoothstep(0.3, 0.75, mix(cover, detail, 0.4));
                    
                    // UPPER SKY CLOUDS (Extra Layer)
                    // Adds small puffy clouds very high up to fill the purple void
                    vec2 upperUV = vec2(p.x * 0.8, skyY * 1.2);
                    float upperDetail = fbm(upperUV * 2.5 + drift * 0.7);
                    // MORE upper clouds - lowered threshold from 0.5 to 0.35
                    float upperDensity = smoothstep(0.35, 0.7, upperDetail) * smoothstep(0.5, 0.9, skyY);
                    
                    // Combine layers
                    cloudDensity = max(cloudDensity, upperDensity);

                    // Mask clouds near horizon (0.0 to 0.3 skyY is empty) to keep orange part clear
                    float heightMask = smoothstep(0.25, 0.5, skyY);
                    cloudDensity *= heightMask;

                    vec3 cloudCol = mix(u_cloudShadow, u_lightColor, smoothstep(0.4, 0.9, detail));
                    
                    gl_FragColor = vec4(mix(sky + sunCore * u_sunColor * 1.8, cloudCol, cloudDensity), 1.0);
                } else {
                    // SUNSET OCEAN with realistic waves
                    float depth = uv.y / horizon;
                    
                    // Base water color - Back to deep purple/blue
                    vec3 water = mix(u_oceanColor * 0.4, u_oceanColor, pow(depth, 0.5));
                    
                    // Sky reflection (Fresnel) - Reduced to prevent yellowing the whole ocean
                    // Only reflects strongly at near-glancing angles (horizon)
                    float reflectStrength = pow(depth, 3.0) * 0.5;
                    water = mix(water, u_skyBottom, reflectStrength);
                    
                    // Wave texture
                    float waveSpeed = time * 3.0;
                    vec2 swellUV = vec2(p.x * 0.8, depth * 6.0 + waveSpeed * 0.5);
                    float swell = fbm(swellUV);
                    vec2 rippleUV = vec2(p.x * 2.0, depth * 12.0 + waveSpeed);
                    float ripple = fbm(rippleUV);
                    vec2 fineUV = vec2(p.x * 4.0, depth * 20.0 + waveSpeed * 1.5);
                    float fine = fbm(fineUV);
                    float waves = swell * 0.4 + ripple * 0.35 + fine * 0.25;
                    
                    float crest = smoothstep(0.45, 0.7, waves);
                    float trough = smoothstep(0.45, 0.2, waves);
                    water += crest * u_lightColor * 0.15 * (0.5 + depth * 0.5);
                    water -= trough * vec3(0.06, 0.04, 0.03) * (0.5 + depth * 0.5);

                    // Sun reflection - FIXED to start immediately at horizon
                    float sunX = sunPosC.x;
                    float distFromSunX = abs(p.x - sunX);
                    float pathWidth = u_sunSize * (1.5 + (1.0 - depth) * 3.0);
                    float reflectionStrength = smoothstep(pathWidth, 0.0, distFromSunX);
                    
                    // INVERT: Strongest at horizon (depth=1), fading down
                    reflectionStrength *= (0.3 + 0.7 * depth);
                    
                    float reflectionStripes = smoothstep(0.3, 0.7, fine);
                    reflectionStrength *= (0.4 + reflectionStripes * 0.6);
                    water += reflectionStrength * u_sunColor * 0.8;

                    // Horizon blend - INVISIBLE BOUNDARY
                    float mist = smoothstep(horizon * 0.4, horizon * 1.02, uv.y);
                    
                    // Match sky color exactly at the horizon line
                    float sunProximity = smoothstep(u_sunSize * 5.0, 0.0, abs(p.x - sunPosC.x));
                    vec3 skyHorizon = mix(u_skyBottom, u_sunColor, sunProximity * 0.7);
                    
                    // Apply mist blend first
                    vec3 finalColor = mix(water, skyHorizon, mist);
                    
                    // SUN GLOW BLEED - AFTER mist so it's not overwritten
                    // Balanced spread (pathWidth * 1.6), moderate diffusion
                    float horizonGlow = smoothstep(0.8, 1.0, depth) * smoothstep(pathWidth * 1.6, 0.0, distFromSunX);
                    finalColor += horizonGlow * u_sunColor * 1.0;
                    
                    gl_FragColor = vec4(finalColor, 1.0);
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
