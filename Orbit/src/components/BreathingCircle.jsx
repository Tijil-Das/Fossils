import React, { useState, useEffect } from 'react';

export default function BreathingCircle({ isPaused = false }) {
    const [phase, setPhase] = useState('inhale');
    const [progress, setProgress] = useState(0);
    const [ambientOpacity, setAmbientOpacity] = useState(0.5);

    // Refs to track animation state across renders without resetting
    const animationRef = React.useRef({
        startTime: null,
        pausedTime: null,
        frameId: null
    });

    useEffect(() => {
        if (!animationRef.current.startTime) {
            animationRef.current.startTime = Date.now();
        }
        const cycleDuration = 60000; // 60 seconds total cycle
        const inhaleDuration = 30000; // 30 seconds inhale
        const exhaleDuration = 30000; // 30 seconds exhale

        const animate = () => {
            if (isPaused) {
                // If paused, just stop requesting frames.
                // We capture the current "paused at" time to resume correctly later if needed.
                if (!animationRef.current.pausedTime) {
                    animationRef.current.pausedTime = Date.now();
                }
                return;
            }

            // If resuming
            if (animationRef.current.pausedTime) {
                const pauseDuration = Date.now() - animationRef.current.pausedTime;
                animationRef.current.startTime += pauseDuration; // Shift start time forward
                animationRef.current.pausedTime = null;
            }

            const elapsed = Date.now() - animationRef.current.startTime;
            const cycleProgress = elapsed % cycleDuration;

            if (cycleProgress < inhaleDuration) {
                setPhase('inhale');
                setProgress(cycleProgress / inhaleDuration);
            } else {
                setPhase('exhale');
                setProgress((cycleProgress - inhaleDuration) / exhaleDuration);
            }

            animationRef.current.frameId = requestAnimationFrame(animate);
        };

        // Start/Resume animation
        if (!isPaused) {
            animationRef.current.frameId = requestAnimationFrame(animate);
        } else {
            // Explicitly cancel if we switched to paused
            if (animationRef.current.frameId) cancelAnimationFrame(animationRef.current.frameId);
        }

        // Capture ref value for cleanup
        const currentRef = animationRef.current;
        return () => {
            if (currentRef.frameId) cancelAnimationFrame(currentRef.frameId);
        };
    }, [isPaused]); // Re-run when pause state changes

    // Separate ambient fade cycle (2 minutes)
    useEffect(() => {
        // Ambient animation can keep running or pause too? 
        // User asked for "stop the animating session frame", implying everything.
        // Let's pause this one too for consistency.
        if (isPaused) return;

        const ambientCycleDuration = 120000; // 2 minute
        let startTime = Date.now();
        let animationFrame;

        const animateAmbient = () => {
            const elapsed = Date.now() - startTime;
            const cycleProgress = (elapsed % ambientCycleDuration) / ambientCycleDuration;

            // Sine wave for smooth fade in/out
            const opacity = 0.3 + (Math.sin(cycleProgress * Math.PI * 2) * 0.15);
            setAmbientOpacity(opacity);

            animationFrame = requestAnimationFrame(animateAmbient);
        };

        animateAmbient();

        return () => cancelAnimationFrame(animationFrame);
    }, [isPaused]);

    // Very gentle scale change for breathing
    const scale = phase === 'inhale'
        ? 0.4 + (progress * 0.25)
        : 0.65 - (progress * 0.25);

    const circleOpacity = 0.12 + (Math.sin(progress * Math.PI) * 0.06);

    return (
        <div className="absolute inset-0 overflow-hidden transition-all duration-700">
            {/* Ambient glow layer - 2 minute fade cycle */}
            <div
                className="absolute inset-0 bg-gradient-radial from-cyan-900/20 via-transparent to-transparent transition-opacity duration-1000"
                style={{
                    opacity: ambientOpacity,
                }}
            />

            {/* Breathing circle - teal/cyan */}
            <div
                className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan-400 blur-3xl transition-all duration-100 ease-linear"
                style={{
                    width: '1000px',
                    height: '1000px',
                    transform: `translate(-50%, -50%) scale(${scale})`,
                    opacity: circleOpacity,
                }}
            />

            {/* Subtle secondary glow for depth - blue tones */}
            <div
                className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-blue-400 blur-2xl transition-all duration-100 ease-linear"
                style={{
                    width: '700px',
                    height: '700px',
                    transform: `translate(-50%, -50%) scale(${scale * 0.8})`,
                    opacity: circleOpacity * 0.5,
                }}
            />
        </div>
    );
}
