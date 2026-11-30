package ir.budgetyar.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import android.speech.RecognizerIntent;

import androidx.activity.result.ActivityResult;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;

import org.json.JSONArray;
import org.json.JSONException;

@CapacitorPlugin(name = "BudgetyarInbox", permissions = {
    @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications")
})
public class BudgetyarInboxPlugin extends Plugin {
    private static final String REMINDERS = "budgetyar-reminders";
    private static final String OPEN_REMINDERS = "ir.budgetyar.app.OPEN_REMINDERS";
    private static final int NOTIFICATION_ID = 61;
    private String sharedText = "";
    private volatile int shareId;
    private volatile Uri sharedImage;
    private static final int MAX_IMAGE_BYTES = 5 * 1024 * 1024;
    private boolean quickExpense;
    private boolean openReminders;

    private boolean trustedPage() {
        String origin = MainActivity.remoteOrigin;
        return origin.startsWith("https://")
            && (MainActivity.currentUrl.equals(origin) || MainActivity.currentUrl.startsWith(origin + "/"));
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (Intent.ACTION_SEND.equals(intent.getAction()) && "text/plain".equals(intent.getType())) {
            CharSequence incoming = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            if (incoming == null) return;
            String text = incoming.subSequence(0, Math.min(incoming.length(), 8000)).toString().trim();
            if (text.isEmpty()) return;
            sharedText = text;
            sharedImage = null;
            shareId++;
        } else if (Intent.ACTION_SEND.equals(intent.getAction()) && intent.getType() != null && intent.getType().startsWith("image/")) {
            android.os.Parcelable stream = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (!(stream instanceof Uri) || !"content".equals(((Uri) stream).getScheme())) return;
            sharedText = "";
            sharedImage = (Uri) stream;
            shareId++;
        } else if (BudgetyarWidgetProvider.QUICK_EXPENSE.equals(intent.getAction())) {
            quickExpense = true;
        } else if (OPEN_REMINDERS.equals(intent.getAction())) {
            openReminders = true;
        } else {
            return;
        }
        if (trustedPage()) notifyListeners("inboxChanged", new JSObject());
    }

    @PluginMethod
    public void getInbox(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!trustedPage()) { call.reject("Remote app only"); return; }
            JSObject inbox = new JSObject();
            inbox.put("text", sharedText);
            inbox.put("shareId", shareId);
            inbox.put("hasImage", sharedImage != null);
            inbox.put("quickExpense", quickExpense);
            quickExpense = false;
            inbox.put("openReminders", openReminders);
            openReminders = false;
            call.resolve(inbox);
        });
    }

    @PluginMethod
    public void acknowledgeShare(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!trustedPage()) { call.reject("Remote app only"); return; }
            if (call.getInt("shareId", -1) == shareId) {
                sharedText = "";
                sharedImage = null;
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void readSharedImage(PluginCall call) {
        if (!trustedPage()) { call.reject("Remote app only"); return; }
        Uri image = sharedImage;
        int id = call.getInt("shareId", -1);
        if (image == null || id != shareId) { call.reject("Image expired"); return; }
        try {
            String type = getContext().getContentResolver().getType(image);
            if (!"image/jpeg".equals(type) && !"image/png".equals(type) && !"image/webp".equals(type)) {
                call.reject("Unsupported image format");
                return;
            }
            try (InputStream input = getContext().getContentResolver().openInputStream(image)) {
                if (input == null) { call.reject("Cannot read image"); return; }
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                byte[] buffer = new byte[8192];
                int size;
                while ((size = input.read(buffer)) != -1) {
                    if (bytes.size() + size > MAX_IMAGE_BYTES) { call.reject("Image is too large"); return; }
                    bytes.write(buffer, 0, size);
                }
                if (!trustedPage() || id != shareId || sharedImage != image) { call.reject("Image expired"); return; }
                JSObject result = new JSObject();
                result.put("mime", type);
                result.put("data", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP));
                call.resolve(result);
            }
        } catch (IOException | SecurityException error) {
            call.reject("Cannot read image");
        }
    }

    @PluginMethod
    public void updateWidget(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!trustedPage()) { call.reject("Remote app only"); return; }
            BudgetyarWidgetProvider.store(getContext(), call.getBoolean("enabled", false),
                call.getString("spent", ""), call.getString("remaining", ""), call.getBoolean("visible", false));
            call.resolve();
        });
    }

    @PluginMethod
    public void recognizeExpense(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!trustedPage()) { call.reject("Remote app only"); return; }
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "fa-IR");
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            try {
                startActivityForResult(call, intent, "expenseSpeechResult");
            } catch (ActivityNotFoundException error) {
                call.reject("Speech recognition is unavailable");
            }
        });
    }

    @ActivityCallback
    private void expenseSpeechResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (!trustedPage()) { call.reject("Remote app only"); return; }
        JSObject data = new JSObject();
        Intent intent = result.getData();
        ArrayList<String> matches = result.getResultCode() == Activity.RESULT_OK && intent != null
            ? intent.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS) : null;
        String transcript = matches == null || matches.isEmpty() ? "" : matches.get(0);
        if (transcript == null) transcript = "";
        data.put("text", transcript.substring(0, Math.min(transcript.length(), 500)));
        call.resolve(data);
    }

    @PluginMethod
    public void reminderStatus(PluginCall call) {
        if (!trustedPage()) { call.reject("Remote app only"); return; }
        resolveStatus(call);
    }

    private void resolveStatus(PluginCall call) {
        JSObject status = new JSObject();
        status.put("enabled", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        call.resolve(status);
    }

    @PluginMethod
    public void enableReminders(PluginCall call) {
        if (!trustedPage()) { call.reject("Remote app only"); return; }
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationPermission");
        } else {
            resolveStatus(call);
        }
    }

    @PermissionCallback
    private void notificationPermission(PluginCall call) { resolveStatus(call); }

    @PluginMethod
    public void scheduleReminders(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!trustedPage()) { call.reject("Remote app only"); return; }
            JSArray times = call.getArray("times");
            JSONArray valid = new JSONArray();
            long now = System.currentTimeMillis();
            if (times != null) {
                for (int index = 0; index < Math.min(times.length(), 60); index++) {
                    long time = times.optLong(index);
                    if (time >= now - 86400000L && time <= now + 370L * 86400000L) valid.put(time);
                }
            }
            preferences(getContext()).edit().putString("times", valid.toString()).apply();
            arm(getContext());
            if (valid.length() == 0) NotificationManagerCompat.from(getContext()).cancel(NOTIFICATION_ID);
            call.resolve();
        });
    }

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences(REMINDERS, Context.MODE_PRIVATE);
    }

    private static long next(Context context) {
        SharedPreferences prefs = preferences(context);
        long after = Math.max(prefs.getLong("delivered", 0), System.currentTimeMillis() - 86400000L);
        long earliest = Long.MAX_VALUE;
        try {
            JSONArray times = new JSONArray(prefs.getString("times", "[]"));
            for (int index = 0; index < times.length(); index++) {
                long time = times.optLong(index);
                if (time > after) earliest = Math.min(earliest, time);
            }
        } catch (JSONException ignored) {}
        return earliest;
    }

    private static void arm(Context context) {
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        PendingIntent alarm = PendingIntent.getBroadcast(context, 0, new Intent(context, ReminderReceiver.class),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        long time = next(context);
        if (time == Long.MAX_VALUE) manager.cancel(alarm);
        else manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, Math.max(time, System.currentTimeMillis()), alarm);
    }

    public static class ReminderReceiver extends BroadcastReceiver {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) { arm(context); return; }
            long now = System.currentTimeMillis();
            if (next(context) > now) { arm(context); return; }
            preferences(context).edit().putLong("delivered", now).apply();
            arm(context);
            NotificationManagerCompat notifications = NotificationManagerCompat.from(context);
            if (!notifications.areNotificationsEnabled()) return;
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel channel = new NotificationChannel(REMINDERS, "یادآوری پرداخت", NotificationManager.IMPORTANCE_DEFAULT);
                context.getSystemService(NotificationManager.class).createNotificationChannel(channel);
            }
            Intent open = new Intent(context, MainActivity.class).setAction(OPEN_REMINDERS);
            PendingIntent target = PendingIntent.getActivity(context, 0, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            notifications.notify(NOTIFICATION_ID, new NotificationCompat.Builder(context, REMINDERS)
                .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                .setContentTitle("یادآوری پرداخت")
                .setContentText("برای دیدن سررسید قسط‌ها و اشتراک‌ها، جیب‌طلا را باز کنید.")
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setAutoCancel(true)
                .setContentIntent(target)
                .build());
        }
    }
}
