package my.fadhil.myremote;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.hardware.ConsumerIrManager;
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

import java.util.ArrayList;
import java.util.List;

public class MainActivity extends Activity {
    private WebView web;
    private ConsumerIrManager ir;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ir = (ConsumerIrManager) getSystemService(Context.CONSUMER_IR_SERVICE);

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

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        web.evaluateJavascript("(window.goBack && window.goBack()) ? 'y' : 'n'", v -> {
            if (v == null || !v.contains("y")) finish();
        });
    }

    class Bridge {
        @JavascriptInterface
        public boolean hasIrEmitter() {
            return ir != null && ir.hasIrEmitter();
        }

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

        /** Hantar corak IR. pattern = "mark,space,mark,..." dalam mikrosaat. */
        @JavascriptInterface
        public String transmit(int freq, String pattern) {
            if (!hasIrEmitter()) return "Telefon ini tiada pemancar IR";
            try {
                String[] parts = pattern.split(",");
                int[] p = new int[parts.length];
                long total = 0;
                for (int i = 0; i < parts.length; i++) {
                    p[i] = Math.max(1, Integer.parseInt(parts[i].trim()));
                    total += p[i];
                }
                // Android hadkan satu hantaran kepada ~2 saat: pecah pada jurang panjang
                if (total <= 1900000) {
                    ir.transmit(freq, p);
                    return "ok";
                }
                List<int[]> segs = new ArrayList<>();
                List<Integer> gaps = new ArrayList<>();
                int start = 0;
                long acc = 0;
                for (int i = 0; i < p.length; i++) {
                    acc += p[i];
                    boolean isSpace = (i - start) % 2 == 1;
                    if (isSpace && (p[i] >= 20000 || acc > 1800000)) {
                        segs.add(slice(p, start, i));
                        gaps.add(p[i]);
                        start = i + 1;
                        acc = 0;
                    }
                }
                if (start < p.length) { segs.add(slice(p, start, p.length)); gaps.add(0); }
                for (int k = 0; k < segs.size(); k++) {
                    int[] seg = segs.get(k);
                    if (seg.length > 0) ir.transmit(freq, seg);
                    int g = gaps.get(k);
                    if (g > 0) Thread.sleep(Math.min(g / 1000, 3000));
                }
                return "ok";
            } catch (Exception e) {
                return "Ralat IR: " + e.getMessage();
            }
        }

        private int[] slice(int[] a, int from, int to) {
            int n = Math.max(0, to - from);
            if (n % 2 == 0 && n > 0) n--; // mesti berakhir dengan mark
            int[] r = new int[n];
            System.arraycopy(a, from, r, 0, n);
            return r;
        }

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
                if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("MyRemote", text));
            });
        }

        @JavascriptInterface
        public String appVersion() {
            return BuildConfig.VERSION_NAME;
        }
    }
}
