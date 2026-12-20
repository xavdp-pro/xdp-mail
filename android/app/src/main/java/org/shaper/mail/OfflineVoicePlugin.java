package org.shaper.mail;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.*;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;

@CapacitorPlugin(name="OfflineVoice", permissions={
    @Permission(alias="microphone", strings={Manifest.permission.RECORD_AUDIO})
})
public class OfflineVoicePlugin extends Plugin {
    private final Handler main = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private PluginCall pending;
    private SpeechRecognizer probe;
    private PluginCall checking;
    private String installedTag;
    private String offeredPack;
    private SpeechRecognizer downloader;
    private final Runnable releaseDownloader = () -> {
        release(downloader);
        downloader = null;
    };
    private final Runnable probeTimeout = () -> completeProbe("unknown", null);
    private final Runnable listenTimeout = () -> finish(null, "Dictée non reconnue");

    private boolean available() {
        try {
            return Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
        } catch (RuntimeException e) { return false; }
    }

    private static Intent request(String tag) {
        return new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, tag)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
    }

    private static void release(SpeechRecognizer service) {
        if (service != null) {
            try { service.destroy(); } catch (RuntimeException ignored) {}
        }
    }

    private void completeProbe(String state, String tag) {
        if (checking == null) return;
        PluginCall call = checking;
        checking = null;
        main.removeCallbacks(probeTimeout);
        release(probe);
        probe = null;
        installedTag = "ready".equals(state) ? tag : null;
        offeredPack = "missing".equals(state) ? tag : null;
        JSObject out = new JSObject();
        out.put("available", "ready".equals(state) || "unknown".equals(state));
        out.put("state", state);
        if (installedTag != null) out.put("language", installedTag);
        if (offeredPack != null) out.put("downloadTag", offeredPack);
        call.resolve(out);
    }

    @PluginMethod public void status(PluginCall call) {
        main.post(() -> {
            completeProbe("unavailable", null);
            checking = call;
            if (!available() || pending != null) { completeProbe("unavailable", null); return; }
            if (Build.VERSION.SDK_INT < 33) { completeProbe("unknown", null); return; }
            try {
                checkLanguage(call, call.getString("language", "fr"));
            } catch (RuntimeException e) { completeProbe("unknown", null); }
        });
    }

    @android.annotation.TargetApi(33)
    private void checkLanguage(PluginCall call, String language) {
        Intent intent = request(VoiceLanguage.preferred(language));
        probe = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
        main.postDelayed(probeTimeout, 3500);
        probe.checkRecognitionSupport(intent, getContext().getMainExecutor(), new RecognitionSupportCallback() {
            @Override public void onSupportResult(RecognitionSupport result) {
                if (checking != call) return;
                java.util.List<String> ready = result.getInstalledOnDeviceLanguages();
                java.util.List<String> downloads = result.getSupportedOnDeviceLanguages();
                String state = VoiceLanguage.state(language, ready, result.getPendingOnDeviceLanguages(), downloads);
                completeProbe(state, VoiceLanguage.installed(language, "missing".equals(state) ? downloads : ready));
            }
            @Override public void onError(int code) {
                if (checking == call) completeProbe("unknown", null);
            }
        });
    }

    // Only the pack offered by the most recent on-device probe can be requested.
    @PluginMethod public void requestPack(PluginCall call) {
        main.post(() -> {
            String tag = call.getString("downloadTag", "");
            if (Build.VERSION.SDK_INT < 33 || !available() || checking != null || pending != null
                    || !VoiceLanguage.canRequest(offeredPack, tag)) {
                call.reject("Téléchargement vocal indisponible.");
                return;
            }
            offeredPack = null;
            main.removeCallbacks(releaseDownloader);
            releaseDownloader.run();
            try {
                downloader = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
                downloader.triggerModelDownload(request(tag));
                // The system owns the download. Recheck support before indicating readiness.
                main.postDelayed(releaseDownloader, 15000);
                call.resolve();
            } catch (RuntimeException e) {
                releaseDownloader.run();
                call.reject("Téléchargement vocal indisponible.");
            }
        });
    }

    @PluginMethod public void listen(PluginCall call) {
        main.post(() -> {
            if (!available() || pending != null || checking != null) {
                call.reject("Dictée locale indisponible");
                return;
            }
            pending = call;
            try {
                if (getPermissionState("microphone") != PermissionState.GRANTED)
                    requestPermissionForAlias("microphone", call, "startVoice");
                else startVoice(call);
            } catch (RuntimeException e) { finish(null, "Microphone non autorisé"); }
        });
    }

    @PermissionCallback private void startVoice(PluginCall call) {
        main.post(() -> {
            if (pending != call) return;
            if (getPermissionState("microphone") != PermissionState.GRANTED) {
                finish(null, "Microphone non autorisé"); return;
            }
            try {
                String lang = call.getString("language", "fr");
                String tag = VoiceLanguage.preferred(lang);
                if (installedTag != null && (installedTag.equals(lang) || installedTag.startsWith(lang + "-")))
                    tag = installedTag;
                recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
                recognizer.setRecognitionListener(new RecognitionListener() {
                    public void onResults(Bundle b) {
                        if (pending != call) return;
                        java.util.List<String> values = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        String text = values == null || values.isEmpty() ? null : values.get(0);
                        finish(text == null || text.trim().isEmpty() ? null : text, "Dictée non reconnue");
                    }
                    public void onError(int code) {
                        if (pending != call) return;
                        switch (code) {
                            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                                finish(null, "Microphone non autorisé"); break;
                            case SpeechRecognizer.ERROR_NO_MATCH:
                            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                                finish(null, "Dictée non reconnue"); break;
                            case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE:
                                finish(null, "Pack vocal hors ligne manquant."); break;
                            default:
                                finish(null, "Dictée indisponible. Vérifiez la langue hors connexion ou saisissez votre demande.");
                        }
                    }
                    public void onReadyForSpeech(Bundle b) {}
                    public void onPartialResults(Bundle b) {}
                    public void onBeginningOfSpeech() {}
                    public void onEndOfSpeech() {}
                    public void onRmsChanged(float v) {}
                    public void onBufferReceived(byte[] bytes) {}
                    public void onEvent(int e,Bundle b) {}
                });
                main.postDelayed(listenTimeout, 30000);
                recognizer.startListening(request(tag));
            } catch (RuntimeException e) { finish(null, "Dictée locale indisponible"); }
        });
    }

    private void finish(String text,String error) {
        PluginCall call = pending;
        pending = null;
        main.removeCallbacks(listenTimeout);
        release(recognizer);
        recognizer = null;
        if (call == null) return;
        if (text == null) call.reject(error);
        else { JSObject out = new JSObject(); out.put("text",text); call.resolve(out); }
    }

    private void stop() {
        completeProbe("unavailable", null);
        finish(null, "Dictée arrêtée");
    }

    @PluginMethod public void cancel(PluginCall call) {
        main.post(() -> { stop(); call.resolve(); });
    }

    @Override protected void handleOnStop() { main.post(this::stop); }
    @Override protected void handleOnDestroy() {
        main.post(() -> {
            stop();
            main.removeCallbacks(releaseDownloader);
            releaseDownloader.run();
        });
    }
}
