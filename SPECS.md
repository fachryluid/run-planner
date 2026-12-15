# run-planner — SPECS

Website gratis tanpa login untuk membuat pilihan rute lari dari titik rumah sesuai target jarak, ditampilkan di peta.

- Bahasa UI: **English** (semua teks di aplikasi). Satuan: km, m, mm:ss
- Mobile-first
- Tidak ada: login, database, GPS live/navigasi, riwayat lari, mode "lewat titik tertentu", ekspor GPX

## Fitur

### Titik rumah
- Diatur via tombol "Use my location" (Geolocation API) atau klik peta
- Marker bisa digeser
- Disimpan di localStorage

### Input
- Target jarak (km, desimal boleh) + tombol cepat 2 / 3 / 5 / 7 km
- Mode: Short Loops | Explore | Out & Back
- Preferensi (opsional): Avoid busy roads, Prefer flat
- Pace (mm:ss/km, default 7:30), disimpan di localStorage
- Tombol "Generate Routes"

### Mode rute
Semua mode: toleransi jarak ±10%, hasil 3–5 rute.

1. **Short Loops** (Putaran dekat) — loop 0,5–1 km diulang N kali hingga mencapai target. ORS `round_trip` (`length` = panjang loop, `points` = 3, beberapa `seed`). Label: "1.0 km loop × 3 = 3.0 km".
2. **Explore** (Jelajah) — satu loop besar, minim jalan berulang. ORS `round_trip` (`length` = target, `points` 3–5, `seed` 0..N). Hitung % overlap, urutkan dari terkecil. Label: "Repeated roads: 4%".
3. **Out & Back** (Bolak-balik) — keluar sejauh target/2 lalu kembali lewat jalan sama. Ambil 6–8 bearing, titik tujuan berjarak lurus ≈ (target/2)/1,3, route rumah→tujuan, potong tepat di target/2 (`turf.lineSliceAlong`), gabung dengan kebalikannya. Buang rute yang terlalu pendek (buntu) dan duplikat. Tampilkan marker titik putar balik.

### Preferensi
- Avoid busy roads → `options.profile_params.weightings.quiet = 1`
- Prefer flat → urutkan berdasarkan total ascent terkecil (gabung dengan overlap jika mode Explore)

### Hasil
- Semua rute di peta dengan warna berbeda; rute terpilih tebal, lainnya transparan
- Panah arah, marker start/finish
- Kartu per rute (bottom sheet di HP, panel samping di desktop): nama otomatis ("Route A – North"), jarak, naik/turun (m), estimasi waktu, info mode
- Tap kartu → sorot rute + tampilkan grafik elevasi

### Elevasi
- ORS `elevation: true` (koordinat `[lon, lat, ele]`)
- Grafik profil elevasi (X = km, Y = m), total naik/turun
- Hover/tap grafik → titik tampil di peta
- Haluskan elevasi (moving average) sebelum hitung ascent/descent

### Estimasi waktu
- `waktu = jarak_km × pace`
- Ubah pace → semua kartu update tanpa request ulang

### Favorit (localStorage)
- Simpan: nama, mode, GeoJSON (disederhanakan dengan `turf.simplify`), jarak, ascent/descent, tanggal
- Daftar favorit: buka di peta, ganti nama, hapus, unduh PNG
- Ekspor/impor semua favorit sebagai JSON

### Unduh PNG
- Ukuran 1080×1350
- Isi: peta + rute (auto-fit), marker start/finish/putar balik, nama, jarak, naik/turun, estimasi waktu + pace, mode, grafik elevasi mini, atribusi "© OpenStreetMap contributors · Rute: openrouteservice"
- Pakai `html-to-image`; tile layer `crossOrigin: true`
- Nama file: `run-planner-3.0km-YYYY-MM-DD.png`

## Algoritma

- **Koreksi jarak:** jika hasil `round_trip` di luar ±10%, ulangi dengan `length × target / hasil`, maks 2 kali
- **Overlap %:** resample rute tiap 10 m; titik dianggap overlap jika ada bagian rute lain (berjarak > 100 m sepanjang rute) dalam radius 15 m. `overlap = titik_overlap / total × 100`
- **Duplikat:** dua rute sama jika > 70% titiknya dalam 20 m dari rute lain; simpan yang lebih baik
- Perhatikan urutan koordinat: ORS `[lon, lat]`, Leaflet `[lat, lon]`

## Stack

| Bagian | Teknologi |
|---|---|
| Frontend | Vite + React + TypeScript |
| Peta | Leaflet + react-leaflet, tile OpenStreetMap |
| Geometri | Turf.js |
| Grafik | Chart.js |
| Ekspor gambar | html-to-image |
| Backend | Node.js + Hono (proxy ORS + serve static build) |
| Storage | localStorage |
| Deploy | Docker |

## Backend

Tujuan: API key ORS tidak pernah sampai ke browser.

- `POST /api/route` — body `{ mode, start: [lon, lat], targetKm, preferences }` → daftar rute (GeoJSON + ringkasan). Logika ketiga mode ada di backend.
- `GET /api/health`
- Cache in-memory (key: mode + start dibulatkan + target + preferensi), TTL beberapa jam
- Rate limit per IP: 20 pencarian / 10 menit
- Pesan error dalam bahasa Inggris (API key kosong, kuota habis, tidak ada rute)

### ORS
- `POST https://api.heigit.org/openrouteservice/v2/directions/foot-walking/geojson`
- Header `Authorization: <ORS_API_KEY>`
- Kuota gratis ±2.000 request/hari; 1 pencarian ≈ 5–10 request

```json
{
  "coordinates": [[LON, LAT]],
  "elevation": true,
  "options": {
    "round_trip": { "length": 3000, "points": 4, "seed": 1 },
    "profile_params": { "weightings": { "quiet": 1 } }
  }
}
```

## Konfigurasi & Docker

`.env.example`:
```
ORS_API_KEY=
PORT=8080
```
- `.env` di `.gitignore`
- Jika `ORS_API_KEY` kosong: server tetap jalan, `/api/route` balas "OpenRouteService API key is not set."

Dockerfile multi-stage: build frontend + backend → runtime `node:20-alpine`, user non-root, `EXPOSE 8080`, `HEALTHCHECK /api/health`.

`docker-compose.yml`:
```yaml
services:
  run-planner:
    build: .
    env_file: .env
    ports:
      - "8080:8080"
    restart: unless-stopped
```

Jalankan: `docker compose up -d --build` → `http://localhost:8080`

## Struktur Folder

```
run-planner/
├── frontend/src/
│   ├── components/   Map, Controls, RouteCard, ElevationChart, FavoritesList
│   ├── lib/          pace.ts, storage.ts, exportImage.ts
│   └── App.tsx
├── backend/src/
│   ├── index.ts
│   ├── ors.ts
│   ├── geo.ts        overlap, dedupe, ascent
│   └── modes/        shortLoops.ts, explore.ts, outAndBack.ts
├── Dockerfile
├── docker-compose.yml
├── .env.example
└── README.md
```

## UI

- Peta full screen, kontrol di bottom sheet (HP) / panel samping (desktop)
- Kontras tinggi, terbaca di luar ruangan
- Loading: "Finding routes…"
- Error ramah, contoh: "No 3 km routes found from this point. Try moving your home marker to the nearest road."
- Atribusi OSM & ORS selalu terlihat
- Onboarding 3 langkah saat pertama buka: Choose a start → Finish is optional → Generate routes

## Urutan Pengerjaan

1. Setup frontend + backend + Docker, peta tampil
2. Titik rumah (GPS, klik, localStorage)
3. Proxy ORS + `.env` + mode Explore
4. Kartu rute + estimasi waktu
5. Grafik elevasi tersinkron peta
6. Mode Short Loops & Out & Back
7. Preferensi, overlap %, dedupe
8. Favorit + ekspor/impor JSON
9. Unduh PNG
10. Cache, rate limit, error, polish mobile, README

## Kriteria Selesai

- Target 3 km: tiap mode menghasilkan ≥ 3 rute berjarak 2,7–3,3 km (jika data jalan memadai)
- Estimasi waktu langsung berubah saat pace diubah
- Favorit tetap ada setelah browser ditutup
- PNG terunduh lengkap tanpa error CORS
- `docker compose up` jalan di mesin bersih hanya dengan mengisi `ORS_API_KEY`
- API key tidak muncul di frontend maupun network request browser