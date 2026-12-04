/*
  My Remote Hub — perakam & pemancar IR melalui WiFi (ESP32)

  Perkakasan:
    - ESP32 DevKit (mana-mana papan ESP32 biasa)
    - Penerima IR VS1838B / modul KY-022:  OUT -> GPIO 14, VCC -> 3V3, GND -> GND
    - LED IR 940nm melalui transistor (S8050/2N2222) atau modul KY-005: isyarat -> GPIO 4
      (LED terus ke pin juga berfungsi tetapi jarak pendek; guna transistor + perintang 47–100Ω untuk jarak 5–8 m)

  Perpustakaan (Arduino IDE > Library Manager):
    - IRremoteESP8266 (David Conran / crankyoldgit)

  Kali pertama dihidupkan: sambung WiFi "MyRemote-Hub" (kata laluan: myremote),
  buka http://192.168.4.1 dan masukkan nama & kata laluan WiFi rumah.
  Tekan butang BOOT 3 saat untuk padam tetapan WiFi.

  API (untuk app My Remote):
    GET  /info                    -> {"name","version","ip","rssi","rx","tx"}
    GET  /learn?timeout=10000     -> tunggu satu isyarat dari remote; {"ok":true,"freq":38000,"data":[...],"protocol":"NEC","value":"0x..."}
    POST /send   {"freq":38000,"data":[mark,space,...]}  -> {"ok":true}
*/
#include <vector>
#include <WiFi.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include <Preferences.h>
#include <IRremoteESP8266.h>
#include <IRrecv.h>
#include <IRsend.h>
#include <IRutils.h>

#define FW_VERSION "1.0"
const uint16_t RECV_PIN = 14;
const uint16_t SEND_PIN = 4;
const uint8_t HUB_RESET_PIN = 0;
const uint16_t CAPTURE_BUFFER = 1024;   // cukup untuk isyarat aircond panjang
const uint8_t CAPTURE_TIMEOUT_MS = 50;  // jurang antara bingkai aircond

IRrecv irrecv(RECV_PIN, CAPTURE_BUFFER, CAPTURE_TIMEOUT_MS, true);
IRsend irsend(SEND_PIN);
WebServer server(80);
Preferences prefs;
decode_results results;
bool apMode = false;
uint32_t rxCount = 0, txCount = 0;

void cors() {
  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.sendHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  server.sendHeader("Access-Control-Allow-Headers", "Content-Type");
}
void sendJson(int code, const String &s) { cors(); server.send(code, "application/json", s); }

String jsonEsc(const String &s) {
  String o; for (char c : s) { if (c == '"' || c == '\\') o += '\\'; if ((uint8_t)c >= 32) o += c; } return o;
}

// ---------- Halaman web ----------
const char PAGE_HEAD[] PROGMEM = R"HTML(<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>My Remote Hub</title>
<style>body{font-family:system-ui,sans-serif;max-width:520px;margin:0 auto;padding:16px;background:#f4f6f8;color:#14202b}h1{color:#0f766e;font-size:22px}.c{background:#fff;border:1px solid #e2e7ec;border-radius:14px;padding:14px;margin:12px 0}input,button{font-size:16px;padding:12px;border-radius:10px;border:1px solid #ccd;width:100%;box-sizing:border-box;margin:6px 0}button{background:#0f766e;color:#fff;border:0;font-weight:700}pre{white-space:pre-wrap;word-break:break-all;font-size:12px;background:#f0f3f5;padding:8px;border-radius:8px}</style></head><body><h1>📡 My Remote Hub</h1>)HTML";

void handleRoot() {
  String h = FPSTR(PAGE_HEAD);
  if (apMode) {
    h += F("<div class='c'><b>Tetapan WiFi</b><form method='POST' action='/save'><input name='s' placeholder='Nama WiFi (SSID)' required><input name='p' type='password' placeholder='Kata laluan WiFi'><button>Simpan &amp; mula semula</button></form></div>");
    int n = WiFi.scanNetworks();
    h += F("<div class='c'><b>Rangkaian dikesan</b><br>");
    for (int i = 0; i < n && i < 15; i++) { h += WiFi.SSID(i); h += F(" ("); h += WiFi.RSSI(i); h += F(" dBm)<br>"); }
    h += F("</div>");
  } else {
    h += F("<div class='c'>IP: <b>"); h += WiFi.localIP().toString(); h += F("</b><br>Alamat: http://myremote-hub.local<br>Isyarat dirakam: ");
    h += rxCount; h += F(" · dihantar: "); h += txCount; h += F("</div>");
    h += F("<div class='c'><b>Uji rakam</b><p>Tekan butang, kemudian halakan remote ke Hub dan tekan satu butang remote.</p><button onclick='L()'>Mula rakam (10 s)</button><pre id='o'></pre><button id='t' style='display:none' onclick='T()'>Hantar semula isyarat ini</button></div>");
    h += F("<script>let last=null;async function L(){o.textContent='Menunggu isyarat…';const r=await fetch('/learn?timeout=10000').then(r=>r.json());o.textContent=JSON.stringify(r);if(r.ok){last=r;t.style.display='block'}}async function T(){await fetch('/send',{method:'POST',body:JSON.stringify({freq:last.freq,data:last.data})});}</script>");
    h += F("<div class='c'><form method='POST' action='/reset' onsubmit=\"return confirm('Padam tetapan WiFi?')\"><button style='background:#b91c1c'>Padam tetapan WiFi</button></form></div>");
  }
  h += F("<p style='color:#888;font-size:13px'>Firmware " FW_VERSION "</p></body></html>");
  server.send(200, "text/html", h);
}

void handleSave() {
  prefs.putString("ssid", server.arg("s"));
  prefs.putString("pass", server.arg("p"));
  server.send(200, "text/html", String(FPSTR(PAGE_HEAD)) + F("<div class='c'>Disimpan. Hub akan sambung ke WiFi rumah. Sambung semula telefon ke WiFi rumah dan buka app My Remote → Tetapan → Hub IR → Cari hub.</div>"));
  delay(1500); ESP.restart();
}

void handleReset() {
  prefs.clear();
  server.send(200, "text/html", "OK, mula semula dalam mod setup…");
  delay(1000); ESP.restart();
}

void handleInfo() {
  String s = "{\"name\":\"My Remote Hub\",\"version\":\"" FW_VERSION "\",\"ip\":\"";
  s += apMode ? WiFi.softAPIP().toString() : WiFi.localIP().toString();
  s += "\",\"rssi\":"; s += apMode ? 0 : WiFi.RSSI();
  s += ",\"rx\":"; s += rxCount; s += ",\"tx\":"; s += txCount; s += "}";
  sendJson(200, s);
}

void handleLearn() {
  uint32_t timeout = server.hasArg("timeout") ? server.arg("timeout").toInt() : 10000;
  if (timeout < 1000) timeout = 1000;
  if (timeout > 30000) timeout = 30000;
  irrecv.resume();
  irrecv.enableIRIn();
  uint32_t t0 = millis();
  bool got = false;
  while (millis() - t0 < timeout) {
    if (irrecv.decode(&results)) {
      // abaikan hingar pendek
      if (results.rawlen > 8 && !results.overflow) { got = true; break; }
      irrecv.resume();
    }
    delay(2);
  }
  irrecv.disableIRIn();
  if (!got) { sendJson(200, "{\"ok\":false,\"error\":\"Tiada isyarat diterima\"}"); return; }
  rxCount++;
  String s; s.reserve(results.rawlen * 6 + 200);
  s = "{\"ok\":true,\"freq\":38000,\"protocol\":\"";
  s += jsonEsc(typeToString(results.decode_type, results.repeat));
  s += "\",\"bits\":"; s += results.bits;
  s += ",\"value\":\"0x"; s += uint64ToString(results.value, 16);
  s += "\",\"address\":"; s += results.address; s += ",\"command\":"; s += results.command;
  s += ",\"data\":[";
  for (uint16_t i = 1; i < results.rawlen; i++) {
    if (i > 1) s += ',';
    s += (uint32_t)results.rawbuf[i] * kRawTick;
  }
  s += "]}";
  sendJson(200, s);
}

// Penghurai JSON ringkas: {"freq":38000,"data":[1,2,3]}
static std::vector<uint32_t> txBuf;
void handleSend() {
  String b = server.arg("plain");
  long freq = 38000;
  int fi = b.indexOf("\"freq\"");
  if (fi >= 0) { int c = b.indexOf(':', fi); if (c > 0) freq = b.substring(c + 1).toInt(); }
  if (freq < 20000 || freq > 100000) freq = 38000;
  int a = b.indexOf('['), z = b.indexOf(']', a);
  if (a < 0 || z < 0) { sendJson(400, "{\"ok\":false,\"error\":\"data tiada\"}"); return; }
  txBuf.clear();
  uint32_t v = 0; bool in = false;
  for (int i = a + 1; i <= z; i++) {
    char ch = b[i];
    if (ch >= '0' && ch <= '9') { v = v * 10 + (ch - '0'); in = true; }
    else if (in) { txBuf.push_back(v); v = 0; in = false; }
  }
  if (txBuf.size() < 2) { sendJson(400, "{\"ok\":false,\"error\":\"data terlalu pendek\"}"); return; }
  irsend.enableIROut(freq, 33);
  for (size_t i = 0; i < txBuf.size(); i++) {
    uint32_t d = txBuf[i];
    if (i % 2 == 0) { while (d > 0) { uint16_t m = d > 60000 ? 60000 : d; irsend.mark(m); d -= m; } }
    else irsend.space(d);
  }
  irsend.space(0);
  txCount++;
  sendJson(200, "{\"ok\":true}");
}

void startAP() {
  apMode = true;
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP("MyRemote-Hub", "myremote");
  Serial.println("Mod setup: sambung ke WiFi 'MyRemote-Hub' (kata laluan myremote) dan buka http://192.168.4.1");
}

void setup() {
  Serial.begin(115200);
  pinMode(HUB_RESET_PIN, INPUT_PULLUP);
  prefs.begin("hub", false);
  irsend.begin();
  String ssid = prefs.getString("ssid", "");
  String pass = prefs.getString("pass", "");
  if (ssid.length()) {
    WiFi.mode(WIFI_STA);
    WiFi.setHostname("myremote-hub");
    WiFi.begin(ssid.c_str(), pass.c_str());
    Serial.print("Menyambung ke "); Serial.println(ssid);
    uint32_t t0 = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - t0 < 20000) { delay(300); Serial.print('.'); }
    Serial.println();
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("Disambung. IP: "); Serial.println(WiFi.localIP());
    WiFi.setSleep(false);
    if (MDNS.begin("myremote-hub")) MDNS.addService("http", "tcp", 80);
  } else {
    startAP();
  }
  server.on("/", HTTP_GET, handleRoot);
  server.on("/save", HTTP_POST, handleSave);
  server.on("/reset", HTTP_POST, handleReset);
  server.on("/info", HTTP_GET, handleInfo);
  server.on("/learn", HTTP_GET, handleLearn);
  server.on("/send", HTTP_POST, handleSend);
  server.onNotFound([]() {
    if (server.method() == HTTP_OPTIONS) { cors(); server.send(204); return; }
    server.send(404, "text/plain", "Tiada");
  });
  server.begin();
}

uint32_t bootPressed = 0;
void loop() {
  server.handleClient();
  // Tekan BOOT 3 saat -> padam WiFi
  if (digitalRead(HUB_RESET_PIN) == LOW) {
    if (!bootPressed) bootPressed = millis();
    else if (millis() - bootPressed > 3000) { prefs.clear(); Serial.println("Tetapan WiFi dipadam"); delay(300); ESP.restart(); }
  } else bootPressed = 0;
  // sambung semula jika WiFi terputus
  static uint32_t lastChk = 0;
  if (!apMode && millis() - lastChk > 15000) { lastChk = millis(); if (WiFi.status() != WL_CONNECTED) WiFi.reconnect(); }
}
