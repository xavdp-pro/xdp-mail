package org.shaper.mail;

import android.app.ActivityManager;
import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.os.StatFs;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;
import java.nio.charset.StandardCharsets;
import java.io.FileInputStream;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * On-device GGUF and ONNX model manager with download progress, network checks,
 * cancellation and SHA-256 verification. Models live in app-private storage.
 */
@CapacitorPlugin(name = "LocalAi")
public class LocalAiPlugin extends Plugin {

    private static class ModelSpec {
        final String fileName;
        final String url;
        final long expectedBytes;
        final String digest;
        ModelSpec(String fileName, String url, long expectedBytes, String digest) {
            this.digest = digest;
            this.fileName = fileName;
            this.url = url;
            this.expectedBytes = expectedBytes;
        }
    }

    private static final Map<String, ModelSpec> CATALOG = new HashMap<>();
    static {
        CATALOG.put(ModelPolicy.LIQUID, new ModelSpec("LFM2.5-1.2B.gguf",
            "https://huggingface.co/LiquidAI/LFM2.5-1.2B-Instruct-GGUF/resolve/8ed288026e23958ad9dfa92d53ed773a8eee7125/LFM2.5-1.2B-Instruct-QAD-Q4_0.gguf",
            695755488L,"bb741ebb106d543e9de114b843a3d3d73d51c74b5801e69da2abde821a0cb3e1"));
        CATALOG.put(ModelPolicy.PROOF_EN, new ModelSpec("proofbird-en.onnx",
            "https://huggingface.co/proofbird/gector-bert-en/resolve/354551555cd94befefccfabe3f77abc3a7641ca6/model.onnx",
            433118060L,"fe80ee10aa344b9aa3ffd8a11e1c8b7bc5fefca79df0e03d1599629b7cb47af3"));
        CATALOG.put(ModelPolicy.PROOF_ES, new ModelSpec("proofbird-es.onnx",
            "https://huggingface.co/proofbird/gector-bert-es/resolve/7673b5073f81645f5d3e1d102f75562d0b4331e4/model.onnx",
            438000876L,"9cc8d161ac7ec5629092091fc73010097f911622d1e24c2aa5d40d2e64861a0e"));
        CATALOG.put(ModelPolicy.PROOF, new ModelSpec("proofbird-fr.onnx",
            "https://huggingface.co/proofbird/gector-bert-fr/resolve/2b74e8c15e6b305a9030163dfc26e882ebfe5942/model.onnx",
            420066142L,"ec9c8c3a7eb0b9350bf5a488f36db46b97f92cc369c97039563c742b46343098"));
        CATALOG.put("qwen2.5-0.5b", new ModelSpec(
            "qwen2.5-0.5b-instruct-q4_k_m.gguf",
            "https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf",
            491400032L, "74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db"
        ));
        CATALOG.put("qwen2.5-1.5b", new ModelSpec(
            "qwen2.5-1.5b-instruct-q4_k_m.gguf",
            "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf",
            1117320736L, "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e"
        ));
    }

    private final java.util.concurrent.ScheduledExecutorService executor = Executors.newSingleThreadScheduledExecutor();
    private final Proofbird proof = new Proofbird();
    private java.util.concurrent.ScheduledFuture<?> idle;
    private final AtomicBoolean cancelFlag = new AtomicBoolean(false);
    private volatile String activeModelId = null;

    private File modelsDir() {
        File dir = new File(getContext().getFilesDir(), "models");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private String detectNetworkType() {
        ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return "unknown";
        Network net = cm.getActiveNetwork();
        if (net == null) return "offline";
        NetworkCapabilities caps = cm.getNetworkCapabilities(net);
        if (caps == null) return "offline";
        if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
            || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) {
            return "wifi";
        }
        if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) {
            return "cellular";
        }
        return "other";
    }

    private long availableBytes() {
        try {
            StatFs stat = new StatFs(getContext().getFilesDir().getAbsolutePath());
            return stat.getAvailableBytes();
        } catch (Exception e) {
            return -1L;
        }
    }

    @PluginMethod
    public void getNetworkInfo(PluginCall call) {
        JSObject res = new JSObject();
        String type = detectNetworkType();
        res.put("type", type);
        res.put("isWifi", "wifi".equals(type));
        res.put("isCellular", "cellular".equals(type));
        res.put("freeBytes", availableBytes());
        call.resolve(res);
    }

    private static final boolean ENGINE;
    static {
        boolean loaded = false;
        try { System.loadLibrary("mailai"); loaded = engineAvailable(); }
        catch (UnsatisfiedLinkError ignored) { }
        ENGINE = loaded;
    }
    private static native boolean engineAvailable();
    private static native byte[] infer(byte[] path, byte[] system, byte[] user, int limit);
    private final AtomicBoolean generating = new AtomicBoolean();
    private final Map<String,Long> checked = new java.util.concurrent.ConcurrentHashMap<>();

    private static boolean verified(ModelSpec spec, File file) throws Exception {
        if (file.length() != spec.expectedBytes) return false;
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        try (FileInputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[131072];
            int n;
            while ((n = in.read(buf)) != -1) sha.update(buf,0,n);
        }
        StringBuilder actual = new StringBuilder();
        for (byte b : sha.digest()) actual.append(String.format(java.util.Locale.ROOT,"%02x",b & 255));
        return spec.digest.equals(actual.toString());
    }

    // Reserve the Android low-memory threshold before comparing available RAM with model limits.
    private long[] memory() {
        try {
            ActivityManager am = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
            ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            return new long[]{mi.totalMem, mi.lowMemory ? 0L : Math.max(0L,mi.availMem-mi.threshold)};
        } catch (Exception e) { return new long[]{-1L,-1L}; }
    }

    private String blocked(String id) {
        long[] mem=memory();
        return ModelPolicy.blocked(id,mem[0],mem[1],ENGINE);
    }

    @PluginMethod
    public void getModelStatus(PluginCall call) {
        JSObject models = new JSObject();
        long[] mem=memory();
        long free=availableBytes();
        String network=detectNetworkType();
        String recommended="";
        int best=0;
        File dir = modelsDir();
        for (Map.Entry<String, ModelSpec> e : CATALOG.entrySet()) {
            File f = new File(dir, e.getValue().fileName);
            File part = new File(dir, e.getValue().fileName + ".part");
            JSObject info = new JSObject();
            boolean installed = f.isFile() && f.length()==e.getValue().expectedBytes;
            String reason=ModelPolicy.blocked(e.getKey(),mem[0],mem[1],ENGINE);
            if (!installed && reason.isEmpty() && free < e.getValue().expectedBytes + 150_000_000L)
                reason="Stockage libre insuffisant";
            if (!installed && reason.isEmpty() && "offline".equals(network)) reason="Connexion nécessaire au téléchargement";
            info.put("downloaded",installed);
            info.put("blockedReason",reason);
            int rank=ModelPolicy.isProofreader(e.getKey()) ? 0 : ModelPolicy.LIQUID.equals(e.getKey()) ? 3 : ModelPolicy.LARGE.equals(e.getKey()) ? 2 : 1;
            if (reason.isEmpty() && rank>best) { best=rank; recommended=e.getKey(); }
            info.put("bytes", f.exists() ? f.length() : 0L);
            info.put("partialBytes", part.exists() ? part.length() : 0L);
            info.put("expectedBytes", e.getValue().expectedBytes);
            info.put("downloading", e.getKey().equals(activeModelId));
            models.put(e.getKey(), info);
        }
        long ram = mem[0];
        JSObject res = new JSObject();
        res.put("models", models);
        res.put("networkType", detectNetworkType());
        res.put("freeBytes", availableBytes());
        res.put("totalRamBytes", ram);
        res.put("cpuCores", Runtime.getRuntime().availableProcessors());
        res.put("deviceModel", Build.MODEL != null ? Build.MODEL : "Android");
        res.put("recommendedModelId", recommended);
        res.put("usableRamBytes",mem[1]);
        res.put("activeModelId", activeModelId);
        call.resolve(res);
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        cancelFlag.set(true);
        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    @PluginMethod
    public void deleteModel(PluginCall call) {
        String modelId = call.getString("modelId", "");
        ModelSpec spec = CATALOG.get(modelId);
        if (spec == null) {
            call.reject("Modèle inconnu");
            return;
        }
        if (modelId.equals(activeModelId) || generating.get()) { call.reject("Modèle occupé"); return; }
        if (ModelPolicy.isProofreader(modelId)) executor.execute(proof::close);
        checked.remove(modelId);
        File dir = modelsDir();
        File f = new File(dir, spec.fileName);
        File part = new File(dir, spec.fileName + ".part");
        boolean deleted = (!f.exists() || f.delete()) && (!part.exists() || part.delete());
        JSObject res = new JSObject();
        res.put("ok", deleted);
        call.resolve(res);
    }

    @PluginMethod
    public void downloadModel(PluginCall call) {
        String modelId = call.getString("modelId", "");
        boolean allowCellular = Boolean.TRUE.equals(call.getBoolean("allowCellular", false));
        ModelSpec spec = CATALOG.get(modelId);
        if (spec == null) {
            call.reject("Modèle inconnu : " + modelId);
            return;
        }
        String reason=blocked(modelId);
        if (!reason.isEmpty()) {call.reject(reason); return;}
        if (activeModelId != null || generating.get()) {
            call.reject("Un téléchargement est déjà en cours");
            return;
        }
        String netType = detectNetworkType();
        if ("offline".equals(netType)) {
            call.reject("Aucune connexion réseau détectée");
            return;
        }
        if ("cellular".equals(netType) && !allowCellular) {
            call.reject("CELLULAR_BLOCKED");
            return;
        }
        long free = availableBytes();
        if (free < spec.expectedBytes + 150_000_000L) {
            call.reject("Espace de stockage insuffisant sur l'appareil");
            return;
        }

        cancelFlag.set(false);
        activeModelId = modelId;

        executor.execute(() -> {
            File dir = modelsDir();
            File target = new File(dir, spec.fileName);
            File part = new File(dir, spec.fileName + ".part");
            HttpURLConnection conn = null;
            try {
                URL url = new URL(spec.url);
                conn = (HttpURLConnection) url.openConnection();
                conn.setInstanceFollowRedirects(true);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                conn.connect();

                int code = conn.getResponseCode();
                // Handle cross-protocol redirects (Hugging Face -> CDN)
                int redirects = 0;
                while ((code == 301 || code == 302 || code == 303 || code == 307 || code == 308) && redirects < 6) {
                    String loc = conn.getHeaderField("Location");
                    conn.disconnect();
                    if (loc == null) throw new Exception("Redirection invalide");
                    conn = (HttpURLConnection) new URL(loc).openConnection();
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    conn.connect();
                    code = conn.getResponseCode();
                    redirects++;
                }
                if (code < 200 || code >= 300) {
                    throw new Exception("Erreur serveur HTTP " + code);
                }

                long total = conn.getContentLengthLong();
                if (total <= 0) total = spec.expectedBytes;

                long downloaded = 0L;
                long lastEmit = 0L;
                long startNs = System.nanoTime();
                byte[] buf = new byte[64 * 1024];

                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(part, false)) {
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        if (cancelFlag.get()) {
                            out.flush();
                            part.delete();
                            JSObject cancelled = new JSObject();
                            cancelled.put("modelId", modelId);
                            cancelled.put("status", "cancelled");
                            notifyListeners("downloadProgress", cancelled);
                            call.reject("Téléchargement annulé");
                            return;
                        }
                        if (downloaded+n > spec.expectedBytes) throw new Exception("Taille de modèle inattendue");
                        out.write(buf, 0, n);
                        downloaded += n;
                        long now = System.currentTimeMillis();
                        if (now - lastEmit >= 150) {
                            lastEmit = now;
                            double elapsedSec = Math.max(0.1, (System.nanoTime() - startNs) / 1_000_000_000.0);
                            JSObject ev = new JSObject();
                            ev.put("modelId", modelId);
                            ev.put("status", "downloading");
                            ev.put("bytesDownloaded", downloaded);
                            ev.put("totalBytes", total);
                            ev.put("percent", Math.min(99, (int) ((downloaded * 100L) / Math.max(1L, total))));
                            ev.put("speedBps", (long) (downloaded / elapsedSec));
                            notifyListeners("downloadProgress", ev);
                        }
                    }
                    out.flush();
                }

                if (!verified(spec,part)) throw new Exception("Fichier modèle incomplet ou corrompu");
                if (cancelFlag.get()) throw new Exception("Téléchargement annulé");
                if (!part.renameTo(target)) {
                    throw new Exception("Impossible de finaliser le fichier modèle");
                }

                checked.put(modelId,target.lastModified());
                JSObject doneEv = new JSObject();
                doneEv.put("modelId", modelId);
                doneEv.put("status", "done");
                doneEv.put("bytesDownloaded", downloaded);
                doneEv.put("totalBytes", downloaded);
                doneEv.put("percent", 100);
                doneEv.put("speedBps", 0);
                notifyListeners("downloadProgress", doneEv);

                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("modelId", modelId);
                res.put("bytes", downloaded);
                call.resolve(res);
            } catch (Exception e) {
                if (part.exists()) part.delete();
                JSObject errEv = new JSObject();
                errEv.put("modelId", modelId);
                errEv.put("status", "error");
                errEv.put("error", e.getMessage() != null ? e.getMessage() : "Erreur de téléchargement");
                notifyListeners("downloadProgress", errEv);
                call.reject(e.getMessage() != null ? e.getMessage() : "Erreur de téléchargement", e);
            } finally {
                if (conn != null) conn.disconnect();
                activeModelId = null;
            }
        });
    }

    @PluginMethod
    public void generate(PluginCall call) {
        String id = call.getString("modelId","");
        ModelSpec spec=CATALOG.get(id);
        if (spec==null || !ENGINE || activeModelId!=null || !generating.compareAndSet(false,true)) {
            call.reject("Modèle indisponible ou occupé"); return;
        }
        executor.execute(() -> {
            try {
                if (!proof.matches(id)) proof.close();
                String reason=blocked(id);
                if (!reason.isEmpty()) throw new Exception(reason);
                File f=new File(modelsDir(),spec.fileName);
                if (!f.isFile()) throw new Exception("Modèle non installé");
                if (!Long.valueOf(f.lastModified()).equals(checked.get(id))) {
                    if (!verified(spec,f)) {
                        f.delete();
                        throw new Exception("Modèle endommagé, téléchargez-le à nouveau");
                    }
                    checked.put(id,f.lastModified());
                }
                reason=blocked(id);
                if (!reason.isEmpty()) throw new Exception(reason);
                if (ModelPolicy.isProofreader(id)) {
                    if (idle != null) idle.cancel(false);
                    JSObject response = new JSObject();
                    try {
                        response.put("tags", proof.run(id,f,call.getArray("ids"),call.getArray("starts")));
                    } finally {
                        idle = executor.schedule(proof::close, 20, java.util.concurrent.TimeUnit.SECONDS);
                    }
                    call.resolve(response);
                    return;
                }
                byte[] result=infer(f.getAbsolutePath().getBytes(StandardCharsets.UTF_8),
                    call.getString("system","").getBytes(StandardCharsets.UTF_8),
                    call.getString("user","").getBytes(StandardCharsets.UTF_8),call.getInt("maxTokens",192));
                if (result==null || result.length==0) throw new Exception("Génération impossible");
                JSObject out=new JSObject();
                out.put("text",new String(result,StandardCharsets.UTF_8));
                call.resolve(out);
            } catch (Exception | LinkageError err) {call.reject(err.getMessage());}
            finally {generating.set(false);}
        });
    }

    @Override
    protected void handleOnDestroy() {
        cancelFlag.set(true);
        executor.execute(proof::close);
        executor.shutdown();
    }
}
