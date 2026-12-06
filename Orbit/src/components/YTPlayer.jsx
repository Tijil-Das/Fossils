import React, { useState, useEffect } from 'react';
import { X } from 'lucide-react';

const YTPlayer = ({ url }) => {
    const [embedUrl, setEmbedUrl] = useState(null);

    useEffect(() => {
        if (!url) return;

        let videoId = '';
        try {
            if (url.includes('youtu.be/')) {
                videoId = url.split('youtu.be/')[1]?.split('?')[0];
            } else if (url.includes('youtube.com/watch')) {
                const parseUrl = url.startsWith('http') ? url : `https://${url}`;
                const urlObj = new URL(parseUrl);
                videoId = urlObj.searchParams.get('v');
            } else if (url.includes('youtube.com/embed/')) {
                videoId = url.split('youtube.com/embed/')[1]?.split('?')[0];
            }

            if (videoId) {
                setEmbedUrl(`https://www.youtube.com/embed/${videoId}?autoplay=1`);
            }
        } catch (e) {
            console.error('[YTPlayer] Error parsing URL:', e);
        }
    }, [url]);

    return (
        <div className="w-full aspect-video bg-black flex items-center justify-center">
            {embedUrl ? (
                <iframe
                    src={embedUrl}
                    title="YouTube video player"
                    className="w-full h-full border-0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                ></iframe>
            ) : (
                <div className="flex items-center justify-center text-zinc-500 flex-col gap-2">
                    <X size={32} className="text-zinc-700" />
                    <span>Invalid YouTube URL</span>
                </div>
            )}
        </div>
    );
};

export default YTPlayer;
