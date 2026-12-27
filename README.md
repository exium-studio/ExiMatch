# EXIMATCH by EXIUM — Tournament System

Aplikasi web manajemen turnamen padel real-time berbasis **mobile-first** untuk mengelola drawing pool, jadwal pertandingan, live score wasit, klasemen otomatis, dan bagan knockout hingga penentuan juara.

Dirancang siap pakai ulang untuk berbagai turnamen (default awal: **Padel Open 2027 — Bani Sarbini Cup**).

---

## Fungsi & Fitur Utama Aplikasi

### 1. Halaman Publik (Tanpa Login)
Penonton dan pemain dapat memantau jalannya turnamen langsung tanpa perlu login:
- **Beranda (Flyer Hero)**: Menampilkan poster/flyer resmi turnamen sebagai hero utama, daftar kategori, pertandingan yang sedang berlangsung (*live*), jadwal berikutnya, dan bagian **Didukung Oleh** (menampilkan foto logo sponsor jika diunggah, atau nama sponsor teks jika tidak ada logo).
- **Live**: Pantauan skor pertandingan yang sedang aktif di setiap lapangan secara real-time (< 3 detik).
- **Jadwal**: Daftar jadwal lengkap beserta filter kategori dan kolom pencarian nama pemain atau pasangan.
- **Pool**: Klasemen otomatis per pool (`Main`, `Menang`, `Kalah`, `GM`, `GK`, `SG`, `Poin`) lengkap dengan alasan peringkat (mis. unggul selisih game atau head-to-head).
- **Bagan**: Bagan knockout visual dengan pemenang maju otomatis dan indikator pertandingan live (di layar ponsel dapat digeser per babak).
- **Peserta**: Daftar seluruh peserta per kategori lengkap dengan filter kategori, pencarian nama pemain/tim, status seed unggulan, dan penempatan pool.
- **Mode TV**: Tampilan layar penuh khusus TV/proyektor lapangan yang bergantian otomatis menampilkan skor semua lapangan, jadwal berikutnya, dan sponsor.

### 2. Drawing Pool dengan Roulette Live
- Admin memilih kategori lalu menekan **Putar** (mendukung undian **Pasangan Jadi** maupun **Pemain Perorangan**, serta penyebaran **Seed** otomatis ke pool berbeda).
- Hasil acak dihitung aman di server menggunakan `crypto.randomInt`, disimpan terlebih dahulu ke database, lalu disiarkan lewat **Socket.IO** sebelum roda berputar sehingga semua layar menampilkan hasil yang sama secara serentak.
- Dilengkapi efek suara *tick*, *confetti*, mode **Putar Otomatis**, **Layar Penuh** untuk proyektor, dan **Log Audit** setiap pengundian atau undi ulang.

### 3. Layar Wasit & Live Score Real-Time
- Tampilan wasit **mobile-first** dengan dua tombol besar (`+ Poin Tim A` / `+ Poin Tim B`), tombol **Undo** (aman melewati batas game & tie-break), indikator servis aktif, pengingat pergantian sisi lapangan, konfirmasi tutup pertandingan, dan opsi **W.O.**
- **Penguncian Wasit**: Satu pertandingan hanya dapat dikontrol oleh satu perangkat wasit pada satu waktu.
- **Ketahanan Offline**: Jika koneksi terputus di lapangan, input poin tersimpan di antrean lokal browser dan otomatis tersinkronisasi kembali saat online.

### 4. Aturan Skor Fleksibel
- Mendukung mode poin deuce: **Golden Point**, **Star Point (FIP 2026)**, dan **Advantage**.
- Mendukung format pertandingan: **1 Set ke 4 / 6 / 9 Pro Set / Custom Target Game** serta **Best of 3 (2 Set Menang)** dengan target game per set yang dapat disesuaikan (misal 6 game per set).
- **Aturan Berbeda per Babak & per Pertandingan**: Pada format *Group + Knockout*, panitia dapat mengatur sistem skor yang berbeda untuk fase `Group`, `Knockout`, `Quarterfinal`, `Semifinal`, `Perebutan Juara 3`, `Final`, hingga aturan khusus untuk satu pertandingan tertentu di tab **Jadwal & Koreksi**.

### 5. Panel Admin Panitia
- **Setup Turnamen & Sponsor**: Atur nama turnamen, tanggal, venue, jumlah lapangan, serta kelola daftar sponsor beserta upload/hapus foto logo.
- **Kategori & Aturan**: Tambah/ubah kategori turnamen, format (`Group`, `Knockout`, `Group + Knockout`), dan urutan prioritas *tie-break* klasemen.
- **Manajemen Peserta**: Tambah peserta satu per satu atau tempel daftar massal langsung dari Excel.
- **Jadwal & Koreksi Skor**: Generate jadwal *round-robin* & bagan *knockout* otomatis (termasuk *BYE* dan perebutan juara 3), tugaskan lapangan & wasit, atur skor khusus per match, serta koreksi skor yang tercatat di audit log.
- **Reset Turnamen (2 Mode)**:
  - **Reset Kecuali Peserta & Aturan**: Menghapus semua jadwal pertandingan, skor, dan hasil undian pool sambil **tetap mempertahankan peserta, kategori, dan aturan game**.
  - **Reset Semua Data (Buat dari Awal)**: Menghapus seluruh data turnamen (peserta, jadwal, skor, undian, log audit, kategori kustom) untuk memulai turnamen baru dari awal.
- **Akun Wasit & Log Audit**: Buat akun wasit dan pantau riwayat aktivitas penting turnamen.

---

## Teknologi & Struktur Singkat

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4
- **Backend**: Node.js, Express, Socket.IO (satu server melayani frontend, `/api`, `/socket.io`, dan `/api/health`)
- **Database**: PostgreSQL (`pg`) dengan migrasi skema otomatis saat server start; memakai mode memori sementara jika `DATABASE_URL` kosong pada mode development/preview
- **Logika Murni & Unit Test**: Tersimpan di `src/lib/` (`padelScoring.ts`, `standings.ts`, `bracket.ts`, `padel.test.ts`)

---

## Menjalankan Secara Lokal (Development)

```bash
# 1. Install dependencies
npm install

# 2. Jalankan server development (port 3000)
npm run dev

# 3. Jalankan unit test logika skor, klasemen, dan bagan
npm test

# 4. Build produksi (menghasilkan dist/client dan dist/server.cjs)
npm run build
```

---

## Cara Deploy di Dokploy (Docker Compose — Port 3004)

Proyek ini sudah dilengkapi file `docker-compose.yml`, `Dockerfile`, `.dockerignore`, dan `env.example` di root repository dan dikonfigurasi agar aplikasi berjalan pada **port `3004`**.

### 1. Prasyarat di VPS / Dokploy
- Repository proyek sudah terhubung/tersimpan di **GitHub** (pastikan `docker-compose.yml`, `Dockerfile`, `.dockerignore`, dan `env.example` ikut ter-push).
- Pastikan Docker network eksternal `dokploy-network` sudah tersedia di server Dokploy (biasanya otomatis dibuat oleh Dokploy; jika belum, jalankan `docker network create dokploy-network` di VPS).

### 2. Buat Service Compose di Dokploy
1. Masuk ke dashboard **Dokploy**, pilih Project Anda, lalu klik **Create Service** → **Compose**.
2. Hubungkan ke **GitHub repository** aplikasi ini (branch utama, compose path `./docker-compose.yml`).

### 3. Isi Environment Variables
Buka tab **Environment** pada service Compose di Dokploy, lalu isi variabel sesuai template `env.example`:

```env
APP_URL=https://padel.domainanda.com
POSTGRES_PASSWORD=isi_dengan_hasil_openssl_rand_hex_24
SESSION_SECRET=isi_dengan_hasil_openssl_rand_hex_32
ADMIN_EMAIL=admin@domainanda.com
ADMIN_PASSWORD=password_admin_kuat
```

Generate secret yang aman di terminal:
```bash
openssl rand -hex 24   # untuk POSTGRES_PASSWORD
openssl rand -hex 32   # untuk SESSION_SECRET
```

> Catatan: `DATABASE_URL`, `NODE_ENV=production`, `PORT=3004`, dan `TZ=Asia/Jakarta` sudah otomatis disetel di dalam `docker-compose.yml`.

### 4. Konfigurasi Domain & Port 3004
1. Buka tab **Domains** di Dokploy.
2. Pilih service **`app`**, masukkan domain/subdomain Anda, dan isi container port **`3004`**.
3. Aktifkan **HTTPS (Let's Encrypt)** agar cookie sesi, WebSocket (`wss://`), dan akses perangkat wasit berjalan aman.
4. *(Opsional)* `docker-compose.yml` juga memetakan `3004:3004` sehingga aplikasi dapat diuji langsung melalui port `3004` bila dibutuhkan.

### 5. Deploy & Verifikasi
1. Klik **Deploy** pada Dokploy.
2. Dokploy akan membangun image Docker (`npm run build` → `dist/client` + `dist/server.cjs`), menyalakan PostgreSQL 17 (`padel-db`), menunggu database *healthy*, lalu menjalankan `app` di port **`3004`** dengan healthcheck `GET http://127.0.0.1:3004/api/health`.
3. Setelah status menjadi **Running / Healthy**, buka URL domain Anda dan login sebagai admin menggunakan `ADMIN_EMAIL` dan `ADMIN_PASSWORD` yang didaftarkan pada tab Environment.

### 6. Backup Database Sebelum Hari-H
Database `padel-db` tidak dibuka ke internet publik dan tersimpan di volume Docker `pgdata`. Jadwalkan backup rutin (terutama sebelum hari-H turnamen):

```bash
docker exec <nama_container_padel-db> pg_dump -U padel padel > backup_padel_$(date +%F).sql
```
