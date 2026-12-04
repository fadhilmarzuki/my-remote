package my.fadhil.myremote;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothHidDevice;
import android.bluetooth.BluetoothHidDeviceAppSdpSettings;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Set;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;

/** Telefon sebagai remote Bluetooth (HID: papan kekunci + kawalan media). */
@SuppressLint("MissingPermission")
public class BtRemote {
    public interface Listener { void onEvent(JSONObject ev); }

    // Report 1 = papan kekunci (8 bait), Report 2 = consumer control (16-bit)
    private static final byte[] DESCRIPTOR = new byte[]{
            0x05, 0x01, 0x09, 0x06, (byte) 0xA1, 0x01, (byte) 0x85, 0x01,
            0x05, 0x07, 0x19, (byte) 0xE0, 0x29, (byte) 0xE7, 0x15, 0x00, 0x25, 0x01, 0x75, 0x01, (byte) 0x95, 0x08, (byte) 0x81, 0x02,
            (byte) 0x95, 0x01, 0x75, 0x08, (byte) 0x81, 0x01,
            (byte) 0x95, 0x06, 0x75, 0x08, 0x15, 0x00, 0x25, 0x65, 0x05, 0x07, 0x19, 0x00, 0x29, 0x65, (byte) 0x81, 0x00,
            (byte) 0xC0,
            0x05, 0x0C, 0x09, 0x01, (byte) 0xA1, 0x01, (byte) 0x85, 0x02,
            0x15, 0x00, 0x26, (byte) 0xFF, 0x03, 0x19, 0x00, 0x2A, (byte) 0xFF, 0x03,
            0x75, 0x10, (byte) 0x95, 0x01, (byte) 0x81, 0x00,
            (byte) 0xC0
    };

    private final Context ctx;
    private final Listener listener;
    private final Executor exec = Executors.newSingleThreadExecutor();
    private BluetoothAdapter adapter;
    private BluetoothHidDevice hid;
    private BluetoothDevice host;
    private boolean registered = false;
    private String state = "mula";
    private String error = null;

    public BtRemote(Context ctx, Listener l) { this.ctx = ctx; this.listener = l; }

    public void init() {
        try {
            BluetoothManager bm = (BluetoothManager) ctx.getSystemService(Context.BLUETOOTH_SERVICE);
            adapter = bm == null ? null : bm.getAdapter();
            if (adapter == null) { fail("Telefon ini tiada Bluetooth"); return; }
            if (!adapter.isEnabled()) { state = "bt_off"; emit(); return; }
            if (hid != null) { if (!registered) register(); emit(); return; }
            boolean ok = adapter.getProfileProxy(ctx, new BluetoothProfile.ServiceListener() {
                @Override public void onServiceConnected(int profile, BluetoothProfile proxy) {
                    hid = (BluetoothHidDevice) proxy; register();
                }
                @Override public void onServiceDisconnected(int profile) { hid = null; registered = false; state = "terputus"; emit(); }
            }, BluetoothProfile.HID_DEVICE);
            if (!ok) fail("Telefon ini tidak menyokong mod remote Bluetooth (HID Device)");
        } catch (Exception e) { fail("Ralat Bluetooth: " + e.getMessage()); }
    }

    private void register() {
        try {
            BluetoothHidDeviceAppSdpSettings sdp = new BluetoothHidDeviceAppSdpSettings(
                    "My Remote", "Remote telefon", "My Remote", BluetoothHidDevice.SUBCLASS1_COMBO, DESCRIPTOR);
            boolean ok = hid.registerApp(sdp, null, null, exec, new BluetoothHidDevice.Callback() {
                @Override public void onAppStatusChanged(BluetoothDevice pluggedDevice, boolean reg) {
                    registered = reg;
                    state = reg ? "sedia" : "tidak_berdaftar";
                    if (reg && pluggedDevice != null) hid.connect(pluggedDevice);
                    emit();
                }
                @Override public void onConnectionStateChanged(BluetoothDevice device, int s) {
                    if (s == BluetoothProfile.STATE_CONNECTED) { host = device; state = "disambung"; }
                    else if (s == BluetoothProfile.STATE_CONNECTING) { state = "menyambung"; }
                    else if (s == BluetoothProfile.STATE_DISCONNECTED) { if (device.equals(host)) host = null; state = registered ? "sedia" : "terputus"; }
                    emit();
                }
            });
            if (!ok) fail("Gagal mendaftar remote Bluetooth");
        } catch (Exception e) { fail("Ralat daftar: " + e.getMessage()); }
    }

    public void connect(String address) {
        try {
            if (hid == null || !registered) { fail("Remote Bluetooth belum sedia"); return; }
            state = "menyambung"; emit();
            hid.connect(adapter.getRemoteDevice(address));
        } catch (Exception e) { fail("Gagal sambung: " + e.getMessage()); }
    }

    public void disconnect() {
        try { if (hid != null && host != null) hid.disconnect(host); } catch (Exception ignored) { }
    }

    public boolean key(int keycode, int modifier) {
        if (hid == null || host == null) return false;
        byte[] down = new byte[]{(byte) modifier, 0, (byte) keycode, 0, 0, 0, 0, 0};
        boolean ok = hid.sendReport(host, 1, down);
        sleep(30);
        hid.sendReport(host, 1, new byte[8]);
        return ok;
    }

    public boolean consumer(int usage) {
        if (hid == null || host == null) return false;
        boolean ok = hid.sendReport(host, 2, new byte[]{(byte) (usage & 0xFF), (byte) ((usage >> 8) & 0xFF)});
        sleep(30);
        hid.sendReport(host, 2, new byte[2]);
        return ok;
    }

    public void release() {
        try {
            if (hid != null) { if (registered) hid.unregisterApp(); adapter.closeProfileProxy(BluetoothProfile.HID_DEVICE, hid); }
        } catch (Exception ignored) { }
        hid = null; registered = false; host = null;
    }

    public JSONObject status() {
        JSONObject o = new JSONObject();
        try {
            o.put("state", state);
            o.put("error", error == null ? JSONObject.NULL : error);
            o.put("enabled", adapter != null && adapter.isEnabled());
            o.put("registered", registered);
            o.put("host", host == null ? JSONObject.NULL : name(host));
            o.put("hostAddr", host == null ? JSONObject.NULL : host.getAddress());
            JSONArray arr = new JSONArray();
            if (adapter != null && adapter.isEnabled()) {
                Set<BluetoothDevice> bonded = adapter.getBondedDevices();
                if (bonded != null) for (BluetoothDevice d : bonded) {
                    JSONObject x = new JSONObject();
                    x.put("name", name(d)); x.put("addr", d.getAddress());
                    try { x.put("cls", d.getBluetoothClass() == null ? 0 : d.getBluetoothClass().getMajorDeviceClass()); } catch (Exception ignored) { }
                    arr.put(x);
                }
            }
            o.put("devices", arr);
        } catch (Exception ignored) { }
        return o;
    }

    private String name(BluetoothDevice d) {
        try { String n = d.getName(); return n == null ? d.getAddress() : n; } catch (Exception e) { return d.getAddress(); }
    }
    private void fail(String msg) { error = msg; state = "ralat"; emit(); }
    private void emit() { error = "ralat".equals(state) ? error : null; listener.onEvent(status()); }
    private static void sleep(int ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) { } }
}
