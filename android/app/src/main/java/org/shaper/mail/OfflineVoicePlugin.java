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
    private boolean resumed;
    private boolean destroyed;
    private boolean awaitingPermission;
    private boolean permissionReturned;
    private volatile long lifecycle;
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
    private final StringBuilder transcript = new StringBuilder();
    private String partial = "";
    private boolean continuous, ending;
    private long turn;
    private final Runnable listenTimeout = () -> finish(null, "Dictée non reconnue");
    private final Runnable endTimeout = () -> completeTurn(partial);

    private void progress(String phase) { progress(phase, null); }

    // Only the final result needs the whole transcript. Sending it again on
    // every partial callback makes bridge traffic quadratic for long takes.
    private void progress(String phase, String segment) {
        if (!continuous || pending == null) return;
        JSObject event = new JSObject();
        event.put("session", pending.getString("session", ""));
        event.put("phase", phase);
        if (segment != null && !segment.isEmpty()) event.put("segment", segment);
        event.put("partial", partial);
        notifyListeners("dictation", event);
    }

    private void completeTurn(String words) {
        if (pending == null) return;
        if (words != null && !words.trim().isEmpty()) {
            if (transcript.length() > 0) transcript.append(' ');
            transcript.append(words.trim());
        }
        partial = "";
        if (!continuous || ending) {
            finish(transcript.length() == 0 ? null : transcript.toString(), "Dictée non reconnue");
            return;
        }
        // Android ends one recognition request at a silence. Keep the same
        // foreground session, invalidating callbacks from the finished turn.
        long next = ++turn;
        PluginCall owner = pending;
        closeRecorder();
        progress("restarting", words == null ? null : words.trim());
        main.postDelayed(() -> {
            if (turn == next && pending == owner && resumed && !destroyed) startVoice(owner);
        }, 220);
    }

    @PluginMethod public void endDictation(PluginCall call) {
        main.post(() -> {
            if (continuous && pending != null && !ending
                    && call.getString("session", "").equals(pending.getString("session", ""))) {
                ending = true;
                if (recognizer == null) completeTurn(partial);
                else {
                    main.postDelayed(endTimeout, 2500);
                    try { recognizer.stopListening(); }
                    catch (RuntimeException e) { completeTurn(partial); }
                }
            }
            call.resolve();
        });
    }

    boolean available() { return available(getContext()); }

    static boolean available(android.content.Context context) {
        try {
            return Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(context);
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
        long requestedAt = lifecycle;
        main.post(() -> {
            if (requestedAt != lifecycle || !resumed || destroyed) {
                call.reject("Dictée arrêtée");
                return;
            }
            if (!available() || pending != null || checking != null) {
                call.reject("Dictée locale indisponible");
                return;
            }
            pending = call;
            continuous = call.getBoolean("continuous", false);
            try {
                awaitingPermission = getPermissionState("microphone") != PermissionState.GRANTED;
                if (awaitingPermission) requestPermissionForAlias("microphone", call, "startVoice");
                else startVoice(call);
            } catch (RuntimeException e) { finish(null, "Microphone non autorisé"); }
        });
    }

    @PermissionCallback private void startVoice(PluginCall call) {
        main.post(() -> {
            if (call == null || pending != call || destroyed || ending) return;
            // A system permission window can pause the activity. Never open
            // the microphone until that same request returns to the foreground.
            if (!resumed) {
                if (awaitingPermission) permissionReturned = true;
                else finish(null, "Dictée arrêtée");
                return;
            }
            awaitingPermission = false;
            permissionReturned = false;
            if (getPermissionState("microphone") != PermissionState.GRANTED) {
                finish(null, "Microphone non autorisé"); return;
            }
            try {
                String lang = call.getString("language", "fr");
                String tag = VoiceLanguage.preferred(lang);
                if (installedTag != null && (installedTag.equals(lang) || installedTag.startsWith(lang + "-")))
                    tag = installedTag;
                if (!continuous) main.postDelayed(listenTimeout, 30000);
                long id = ++turn;
                Intent intent = request(tag).putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, continuous);
                openRecorder(intent, new RecognitionListener() {
                    private boolean current() { return pending == call && turn == id; }
                    public void onResults(Bundle b) {
                        if (!current()) return;
                        java.util.List<String> values = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        String text = values == null || values.isEmpty() ? null : values.get(0);
                        completeTurn(text == null || text.trim().isEmpty() ? partial : text);
                    }
                    public void onError(int code) {
                        if (!current()) return;
                        switch (code) {
                            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                                finish(null, "Microphone non autorisé"); break;
                            case SpeechRecognizer.ERROR_NO_MATCH:
                            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                                completeTurn(partial); break;
                            case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE:
                                finish(null, "Pack vocal hors ligne manquant."); break;
                            default:
                                finish(null, "Dictée indisponible. Vérifiez la langue hors connexion ou saisissez votre demande.");
                        }
                    }
                    public void onReadyForSpeech(Bundle b) { if (current()) progress("ready"); }
                    public void onPartialResults(Bundle b) {
                        if (!current() || !continuous || b == null) return;
                        java.util.List<String> values = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        if (values == null || values.isEmpty() || values.get(0) == null) return;
                        String update = values.get(0);
                        if (update.trim().isEmpty() || update.equals(partial)) return;
                        partial = update;
                        progress("speaking");
                    }
                    public void onBeginningOfSpeech() { if (current()) progress("speaking"); }
                    public void onEndOfSpeech() { if (current()) progress("processing"); }
                    public void onRmsChanged(float v) {}
                    public void onBufferReceived(byte[] bytes) {}
                    public void onEvent(int e,Bundle b) {}
                });
            } catch (RuntimeException e) { finish(null, "Dictée locale indisponible"); }
        });
    }

    void openRecorder(Intent intent, RecognitionListener listener) {
        recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
        recognizer.setRecognitionListener(listener);
        recognizer.startListening(intent);
    }

    void closeRecorder() {
        SpeechRecognizer current = recognizer;
        recognizer = null;
        if (current != null) {
            try { current.cancel(); } catch (RuntimeException ignored) {}
            release(current);
        }
    }

    private void finish(String text,String error) {
        PluginCall call = pending;
        pending = null;
        turn++;
        main.removeCallbacks(endTimeout);
        continuous = ending = false;
        partial = "";
        transcript.setLength(0);
        awaitingPermission = false;
        permissionReturned = false;
        main.removeCallbacks(listenTimeout);
        closeRecorder();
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

    // Capacitor forwards these activity callbacks on the main thread.
    // Invalidate pending results here, before another recognition callback runs.
    @Override protected void handleOnResume() {
        if (destroyed) return;
        resumed = true;
        if (permissionReturned && pending != null) {
            permissionReturned = false;
            startVoice(pending);
        }
    }

    @Override protected void handleOnPause() {
        resumed = false;
        lifecycle++;
        if (!awaitingPermission) finish(null, "Dictée arrêtée");
    }

    @Override protected void handleOnStop() {
        resumed = false;
        lifecycle++;
        stop();
    }

    @Override protected void handleOnDestroy() {
        destroyed = true;
        handleOnStop();
        main.removeCallbacks(releaseDownloader);
        releaseDownloader.run();
    }
}
