/** @type {import('tailwindcss').Config} */
export default {
    content: [
        "./index.html",
        "./src/**/*.{js,ts,jsx,tsx}",
    ],
    theme: {
        extend: {
            colors: {
                background: 'var(--background, #09090b)',
                surface: 'var(--surface, #18181b)',
                primary: 'var(--primary, #3b82f6)',
                secondary: '#a1a1aa', // Zinc 400 - kept static for text
                accent: 'var(--accent, #8b5cf6)',
            },
            fontFamily: {
                sans: ['Inter', 'sans-serif'],
            },
        },
    },
    plugins: [],
}
