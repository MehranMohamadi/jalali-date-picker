package ir.budgetyar.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.TextView;

import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "BudgetyarPrivacy")
public class BudgetyarPrivacyPlugin extends Plugin {
    private SharedPreferences preferences;
    private View cover;
    private TextView message;
    private Button unlock;
    private BiometricPrompt prompt;
    private boolean enabled;
    private boolean locked;
    private boolean authenticating;
    private boolean foreground;
    private boolean lightStatusBars;
    private boolean lightNavigationBars;
    private Runnable authenticatedOnResume;

    @Override
    public void load() {
        preferences = getContext().getSharedPreferences("budgetyar-privacy", Context.MODE_PRIVATE);
        enabled = preferences.getBoolean("lock-enabled", false);
        getActivity().runOnUiThread(() -> {
            createCover();
            updateSecureWindow();
            if (enabled) lock();
        });
    }

    private int authenticators() {
        // Strong + credential is unsupported on Android 10 and earlier.
        return (Build.VERSION.SDK_INT >= 30 ? BiometricManager.Authenticators.BIOMETRIC_STRONG
            : BiometricManager.Authenticators.BIOMETRIC_WEAK) | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
    }

    private boolean available() {
        return BiometricManager.from(getContext()).canAuthenticate(authenticators()) == BiometricManager.BIOMETRIC_SUCCESS;
    }

    private JSObject status() {
        JSObject result = new JSObject();
        result.put("enabled", enabled);
        result.put("available", available());
        return result;
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        getActivity().runOnUiThread(() -> call.resolve(status()));
    }

    @PluginMethod
    public void setEnabled(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (locked || authenticating) {
                call.reject("Unlock the app first");
                return;
            }
            boolean requested = call.getBoolean("enabled", false);
            if (requested == enabled) {
                call.resolve(status());
                return;
            }
            authenticate(call, requested);
        });
    }

    private void createCover() {
        cover = getActivity().getLayoutInflater().inflate(R.layout.budgetyar_lock_screen, null);
        View content = cover.findViewById(R.id.lock_content);
        cover.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            int width = Math.min(dp(380), Math.max(1, right - left - dp(48)
                - view.getPaddingLeft() - view.getPaddingRight()));
            ViewGroup.LayoutParams layout = content.getLayoutParams();
            if (layout.width != width) {
                layout.width = width;
                content.setLayoutParams(layout);
            }
        });

        if (Build.VERSION.SDK_INT >= 28) {
            cover.setAccessibilityPaneTitle(getContext().getString(R.string.privacy_lock_title));
            cover.findViewById(R.id.lock_title).setAccessibilityHeading(true);
        }
        message = cover.findViewById(R.id.lock_message);
        unlock = cover.findViewById(R.id.lock_unlock);
        unlock.setBackgroundTintList(null);
        unlock.setOnClickListener(view -> authenticate(null, null));
        cover.setVisibility(View.GONE);
        getActivity().addContentView(cover, new ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private int dp(int value) {
        return Math.round(value * getActivity().getResources().getDisplayMetrics().density);
    }

    private void showMessage(int text) {
        message.setText(text);
        message.setVisibility(View.VISIBLE);
    }

    private void updateSecureWindow() {
        if (enabled) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }

    private void lock() {
        if (!enabled) return;
        WindowInsetsControllerCompat bars = getSystemBars();
        if (!locked) {
            lightStatusBars = bars.isAppearanceLightStatusBars();
            lightNavigationBars = bars.isAppearanceLightNavigationBars();
        }
        bars.setAppearanceLightStatusBars(false);
        bars.setAppearanceLightNavigationBars(false);
        locked = true;
        getBridge().getWebView().setVisibility(View.INVISIBLE);
        getBridge().getWebView().setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        cover.setVisibility(View.VISIBLE);
        cover.bringToFront();
        cover.requestFocus();
        message.setVisibility(View.GONE);
    }

    private WindowInsetsControllerCompat getSystemBars() {
        Window window = getActivity().getWindow();
        return WindowCompat.getInsetsController(window, window.getDecorView());
    }

    private void reveal() {
        if (locked) {
            WindowInsetsControllerCompat bars = getSystemBars();
            bars.setAppearanceLightStatusBars(lightStatusBars);
            bars.setAppearanceLightNavigationBars(lightNavigationBars);
        }
        locked = false;
        cover.setVisibility(View.GONE);
        getBridge().getWebView().setVisibility(View.VISIBLE);
        getBridge().getWebView().setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
        getBridge().getWebView().requestFocus();
    }

    private void authenticate(PluginCall call, Boolean requested) {
        if (authenticating || !foreground) {
            if (call != null) call.reject("Authentication unavailable while inactive");
            return;
        }
        if (!available()) {
            showMessage(R.string.privacy_lock_setup);
            if (call != null) call.reject("Set up device authentication first");
            return;
        }
        message.setVisibility(View.GONE);
        authenticating = true;
        unlock.setEnabled(false);
        prompt = new BiometricPrompt(getActivity(), ContextCompat.getMainExecutor(getContext()),
            new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    // Device-credential activity results can arrive before onResume.
                    if (!foreground) {
                        authenticatedOnResume = () -> finishAuthentication(call, requested);
                        return;
                    }
                    finishAuthentication(call, requested);
                }

                @Override
                public void onAuthenticationError(int code, CharSequence error) {
                    authenticatedOnResume = null;
                    authenticating = false;
                    unlock.setEnabled(true);
                    if (call == null) showMessage(R.string.privacy_lock_retry);
                    if (call != null) call.reject("Authentication cancelled or unavailable");
                }
            });
        BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
            .setTitle(requested == null ? getContext().getString(R.string.privacy_lock_prompt)
                : requested ? "‏فعال‌کردن قفل" : "‏غیرفعال‌کردن قفل")
            .setAllowedAuthenticators(authenticators())
            .build();
        try {
            prompt.authenticate(info);
        } catch (RuntimeException error) {
            authenticating = false;
            unlock.setEnabled(true);
            if (call != null) call.reject("Authentication unavailable");
            else showMessage(R.string.privacy_lock_retry);
        }
    }

    private void finishAuthentication(PluginCall call, Boolean requested) {
        authenticating = false;
        unlock.setEnabled(true);
        if (requested != null) {
            // Commit before reporting success; the preference survives process death.
            if (!preferences.edit().putBoolean("lock-enabled", requested).commit()) {
                if (call != null) call.reject("Could not save lock preference");
                return;
            }
            enabled = requested;
            BudgetyarWidgetProvider.refreshAll(getContext());
            updateSecureWindow();
        }
        reveal();
        if (call != null) call.resolve(status());
    }

    @Override
    protected void handleOnResume() {
        foreground = true;
        if (locked) cover.bringToFront();
        if (authenticatedOnResume != null) {
            Runnable success = authenticatedOnResume;
            authenticatedOnResume = null;
            success.run();
        }
    }

    @Override
    protected void handleOnPause() {
        foreground = false;
        lock();
    }

    @Override
    protected void handleOnDestroy() {
        authenticatedOnResume = null;
        if (prompt != null) prompt.cancelAuthentication();
    }
}
