package org.shaper.mail;

import android.Manifest;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Bundle;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import android.view.View;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    // Granting access must never start recognition. Only the dictation button does that.
    private final ActivityResultLauncher<String> microphone = registerForActivityResult(
        new ActivityResultContracts.RequestPermission(), granted -> {}
    );

    @Override
    protected void onPostResume() {
        super.onPostResume();
        if (isFinishing() || isDestroyed()) return;
        SharedPreferences onboarding = getSharedPreferences("onboarding", MODE_PRIVATE);
        if (onboarding.getBoolean("firstOpenHandled", false)) return;
        // Mark before launching the dialog, which can itself resume the activity.
        onboarding.edit().putBoolean("firstOpenHandled", true).apply();
        try {
            PackageInfo app = getPackageManager().getPackageInfo(getPackageName(), 0);
            if (app.firstInstallTime != app.lastUpdateTime) return;
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED
                    && OfflineVoicePlugin.available(this)) {
                microphone.launch(Manifest.permission.RECORD_AUDIO);
            }
        } catch (PackageManager.NameNotFoundException | SecurityException ignored) {
            // Mail stays usable if the system restricts microphone access.
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MailEnginePlugin.class);
        registerPlugin(LocalAiPlugin.class);
        registerPlugin(OfflineVoicePlugin.class);
        ReaderRegistration.register(this::registerPlugin);
        super.onCreate(savedInstanceState);

        // Enforce consistent edge-to-edge + IME inset handling across Android 10–15+
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        View content = findViewById(android.R.id.content);
        if (content != null) {
            ViewCompat.setOnApplyWindowInsetsListener(content, (v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.ime()
                );
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(content);
        }
    }
}
