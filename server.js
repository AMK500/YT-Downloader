const express = require('express');
const cors = require('cors');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const app = express();

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

const YTDLP_PATH = 'D:\\هام\\yt-dlp.exe';
const FFMPEG_PATH = 'D:\\هام';

app.get('/api/formats', (req, res) => {
    const url = req.query.url;
    if (!url) return res.status(400).json({ error: 'URL is required' });

    const process = spawn(YTDLP_PATH, ['-J', url]);
    let output = '';

    process.on('error', (err) => {
        console.error('Failed to start subprocess for fetching formats.', err);
        if (!res.headersSent) {
            res.status(500).json({ error: 'Server error: yt-dlp.exe not found or failed to start' });
        }
    });

    process.stdout.on('data', (data) => {
        output += data.toString();
    });

    process.on('close', (code) => {
        if (code !== 0) {
            if (!res.headersSent) {
                return res.status(500).json({ error: 'Failed to fetch formats' });
            }
            return;
        }
        try {
            const info = JSON.parse(output);
            
            // Filter video and audio formats
            const videos = info.formats
                .filter(f => f.vcodec !== 'none' && f.video_ext !== 'none')
                .map(f => ({
                    format_id: f.format_id,
                    ext: f.ext,
                    resolution: f.resolution,
                    note: f.format_note,
                    fps: f.fps,
                    vcodec: f.vcodec,
                    acodec: f.acodec,
                    filesize: f.filesize || f.filesize_approx
                }))
                .filter(v => v.resolution); // ensure it has a resolution

            const audios = info.formats
                .filter(f => f.vcodec === 'none' && f.acodec !== 'none')
                .map(f => ({
                    format_id: f.format_id,
                    ext: f.ext,
                    abr: f.abr,
                    acodec: f.acodec,
                    filesize: f.filesize || f.filesize_approx
                }));

            res.json({
                title: info.title,
                thumbnail: info.thumbnail,
                videos: videos,
                audios: audios
            });
        } catch (err) {
            res.status(500).json({ error: 'Failed to parse format info' });
        }
    });
});

app.post('/api/download', (req, res) => {
    const { url, format, type, downloadPath } = req.body;
    if (!url || !format || !type || !downloadPath) return res.status(400).json({ error: 'Missing parameters' });

    // Validate if downloadPath exists
    if (!fs.existsSync(downloadPath)) {
        return res.status(400).json({ error: 'مسار التحميل غير موجود (The download path does not exist)' });
    }

    let formatString = '';
    if (type === 'video') {
        formatString = `${format}+bestaudio/best`;
    } else {
        formatString = format;
    }

    const args = [
        '-f', formatString,
        '--ffmpeg-location', FFMPEG_PATH,
        '-o', `${downloadPath}\\%(title)s.%(ext)s`,
        url
    ];

    const dlProcess = spawn(YTDLP_PATH, args);

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Transfer-Encoding', 'chunked');

    dlProcess.on('error', (err) => {
        console.error('Failed to start subprocess for downloading.', err);
        res.write(JSON.stringify({ type: 'error', message: 'Server error: yt-dlp.exe not found or failed to start' }) + '\n');
        res.end();
    });

    dlProcess.stdout.on('data', (data) => {
        const lines = data.toString().split('\n');
        lines.forEach(line => {
            // yt-dlp output example: [download]  10.0% of 50.00MiB at 1.00MiB/s ETA 00:05
            const match = line.match(/\[download\]\s+([\d\.]+)%/);
            if (match) {
                res.write(JSON.stringify({ type: 'progress', percent: parseFloat(match[1]) }) + '\n');
            }
        });
    });

    dlProcess.stderr.on('data', (data) => {
        console.error(`yt-dlp stderr: ${data}`);
    });

    dlProcess.on('close', (code) => {
        if (code === 0) {
            res.write(JSON.stringify({ type: 'success', message: 'Download completed successfully!' }) + '\n');
        } else {
            res.write(JSON.stringify({ type: 'error', message: 'Download failed with exit code ' + code }) + '\n');
        }
        res.end();
    });
});

const PORT = 3000;
app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
