package org.shaper.mail;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.speech.*;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;

@CapacitorPlugin(name="OfflineVoice", permissions={
    @Permission(alias="microphone", strings={Manifest.permission.RECORD_AUDIO})
})
public class OfflineVoicePlugin extends Plugin {
    private SpeechRecognizer recognizer;
    private PluginCall pending;

    private boolean available() {
        return Build.VERSION.SDK_INT>=31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
    }

    @PluginMethod public void status(PluginCall call) {
        JSObject out=new JSObject();
        out.put("available",available());
        call.resolve(out);
    }

    @PluginMethod public void listen(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!available() || pending!=null) { call.reject("Dictée locale indisponible"); return; }
            pending=call;
            if (getPermissionState("microphone")!=PermissionState.GRANTED)
                requestPermissionForAlias("microphone",call,"startVoice");
            else startVoice(call);
        });
    }

    @PermissionCallback private void startVoice(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (pending!=call) return;
            if (getPermissionState("microphone")!=PermissionState.GRANTED) {
                finish(null,"Microphone non autorisé"); return;
            }
            try {
                recognizer=SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
                recognizer.setRecognitionListener(new RecognitionListener() {
                    public void onResults(Bundle b) {
                        if (pending!=call) return;
                        java.util.List<String> values=b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        finish(values==null || values.isEmpty()?null:values.get(0),"Dictée non reconnue");
                    }
                    public void onError(int code) {
                        if (pending==call) finish(null,"Dictée indisponible. Vérifiez la langue hors connexion ou saisissez votre demande.");
                    }
                    public void onReadyForSpeech(Bundle b) {}
                    public void onPartialResults(Bundle b) {}
                    public void onBeginningOfSpeech() {}
                    public void onEndOfSpeech() {}
                    public void onRmsChanged(float v) {}
                    public void onBufferReceived(byte[] bytes) {}
                    public void onEvent(int e,Bundle b) {}
                });
                Intent intent=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                String lang=call.getString("language","fr");
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE,"es".equals(lang)?"es-ES":"en".equals(lang)?"en-US":"fr-FR");
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE,true);
                recognizer.startListening(intent);
            } catch (RuntimeException e) { finish(null,"Dictée locale indisponible"); }
        });
    }

    private void finish(String text,String error) {
        PluginCall call=pending;
        pending=null;
        if (recognizer!=null) { recognizer.destroy(); recognizer=null; }
        if (call==null) return;
        if (text==null) call.reject(error);
        else { JSObject out=new JSObject(); out.put("text",text); call.resolve(out); }
    }

    @PluginMethod public void cancel(PluginCall call) {
        getActivity().runOnUiThread(() -> { finish(null,"Dictée arrêtée"); call.resolve(); });
    }

    @Override protected void handleOnDestroy() {
        getActivity().runOnUiThread(() -> finish(null,"Dictée arrêtée"));
    }
}
