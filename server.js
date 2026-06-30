const express = require('express');
const cors = require('cors');
const { exec, spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Temp dir for downloads
const TEMP_DIR = path.join(__dirname, 'tmp');
if (!fs.existsSync(TEMP_DIR)) fs.mkdirSync(TEMP_DIR, { recursive: true });

// Cleanup old temp files every 10 minutes
setInterval(() => {
  try {
    const files = fs.readdirSync(TEMP_DIR);
    const now = Date.now();
    files.forEach(file => {
      const fp = path.join(TEMP_DIR, file);
      const stat = fs.statSync(fp);
      if (now - stat.mtimeMs > 10 * 60 * 1000) {
        fs.unlinkSync(fp);
      }
    });
  } catch (e) {}
}, 10 * 60 * 1000);

// Validate Instagram URL
function isInstagramUrl(url) {
  return /https?:\/\/(www\.)?instagram\.com\/(p|reel|tv|stories)\/[A-Za-z0-9_\-]+/.test(url);
}

// Get video info using yt-dlp
function getVideoInfo(url) {
  return new Promise((resolve, reject) => {
    const cmd = `yt-dlp --dump-json --no-playlist "${url}"`;
    exec(cmd, { timeout: 30000 }, (err, stdout, stderr) => {
      if (err) return reject(new Error('Video tapılmadı və ya URL yanlışdır'));
      try {
        const info = JSON.parse(stdout.trim());
        resolve(info);
      } catch (e) {
        reject(new Error('Video məlumatları alınmadı'));
      }
    });
  });
}

// API: Get video info
app.post('/api/info', async (req, res) => {
  const { url } = req.body;

  if (!url || !isInstagramUrl(url)) {
    return res.status(400).json({ error: 'Düzgün Instagram URL daxil edin' });
  }

  try {
    const info = await getVideoInfo(url);

    // Find best video format
    let formats = info.formats || [];
    
    // Filter video formats with audio
    let videoFormats = formats.filter(f => f.vcodec && f.vcodec !== 'none' && f.acodec && f.acodec !== 'none');
    
    // If no combined formats, get video+audio separately
    if (videoFormats.length === 0) {
      videoFormats = formats.filter(f => f.vcodec && f.vcodec !== 'none');
    }

    // Sort by quality (height)
    videoFormats.sort((a, b) => (b.height || 0) - (a.height || 0));

    const bestFormat = videoFormats[0] || formats[0];
    
    const videoData = {
      title: info.title || 'Instagram Video',
      thumbnail: info.thumbnail || info.thumbnails?.[0]?.url || null,
      duration: info.duration || 0,
      width: bestFormat?.width || info.width || null,
      height: bestFormat?.height || info.height || null,
      url: url,
      formats: videoFormats.slice(0, 5).map(f => ({
        format_id: f.format_id,
        ext: f.ext,
        height: f.height,
        width: f.width,
        filesize: f.filesize
      }))
    };

    res.json({ success: true, video: videoData });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Xəta baş verdi' });
  }
});

// API: Download video (stream)
app.get('/api/download', async (req, res) => {
  const { url } = req.query;

  if (!url || !isInstagramUrl(decodeURIComponent(url))) {
    return res.status(400).json({ error: 'Düzgün Instagram URL daxil edin' });
  }

  const decodedUrl = decodeURIComponent(url);
  const filename = `instagram_${Date.now()}.mp4`;

  try {
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    // Use yt-dlp to download best quality and pipe to response
    const args = [
      '--format', 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best[ext=mp4]/best',
      '--merge-output-format', 'mp4',
      '--no-playlist',
      '--no-warnings',
      '-o', '-', // output to stdout
      decodedUrl
    ];

    const ytdlp = spawn('yt-dlp', args);

    ytdlp.stdout.pipe(res);

    ytdlp.stderr.on('data', (data) => {
      console.log('[yt-dlp stderr]', data.toString());
    });

    ytdlp.on('error', (err) => {
      console.error('yt-dlp error:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Endirmə xətası' });
      }
    });

    ytdlp.on('close', (code) => {
      console.log('yt-dlp exited with code', code);
    });

    req.on('close', () => {
      ytdlp.kill();
    });

  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    }
  }
});

// API: Download to file then serve (more reliable)
app.post('/api/download-file', async (req, res) => {
  const { url } = req.body;

  if (!url || !isInstagramUrl(url)) {
    return res.status(400).json({ error: 'Düzgün Instagram URL daxil edin' });
  }

  const fileId = `insta_${Date.now()}`;
  const outputPath = path.join(TEMP_DIR, `${fileId}.mp4`);

  try {
    await new Promise((resolve, reject) => {
      const args = [
        '--format', 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best[ext=mp4]/best',
        '--merge-output-format', 'mp4',
        '--no-playlist',
        '--no-warnings',
        '-o', outputPath,
        url
      ];

      const ytdlp = spawn('yt-dlp', args);

      ytdlp.stderr.on('data', d => console.log('[yt-dlp]', d.toString()));

      ytdlp.on('close', code => {
        if (code === 0 && fs.existsSync(outputPath)) resolve();
        else reject(new Error('Endirmə uğursuz oldu'));
      });

      ytdlp.on('error', reject);
    });

    const stat = fs.statSync(outputPath);
    res.json({ 
      success: true, 
      fileId: fileId,
      size: stat.size
    });

  } catch (err) {
    if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
    res.status(500).json({ error: err.message });
  }
});

// Serve downloaded file
app.get('/api/serve/:fileId', (req, res) => {
  const { fileId } = req.params;
  
  // Security: only alphanumeric and underscore
  if (!/^[a-z0-9_]+$/i.test(fileId)) {
    return res.status(400).json({ error: 'Yanlış fayl ID' });
  }

  const filePath = path.join(TEMP_DIR, `${fileId}.mp4`);
  
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Fayl tapılmadı' });
  }

  const stat = fs.statSync(filePath);
  const filename = `instagram_video_${Date.now()}.mp4`;

  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Type', 'video/mp4');
  res.setHeader('Content-Length', stat.size);

  const stream = fs.createReadStream(filePath);
  stream.pipe(res);

  stream.on('close', () => {
    // Delete after serving
    setTimeout(() => {
      try { fs.unlinkSync(filePath); } catch (e) {}
    }, 5000);
  });
});

// Socket.IO for real-time progress
io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);

  socket.on('download', async ({ url }) => {
    if (!url || !isInstagramUrl(url)) {
      socket.emit('error', { message: 'Düzgün Instagram URL daxil edin' });
      return;
    }

    const fileId = `insta_${Date.now()}`;
    const outputPath = path.join(TEMP_DIR, `${fileId}.mp4`);

    socket.emit('progress', { percent: 0, status: 'Başlayır...' });

    const args = [
      '--format', 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best[ext=mp4]/best',
      '--merge-output-format', 'mp4',
      '--no-playlist',
      '--no-warnings',
      '--newline',
      '-o', outputPath,
      url
    ];

    const ytdlp = spawn('yt-dlp', args);

    ytdlp.stdout.on('data', (data) => {
      const line = data.toString();
      const match = line.match(/(\d+\.?\d*)%/);
      if (match) {
        const percent = parseFloat(match[1]);
        socket.emit('progress', { percent, status: `Endirilir... ${percent.toFixed(0)}%` });
      }
    });

    ytdlp.stderr.on('data', (data) => {
      const line = data.toString();
      const match = line.match(/(\d+\.?\d*)%/);
      if (match) {
        const percent = parseFloat(match[1]);
        socket.emit('progress', { percent, status: `Endirilir... ${percent.toFixed(0)}%` });
      }
    });

    ytdlp.on('close', (code) => {
      if (code === 0 && fs.existsSync(outputPath)) {
        socket.emit('progress', { percent: 100, status: 'Hazırdır!' });
        socket.emit('done', { fileId });
      } else {
        socket.emit('error', { message: 'Endirmə uğursuz oldu' });
      }
    });

    ytdlp.on('error', (err) => {
      socket.emit('error', { message: 'yt-dlp xətası: ' + err.message });
    });

    socket.on('disconnect', () => {
      ytdlp.kill();
    });
  });
});

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// Serve index.html for all other routes
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

server.listen(PORT, () => {
  console.log(`✅ Server ${PORT} portunda işləyir`);
  console.log(`🔗 http://localhost:${PORT}`);
});

// Handle uncaught errors
process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Rejection:', reason);
});
