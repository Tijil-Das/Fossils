import { useEffect, useRef } from "react";

const CONFIG = {
    skyTop: [0.1, 0.45, 0.85],
    skyBottom: [0.6, 0.85, 0.95],
    sunColor: [1.0, 0.9, 0.05], // Pure deep yellow
    sunPos: [0.85, 0.75],
    sunSize: 0.07,
    lightColor: [1.0, 0.98, 0.9],
    cloudShadow: [0.92, 0.94, 0.96],
    rayIntensity: 0.3,
    horizonY: 0.25, // Raised water level
    oceanColor: [0.0, 0.45, 0.75],
};

export default function DaylightBackground() {
    const canvasRef = useRef(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        const gl = canvas.getContext("webgl");
        if (!gl) return;

        const resize = () => {
            // Optimization: Render at half resolution to improve FPS
            canvas.width = window.innerWidth * 0.5;
            canvas.height = window.innerHeight * 0.5;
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
                    // SKY
                    float skyY = (uv.y - horizon) / (1.0 - horizon);
                    vec3 sky = mix(u_skyBottom, u_skyTop, pow(skyY, 0.7));
                    
                    float sunGlow = exp(-sunDist * 3.0) * 1.5;
                    sky += sunGlow * u_sunColor * u_rayIntensity;
                    
                    float sunCore = smoothstep(u_sunSize + 0.015, u_sunSize, sunDist);
                    
                    // Fluffy Clouds (Daylight Profile - Cumulus)
                    // Scale: Standard, slightly larger features for puffiness
                    vec2 cloudUV = vec2(p.x * 1.0, skyY * 0.9);
                    vec2 drift = vec2(time * 0.4, 0.0);
                    
                    // FBM with "billowing" effect (warped)
                    float cover = fbm(cloudUV * 1.4 + drift * 0.15);
                    float detail = fbm(cloudUV * 3.5 + drift);
                    
                    // Denser clouds: lowered threshold (0.4 -> 0.3)
                    float cloudDensity = smoothstep(0.3, 0.85, mix(cover, detail, 0.6));
                    
                    // Add upper layer for more complexity
                    vec2 upperUV = vec2(p.x * 0.6, skyY * 1.5 + time * 0.1);
                    float upperDensity = smoothstep(0.4, 0.8, fbm(upperUV)) * smoothstep(0.5, 1.0, skyY);
                    cloudDensity = max(cloudDensity, upperDensity);
                    
                    vec3 cloudCol = mix(u_cloudShadow, u_lightColor, smoothstep(0.2, 0.8, detail));
                    
                    gl_FragColor = vec4(mix(sky + sunCore * u_sunColor * 1.8, cloudCol, cloudDensity), 1.0);
                } else {
                    // Daylight Ocean with Waves
                    float depth = uv.y / horizon;
                    vec3 water = mix(u_oceanColor * 0.5, u_oceanColor, depth);
                    
                    // Wave Texture
                    float waveSpeed = time * 2.5;
                    vec2 swellUV = vec2(p.x * 0.7, depth * 8.0 + waveSpeed * 0.4);
                    float swell = fbm(swellUV);
                    vec2 rippleUV = vec2(p.x * 1.5, depth * 14.0 + waveSpeed * 0.7);
                    float ripple = fbm(rippleUV);
                    vec2 fineUV = vec2(p.x * 3.0, depth * 22.0 + waveSpeed);
                    float fine = fbm(fineUV);
                    float waves = swell * 0.4 + ripple * 0.35 + fine * 0.25;
                    
                    // Sunlight sparkles on water
                    float crest = smoothstep(0.55, 0.7, waves);
                    water += crest * vec3(1.0, 1.0, 0.9) * 0.4 * (0.5 + depth * 0.5);
                    
                    // Sun Reflection - SOLID & WIDE (Daylight style)
                    float sunX = sunPosC.x;
                    float distFromSunX = abs(p.x - sunX);
                    // Triangular path: Starts wide at bottom, narrows at top
                    float pathWidth = u_sunSize * (2.0 + (1.0 - depth) * 6.0);
                    float reflectionStrength = smoothstep(pathWidth, 0.0, distFromSunX);
                    
                    // Main reflection body - SOLID block of light, not soft/wispy
                    reflectionStrength *= (0.6 + 0.4 * depth); 
                    
                    // Add wave distortion to edges of reflection
                    float waveDistort = smoothstep(0.3, 0.7, fine);
                    reflectionStrength *= (0.8 + waveDistort * 0.4);
                    
                    // INTENSE GLITTER - Sunlight is blindingly bright
                    vec2 sparkleUV = vec2(p.x * 20.0, depth * 60.0 + waveSpeed * 4.0);
                    float sparkle = noise(sparkleUV);
                    float glitter = smoothstep(0.6, 1.0, sparkle); 
                    
                    // Add HOT CORE brightness
                    float core = smoothstep(pathWidth * 0.4, 0.0, distFromSunX);
                    
                    water += reflectionStrength * u_sunColor * 0.5;
                    water += core * vec3(1.0, 1.0, 0.8) * 0.4;
                    water += glitter * vec3(1.0, 1.0, 1.0) * 0.6 * reflectionStrength;
                    
                    // Horizon blend - SUBTLE FADE
                    // Starts at 75% height, blends to 80% opacity
                    float mist = smoothstep(horizon * 0.75, horizon * 1.02, uv.y);
                    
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
