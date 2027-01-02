# Catatan kerja Cylen AI (untuk dilanjutkan di sesi berikutnya)

## Aturan tetap
- Semua AI lewat Runware. Kunci API tidak pernah ke chat/GitHub. Env: RUNWARE_API_KEY_CYLENAI.
- Vercel Hobby: maksimal 12 file di folder api/. Jangan tambah file baru di api/.
- Zip tidak bisa menghapus file di repo. Harga Lite mingguan masih TES: HARGA_TES = true di api/checkout.ts (set false sebelum launch).
- Jangan ubah desain / hapus fitur. User tidak boleh melihat error mentah.

## Sudah dikerjakan (zip terakhir)
- Tombol "Lanjutkan jawaban" untuk jawaban terputus; kartu rating chat + grup; admin grup (jadikan admin / keluarkan), Kelola AI, profil anggota (foto, nama, umur bila diisi; tanpa email).
- Info grup (foto/sampul/nama/deskripsi) hanya admin (UI + aturan Firestore).
- Kerangka berkilau: layar awal, halaman lazy, isi obrolan saat dibuka dari sidebar, daftar otomatisasi.
- Logo chat meluncur mulus saat keyboard muncul/hilang.
- Harga langganan diambil lebih awal (tidak loncat saat dibuka).
- Bahasa: deskripsi model, halaman Model AI, tab Chat/Gambar/Video, deskripsi suara, teks paywall, pratinjau ukuran teks, label tautan/dok grup.

## Belum / perlu dicek user di HP
- Semua diverifikasi hanya lewat cek sintaks, belum tes di HP.
- Aturan Firestore baru harus ditempel manual di Firebase (Firestore > Rules > Publish).
