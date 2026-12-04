package my.fadhil.myremote;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.net.NetworkCapabilities;
import java.util.concurrent.CountDownLatch;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.hardware.ConsumerIrManager;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

@SuppressLint({"MissingPermission", "SetJavaScriptEnabled"})
public class MainActivity extends Activity {
    private static final int REQ_BT = 41;
    private WebView web;
    private ConsumerIrManager ir;
    private BtRemote bt;
    private final ExecutorService pool = Executors.newCachedThreadPool();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ir = (ConsumerIrManager) getSystemService(Context.CONSUMER_IR_SERVICE);
        bt = new BtRemote(this, ev -> js("window.__btEvent && window.__btEvent(" + ev.toString() + ")"));

        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }
        });
        web.addJavascriptInterface(new Bridge(), "AndroidIR");
        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl("https://appassets.androidplatform.net/assets/www/index.html");
    }

    private void js(String code) { runOnUiThread(() -> web.evaluateJavascript(code, null)); }

    @Override
    protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

    @Override
    protected void onDestroy() { bt.release(); pool.shutdownNow(); super.onDestroy(); }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        web.evaluateJavascript("(window.goBack && window.goBack()) ? 'y' : 'n'", v -> {
            if (v == null || !v.contains("y")) finish();
        });
    }

    private boolean hasBtPerms() {
        if (Build.VERSION.SDK_INT < 31) return true;
        return checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        super.onRequestPermissionsResult(code, perms, res);
        if (code == REQ_BT) {
            if (hasBtPerms()) bt.init();
            else js("window.__btEvent && window.__btEvent({state:'ralat',error:'Kebenaran Bluetooth ditolak',devices:[]})");
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_BT + 1 || req == REQ_BT + 2) bt.init();
    }

    // ---------- HTTP (Hub IR) ----------
    private static String httpCall(String method, String url, String body, int timeout) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(Math.min(timeout, 3000));
        c.setReadTimeout(timeout);
        c.setRequestMethod(method);
        if (body != null && !body.isEmpty()) {
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            try (OutputStream o = c.getOutputStream()) { o.write(body.getBytes(StandardCharsets.UTF_8)); }
        }
        int code = c.getResponseCode();
        InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        if (in != null) { byte[] buf = new byte[4096]; int n; while ((n = in.read(buf)) > 0) bo.write(buf, 0, n); in.close(); }
        c.disconnect();
        String r = bo.toString("UTF-8");
        if (code >= 400) throw new Exception("HTTP " + code + " " + r);
        return r;
    }

    private void callback(String id, JSONObject o) {
        js("window.__httpCb && window.__httpCb(" + JSONObject.quote(id) + "," + o.toString() + ")");
    }

    private String wifiIp() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            for (Network n : cm.getAllNetworks()) {
                LinkProperties lp = cm.getLinkProperties(n);
                if (lp == null) continue;
                for (LinkAddress la : lp.getLinkAddresses()) {
                    if (la.getAddress() instanceof Inet4Address && !la.getAddress().isLoopbackAddress()) {
                        String ip = la.getAddress().getHostAddress();
                        if (ip.startsWith("192.168.") || ip.startsWith("10.") || ip.startsWith("172.")) return ip;
                    }
                }
            }
        } catch (Exception ignored) { }
        return null;
    }

    class Bridge {
        @JavascriptInterface
        public boolean hasIrEmitter() { return ir != null && ir.hasIrEmitter(); }

        @JavascriptInterface
        public String getCarrierFrequencies() {
            if (!hasIrEmitter()) return "tiada";
            ConsumerIrManager.CarrierFrequencyRange[] r = ir.getCarrierFrequencies();
            if (r == null) return "tidak dilaporkan";
            StringBuilder b = new StringBuilder();
            for (ConsumerIrManager.CarrierFrequencyRange x : r) {
                if (b.length() > 0) b.append(", ");
                b.append(x.getMinFrequency()).append("–").append(x.getMaxFrequency()).append(" Hz");
            }
            return b.toString();
        }

        /** Hantar corak IR melalui pemancar telefon. pattern = "mark,space,..." (mikrosaat). */
        @JavascriptInterface
        public String transmit(int freq, String pattern) {
            if (!hasIrEmitter()) return "Telefon ini tiada pemancar IR";
            try {
                String[] parts = pattern.split(",");
                int[] p = new int[parts.length];
                long total = 0;
                for (int i = 0; i < parts.length; i++) { p[i] = Math.max(1, Integer.parseInt(parts[i].trim())); total += p[i]; }
                if (total <= 1900000) { ir.transmit(freq, p); return "ok"; }
                // Android hadkan ~2 s setiap hantaran: pecah pada jurang panjang
                List<int[]> segs = new ArrayList<>();
                List<Integer> gaps = new ArrayList<>();
                int start = 0; long acc = 0;
                for (int i = 0; i < p.length; i++) {
                    acc += p[i];
                    boolean isSpace = (i - start) % 2 == 1;
                    if (isSpace && (p[i] >= 20000 || acc > 1800000)) {
                        segs.add(slice(p, start, i)); gaps.add(p[i]); start = i + 1; acc = 0;
                    }
                }
                if (start < p.length) { segs.add(slice(p, start, p.length)); gaps.add(0); }
                for (int k = 0; k < segs.size(); k++) {
                    if (segs.get(k).length > 0) ir.transmit(freq, segs.get(k));
                    int g = gaps.get(k);
                    if (g > 0) Thread.sleep(Math.min(g / 1000, 3000));
                }
                return "ok";
            } catch (Exception e) { return "Ralat IR: " + e.getMessage(); }
        }

        private int[] slice(int[] a, int from, int to) {
            int n = Math.max(0, to - from);
            if (n % 2 == 0 && n > 0) n--;
            int[] r = new int[n];
            System.arraycopy(a, from, r, 0, n);
            return r;
        }

        /** HTTP tak segerak; keputusan ke window.__httpCb(id, {ok, body} | {ok:false, error}). */
        @JavascriptInterface
        public void http(String id, String method, String url, String body, int timeout) {
            pool.execute(() -> {
                JSONObject o = new JSONObject();
                try {
                    String r = httpCall(method, url, body, Math.max(1000, timeout));
                    o.put("ok", true); o.put("body", r);
                } catch (Exception e) {
                    try { o.put("ok", false); o.put("error", String.valueOf(e.getMessage())); } catch (Exception ignored) { }
                }
                callback(id, o);
            });
        }

        /** Imbas rangkaian WiFi semasa (/24) untuk My Remote Hub. */
        @JavascriptInterface
        public void findHub(String id) {
            pool.execute(() -> {
                JSONObject o = new JSONObject();
                List<String> found = Collections.synchronizedList(new ArrayList<>());
                try {
                    String ip = wifiIp();
                    o.put("myIp", ip == null ? JSONObject.NULL : ip);
                    try { if (httpCall("GET", "http://myremote-hub.local/info", null, 1500).contains("My Remote Hub")) found.add("myremote-hub.local"); } catch (Exception ignored) { }
                    if (ip != null) {
                        String base = ip.substring(0, ip.lastIndexOf('.') + 1);
                        ExecutorService scan = Executors.newFixedThreadPool(48);
                        for (int i = 1; i < 255; i++) {
                            final String h = base + i;
                            if (h.equals(ip)) continue;
                            scan.execute(() -> {
                                try { if (httpCall("GET", "http://" + h + "/info", null, 700).contains("My Remote Hub")) found.add(h); } catch (Exception ignored) { }
                            });
                        }
                        scan.shutdown();
                        scan.awaitTermination(15, TimeUnit.SECONDS);
                    }
                    o.put("ok", true);
                    o.put("hubs", new JSONArray(found));
                } catch (Exception e) {
                    try { o.put("ok", false); o.put("error", String.valueOf(e.getMessage())); } catch (Exception ignored) { }
                }
                callback(id, o);
            });
        }

        /** Imbas keupayaan telefon: IR, Bluetooth remote (HID), WiFi. Keputusan ke __httpCb(id, {...}). */
        @JavascriptInterface
        public void capabilities(String id) {
            pool.execute(() -> {
                JSONObject o = new JSONObject();
                try {
                    o.put("model", Build.MANUFACTURER + " " + Build.MODEL);
                    o.put("android", Build.VERSION.RELEASE);
                    o.put("ir", hasIrEmitter());
                    o.put("irFreq", getCarrierFrequencies());
                    BluetoothManager bm = (BluetoothManager) getSystemService(Context.BLUETOOTH_SERVICE);
                    final BluetoothAdapter ad = bm == null ? null : bm.getAdapter();
                    o.put("bt", ad != null);
                    boolean btOn = false;
                    try { btOn = ad != null && ad.isEnabled(); } catch (Exception ignored) { }
                    o.put("btOn", btOn);
                    Object hid = false;
                    if (ad != null) {
                        try {
                            final CountDownLatch latch = new CountDownLatch(1);
                            final boolean[] ok = {false};
                            boolean req = ad.getProfileProxy(MainActivity.this, new BluetoothProfile.ServiceListener() {
                                @Override public void onServiceConnected(int profile, BluetoothProfile proxy) {
                                    ok[0] = true;
                                    try { ad.closeProfileProxy(profile, proxy); } catch (Exception ignored) { }
                                    latch.countDown();
                                }
                                @Override public void onServiceDisconnected(int profile) { }
                            }, BluetoothProfile.HID_DEVICE);
                            if (req) latch.await(2500, TimeUnit.MILLISECONDS);
                            hid = ok[0] ? (Object) true : (req && !btOn ? JSONObject.NULL : (Object) false);
                        } catch (SecurityException se) { hid = JSONObject.NULL; }
                    }
                    o.put("btHid", hid);
                    boolean wifi = false;
                    try {
                        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
                        NetworkCapabilities nc = cm.getNetworkCapabilities(cm.getActiveNetwork());
                        wifi = nc != null && nc.hasTransport(NetworkCapabilities.TRANSPORT_WIFI);
                    } catch (Exception ignored) { }
                    o.put("wifi", wifi);
                    String ip = wifiIp();
                    o.put("ip", ip == null ? JSONObject.NULL : ip);
                    o.put("ok", true);
                } catch (Exception e) {
                    try { o.put("ok", false); o.put("error", String.valueOf(e.getMessage())); } catch (Exception ignored) { }
                }
                callback(id, o);
            });
        }

        // ---------- Bluetooth ----------
        @JavascriptInterface
        public void btInit() {
            runOnUiThread(() -> {
                if (!hasBtPerms() && Build.VERSION.SDK_INT >= 31) {
                    requestPermissions(new String[]{Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_ADVERTISE}, REQ_BT);
                    return;
                }
                BluetoothAdapter a = BluetoothAdapter.getDefaultAdapter();
                if (a != null && !a.isEnabled()) {
                    try { startActivityForResult(new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), REQ_BT + 1); return; } catch (Exception ignored) { }
                }
                bt.init();
            });
        }

        @JavascriptInterface
        public void btDiscoverable() {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(BluetoothAdapter.ACTION_REQUEST_DISCOVERABLE);
                    i.putExtra(BluetoothAdapter.EXTRA_DISCOVERABLE_DURATION, 120);
                    startActivityForResult(i, REQ_BT + 2);
                } catch (Exception e) { js("window.__btEvent && window.__btEvent({state:'ralat',error:" + JSONObject.quote(String.valueOf(e.getMessage())) + ",devices:[]})"); }
            });
        }

        @JavascriptInterface public String btStatus() { return bt.status().toString(); }
        @JavascriptInterface public void btConnect(String addr) { pool.execute(() -> bt.connect(addr)); }
        @JavascriptInterface public void btDisconnect() { pool.execute(() -> bt.disconnect()); }
        @JavascriptInterface public boolean btKey(int keycode, int modifier) { return bt.key(keycode, modifier); }
        @JavascriptInterface public boolean btConsumer(int usage) { return bt.consumer(usage); }

        @JavascriptInterface
        public void btText(String text) {
            pool.execute(() -> {
                for (char ch : text.toCharArray()) {
                    int[] k = asciiToHid(ch);
                    if (k != null) { bt.key(k[0], k[1]); try { Thread.sleep(20); } catch (InterruptedException ignored) { } }
                }
            });
        }

        // ---------- Lain-lain ----------
        @JavascriptInterface
        public void vibrate(int ms) {
            try {
                Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                if (v != null) v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
            } catch (Exception ignored) { }
        }

        @JavascriptInterface
        public void share(String text, String title) {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType("text/plain");
                i.putExtra(Intent.EXTRA_TEXT, text);
                i.putExtra(Intent.EXTRA_SUBJECT, title);
                startActivity(Intent.createChooser(i, title));
            });
        }

        @JavascriptInterface
        public void copy(String text) {
            runOnUiThread(() -> {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("My Remote", text));
            });
        }

        @JavascriptInterface
        public String appVersion() { return BuildConfig.VERSION_NAME; }
    }

    /** ASCII -> {kod HID, modifier}. Shift = 0x02. */
    static int[] asciiToHid(char c) {
        if (c >= 'a' && c <= 'z') return new int[]{0x04 + (c - 'a'), 0};
        if (c >= 'A' && c <= 'Z') return new int[]{0x04 + (c - 'A'), 2};
        if (c >= '1' && c <= '9') return new int[]{0x1E + (c - '1'), 0};
        switch (c) {
            case '0': return new int[]{0x27, 0};
            case '\n': return new int[]{0x28, 0};
            case ' ': return new int[]{0x2C, 0};
            case '-': return new int[]{0x2D, 0};
            case '_': return new int[]{0x2D, 2};
            case '=': return new int[]{0x2E, 0};
            case '+': return new int[]{0x2E, 2};
            case '.': return new int[]{0x37, 0};
            case ',': return new int[]{0x36, 0};
            case '/': return new int[]{0x38, 0};
            case '?': return new int[]{0x38, 2};
            case '@': return new int[]{0x1F, 2};
            case '!': return new int[]{0x1E, 2};
            case '#': return new int[]{0x20, 2};
            case '&': return new int[]{0x24, 2};
            case '\'': return new int[]{0x34, 0};
            case ':': return new int[]{0x33, 2};
            case ';': return new int[]{0x33, 0};
            default: return null;
        }
    }
}
