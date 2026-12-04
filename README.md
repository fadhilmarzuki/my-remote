# My Remote

Alat kawalan jauh inframerah (IR) untuk telefon Android yang ada **pemancar IR (IR blaster)**: Honor, Xiaomi/Redmi/Poco, Huawei dan lain-lain.

## Muat turun
**[My-Remote.apk (versi terkini)](../../releases/latest/download/My-Remote.apk)**. Buka pautan ini dari telefon dan pasang. Benarkan "Pasang apl tidak diketahui" jika diminta.

## Cara guna
1. **＋ Tambah alat** → pilih jenis peranti (aircond, kipas, TV, TV box, lampu, …).
2. Pilih jenama. Jika tak pasti, guna **Imbas semua** untuk cuba isyarat kuasa daripada semua jenama.
3. Tekan **Uji** dan lihat sama ada peranti bertindak balas. Jika tiada perubahan, tekan **Tiada perubahan** untuk cuba set seterusnya. Jika berfungsi, tekan **Berfungsi** dan beri nama.
4. Dalam alat kawalan, **tekan lama** mana-mana butang (atau ⋮ → Edit butang) untuk:
   - **Tetapkan isyarat lain**: pilih daripada kod jenama sama, jenama lain, atau **Imbas kod** (cuba setiap nombor arahan satu persatu untuk protokol peranti itu).
   - namakan semula, gandakan atau padam butang.
5. ⋮ → **Sandaran & pulih** untuk eksport/import alat kawalan.

## Struktur
| Laluan | Kandungan |
|---|---|
| `app/src/main/assets/www/` | UI (HTML/JS). `ir.js` = pengekod protokol IR, `app.js` = logik app |
| `app/src/main/assets/www/db/` | Pangkalan data kod IR (dijana daripada Flipper-IRDB, CC0) |
| `app/src/main/java/.../MainActivity.java` | WebView + jambatan `AndroidIR` ke `ConsumerIrManager` |
| `tools/build-db.mjs` | Penukar Flipper-IRDB → JSON |
| `tools/test-encoders.mjs` | Ujian pengekod (NEC, Samsung, Sony, Panasonic, RC5/RC6, …) |

Protokol disokong: NEC, NECext, NEC42, Samsung32, Sony SIRC 12/15/20, RC5, RC5X, RC6, Kaseikyo (Panasonic), RCA, Pioneer dan isyarat mentah (raw).

## Bina
Setiap `push` ke `main` membina APK secara automatik melalui GitHub Actions dan menerbitkannya di **Releases**. Pangkalan data dikemas kini setiap bulan (atau jalankan workflow *Kemas kini pangkalan data IR* secara manual).

UI juga boleh diuji dalam pelayar (mod demo, tanpa IR): `cd app/src/main/assets/www && python3 -m http.server`.

## Kredit
Kod IR: [Flipper-IRDB](https://github.com/Lucaslhm/Flipper-IRDB) (CC0 1.0), sumbangan komuniti.
