# 📸 Insta Downloader

Instagram videolarını logo, watermark və intro olmadan HD keyfiyyətdə endirin.

## ✨ Xüsusiyyətlər
- ✅ HD keyfiyyətli video endirmə
- ✅ Watermark/logo yoxdur
- ✅ Instagram intro yoxdur
- ✅ Real-time endirmə progressi (Socket.IO)
- ✅ PWA - Ana ekrana əlavə et
- ✅ Mobil uyğun dizayn
- ✅ Reel, Post, IGTV dəstəyi

## 🚀 Deploy (Render.com)

1. GitHub repo-ya push et
2. render.com-da "New Web Service" yarat
3. GitHub repo-nu seç
4. Build: `npm install`, Start: `npm start`
5. Deploy!

## 🛠 Texnologiya
- Node.js + Express
- Socket.IO (real-time)
- yt-dlp (video endirmə motoru)
- PWA (Service Worker + Manifest)

## 📌 API Endpoints
- `POST /api/info` - Video məlumatları al
- `GET /api/download` - Video stream et
- `POST /api/download-file` - Fayla endir
- `GET /api/serve/:fileId` - Faylı serv et
- `GET /health` - Sağlamlıq yoxlaması
