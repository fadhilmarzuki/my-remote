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

## Hub IR (pilihan) — rakam & hantar melalui WiFi
Untuk peranti yang tiada dalam pangkalan data (contohnya dekoder **Njoi / Astro**), atau telefon yang tiada IR blaster.

| Komponen | Sambungan |
|---|---|
| ESP32 DevKit | — |
| Penerima IR VS1838B / KY-022 | OUT → GPIO14, VCC → 3V3, GND → GND |
| LED IR 940nm (+ transistor S8050, perintang 47–100Ω) / KY-005 | → GPIO4 |

1. Buka `hub/MyRemoteHub/MyRemoteHub.ino` dalam Arduino IDE, pasang pustaka **IRremoteESP8266**, pilih papan *ESP32 Dev Module*, muat naik.
2. Sambung telefon ke WiFi **MyRemote-Hub** (kata laluan `myremote`), buka `192.168.4.1`, masukkan WiFi rumah.
3. Dalam app: ⋮ → **Hub IR** → **Cari automatik**.
4. ＋ Tambah alat → **Rakam remote sendiri** → pilih templat (cth. *Dekoder Njoi / Astro*) → rakam butang satu demi satu.

Hub juga boleh merakam isyarat daripada telefon lain yang sudah boleh mengawal peranti itu (cth. Honor AI Space).

## Remote Bluetooth
＋ Tambah alat → **Remote Bluetooth**: telefon menjadi remote/papan kekunci Bluetooth untuk Android TV / TV box. Bergantung pada sokongan "Bluetooth HID Device" telefon.

## Struktur
| Laluan | Kandungan |
|---|---|
| `app/src/main/assets/www/` | UI (HTML/JS). `ir.js` = pengekod protokol IR, `app.js` = logik app |
| `app/src/main/assets/www/db/` | Pangkalan data kod IR (dijana daripada Flipper-IRDB, CC0) |
| `app/src/main/java/.../MainActivity.java` | WebView + jambatan `AndroidIR` ke `ConsumerIrManager` |
| `app/src/main/java/.../BtRemote.java` | Mod remote Bluetooth (HID papan kekunci + media) |
| `hub/MyRemoteHub/` | Firmware Hub IR ESP32 |
| `tools/build-db.mjs` | Penukar Flipper-IRDB → JSON |
| `tools/test-encoders.mjs` | Ujian pengekod (NEC, Samsung, Sony, Panasonic, RC5/RC6, …) |

Protokol disokong: NEC, NECext, NEC42, Samsung32, Sony SIRC 12/15/20, RC5, RC5X, RC6, Kaseikyo (Panasonic), RCA, Pioneer dan isyarat mentah (raw).

## Bina
Kunci tandatangan APK disimpan **disulitkan** dalam `app/keystore.enc` dan dibuka dalam GitHub Actions menggunakan rahsia repo `KEYSTORE_PASS` (Settings → Secrets and variables → Actions). Kata laluan tidak disimpan dalam kod. Jika anda *fork* repo ini, jana kunci anda sendiri.

Setiap `push` ke `main` membina APK secara automatik melalui GitHub Actions dan menerbitkannya di **Releases**. Pangkalan data dikemas kini setiap bulan (atau jalankan workflow *Kemas kini pangkalan data IR* secara manual).

UI juga boleh diuji dalam pelayar (mod demo, tanpa IR): `cd app/src/main/assets/www && python3 -m http.server`.

## Kredit
Kod IR: [Flipper-IRDB](https://github.com/Lucaslhm/Flipper-IRDB) (CC0 1.0), sumbangan komuniti.
