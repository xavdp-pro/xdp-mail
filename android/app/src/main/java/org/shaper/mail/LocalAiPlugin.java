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

import java.io.File;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;
import java.nio.charset.StandardCharsets;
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
        if (BuildConfig.ALLOW_LIQUID) CATALOG.put(ModelPolicy.LIQUID, new ModelSpec("LFM2.5-1.2B.gguf",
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
    // Even consecutive retries of one file must have independent cancellation.
    private static final class Transfer {
        final String modelId;
        final String id = java.util.UUID.randomUUID().toString();
        final ModelTransfer.Cancellation cancelled = new ModelTransfer.Cancellation();
        Transfer(String modelId) { this.modelId = modelId; }

        JSObject progress(long bytes, long total, long speed) {
            JSObject ev = new JSObject();
            ev.put("modelId", modelId);
            ev.put("transferId", id);
            ev.put("status", "downloading");
            ev.put("bytesDownloaded", bytes);
            ev.put("totalBytes", total);
            ev.put("percent", Math.min(99, (int) (bytes * 100L / total)));
            ev.put("speedBps", speed);
            return ev;
        }
    }
    private volatile Transfer activeTransfer;


    private File modelsDir() {
        File dir = new File(getContext().getFilesDir(), "models");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private ConnectivityManager connectivity() {
        return (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
    }

    private String detectNetworkType() {
        ConnectivityManager cm = connectivity();
        return networkType(cm, cm == null ? null : cm.getActiveNetwork());
    }

    private String networkType(ConnectivityManager cm, Network network) {
        if (cm == null || network == null) return "offline";
        NetworkCapabilities caps = cm.getNetworkCapabilities(network);
        if (caps == null) return "offline";
        return ModelTransfer.networkType(caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR),
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED),
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI),
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET));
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
        res.put("isWifi", "wifi".equals(type) || "ethernet".equals(type));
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
    private static native byte[] infer(byte[] path, byte[] system, byte[] user, int limit, boolean lowMemory);
    private final AtomicBoolean generating = new AtomicBoolean();
    private final ModelTransfer.Checks checks = new ModelTransfer.Checks();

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
        Transfer current = activeTransfer;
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
            String integrity = checks.status(f,e.getValue().expectedBytes);
            boolean installed = "verified".equals(integrity) || "unchecked".equals(integrity);
            info.put("integrity",integrity);
            String reason=ModelPolicy.blocked(e.getKey(),mem[0],mem[1],ENGINE);
            boolean ready = !installed && ModelTransfer.complete(part,e.getValue().expectedBytes);
            info.put("readyToInstall",ready);
            if (!installed && !ready && reason.isEmpty() && free < ModelTransfer.remaining(part,e.getValue().expectedBytes) + 150_000_000L)
                reason="Stockage libre insuffisant";
            if (!installed && !ready && reason.isEmpty() && "offline".equals(network)) reason="Connexion nécessaire au téléchargement";
            info.put("downloaded",installed);
            info.put("blockedReason",reason);
            info.put("lowMemory",reason.isEmpty() && ModelPolicy.lowMemory(e.getKey(),mem[1]));
            int rank=ModelPolicy.writingRank(e.getKey(),reason);
            if (rank>best) { best=rank; recommended=e.getKey(); }
            info.put("bytes", f.exists() ? f.length() : 0L);
            info.put("partialBytes", part.exists() ? part.length() : 0L);
            info.put("expectedBytes", e.getValue().expectedBytes);
            info.put("downloading", current != null && e.getKey().equals(current.modelId));
            models.put(e.getKey(), info);
        }
        long ram = mem[0];
        JSObject res = new JSObject();
        res.put("models", models);
        res.put("networkType", network);
        res.put("freeBytes", free);
        res.put("totalRamBytes", ram);
        res.put("cpuCores", Runtime.getRuntime().availableProcessors());
        res.put("deviceModel", Build.MODEL != null ? Build.MODEL : "Android");
        res.put("recommendedModelId", recommended);
        res.put("usableRamBytes",mem[1]);
        if (current != null) {
            res.put("activeModelId", current.modelId);
            res.put("transferId", current.id);
        }
        call.resolve(res);
    }

    @PluginMethod
    public synchronized void cancelDownload(PluginCall call) {
        Transfer current = activeTransfer;
        boolean matches = current != null && current.modelId.equals(call.getString("modelId"))
                && current.id.equals(call.getString("transferId"));
        if (matches) matches = current.cancelled.request();
        JSObject res = new JSObject();
        res.put("ok", matches);
        call.resolve(res);
    }

    // No network, microphone, inference or minimum model RAM is needed for this read.
    @PluginMethod
    public void verifyModel(PluginCall call) {
        String id = call.getString("modelId", "");
        ModelSpec spec = CATALOG.get(id);
        if (spec == null) { call.reject("Modèle inconnu"); return; }
        if (activeTransfer != null || !generating.compareAndSet(false,true)) {
            call.reject("Modèle occupé");
            return;
        }
        executor.execute(() -> {
            JSObject result = new JSObject();
            String error = null;
            try {
                if (proof.matches(id)) releaseProofreader();
                File file = new File(modelsDir(),spec.fileName);
                if (!file.isFile()) error = "Modèle non installé";
                else result.put("verified",checks.check(file,spec.expectedBytes,spec.digest));
            } catch (Exception e) {
                error = "Impossible de vérifier le fichier du modèle.";
            } finally {
                generating.set(false);
            }
            if (error == null) call.resolve(result);
            else call.reject(error);
        });
    }

    @PluginMethod
    public void deleteModel(PluginCall call) {
        String modelId = call.getString("modelId", "");
        ModelSpec spec = CATALOG.get(modelId);
        if (spec == null) {
            call.reject("Modèle inconnu");
            return;
        }
        if (activeTransfer != null || generating.get()) { call.reject("Modèle occupé"); return; }
        if (ModelPolicy.isProofreader(modelId)) executor.execute(this::releaseProofreader);
        File dir = modelsDir();
        File f = new File(dir, spec.fileName);
        checks.forget(f);
        File part = new File(dir, spec.fileName + ".part");
        boolean deleted = (!f.exists() || f.delete()) && (!part.exists() || part.delete());
        JSObject res = new JSObject();
        res.put("ok", deleted);
        call.resolve(res);
    }

    @PluginMethod
    public synchronized void downloadModel(PluginCall call) {
        String modelId = call.getString("modelId", "");
        boolean allowCellular = Boolean.TRUE.equals(call.getBoolean("allowCellular", false));
        ModelSpec spec = CATALOG.get(modelId);
        if (spec == null) {
            call.reject("Modèle inconnu : " + modelId);
            return;
        }
        String reason=blocked(modelId);
        if (!reason.isEmpty()) {call.reject(reason); return;}
        if (activeTransfer != null || generating.get()) {
            call.reject("Un téléchargement est déjà en cours");
            return;
        }
        boolean localOnly = Boolean.TRUE.equals(call.getBoolean("localOnly", false));
        boolean allowMetered = Boolean.TRUE.equals(call.getBoolean("allowMetered", false));
        ConnectivityManager cm = localOnly ? null : connectivity();
        Network route = cm == null ? null : cm.getActiveNetwork();
        String netType = networkType(cm, route);
        if (!localOnly) {
            String refusal = ModelTransfer.refusal(netType, allowCellular, allowMetered);
            if (!refusal.isEmpty()) { call.reject(refusal); return; }
        }
        long free = availableBytes();
        if (!localOnly && free < ModelTransfer.remaining(new File(modelsDir(),spec.fileName + ".part"),spec.expectedBytes) + 150_000_000L) {
            call.reject("Espace de stockage insuffisant sur l'appareil");
            return;
        }

        Transfer transfer = new Transfer(modelId);
        activeTransfer = transfer;
        AtomicBoolean cancelFlag = transfer.cancelled;

        executor.execute(() -> {
            releaseProofreader();
            File dir = modelsDir();
            File target = new File(dir, spec.fileName);
            File part = new File(dir, spec.fileName + ".part");
            try {
                long downloaded = spec.expectedBytes;
                if (!localOnly) {
                    notifyListeners("downloadProgress", transfer.progress(part.length(), downloaded, 0));
                }
                boolean installed = localOnly
                    ? ModelTransfer.finish(part, target, downloaded, spec.digest, cancelFlag)
                    : new ModelTransfer(url -> (java.net.HttpURLConnection) route.openConnection(url), () -> {
                        // Keep redirects on the accepted Android network. Stop on a route or cost change.
                        if (!route.equals(cm.getActiveNetwork()) || !netType.equals(networkType(cm, route)))
                            throw new java.io.IOException("Le réseau a changé. Vérifiez la connexion et reprenez le téléchargement.");
                    }).install(new URL(spec.url), part, target,
                    downloaded, spec.digest, cancelFlag, (bytes,speed) -> {
                        if (activeTransfer == transfer && !cancelFlag.get())
                            notifyListeners("downloadProgress", transfer.progress(bytes, downloaded, speed));
                    });
                if (!installed) throw new java.io.IOException("Téléchargement annulé");
                checks.installed(target);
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
                JSObject errEv = new JSObject();
                errEv.put("modelId", modelId);
                errEv.put("status", cancelFlag.get() ? "cancelled" : "error");
                errEv.put("error", e.getMessage() != null ? e.getMessage() : "Erreur de téléchargement");
                notifyListeners("downloadProgress", errEv);
                call.reject(e.getMessage() != null ? e.getMessage() : "Erreur de téléchargement", e);
            } finally {
                activeTransfer = null;
            }
        });
    }

    // A warm ONNX session can itself keep usable RAM below the admission floor.
    // Called on the inference worker both before and after integrity verification.
    private void requireMemory(String id, long[] mem) throws Exception {
        String reason = ModelPolicy.blocked(id, mem[0], mem[1], ENGINE);
        if (!reason.isEmpty()) {
            releaseProofreader();
            throw new Exception(reason);
        }
    }

    @PluginMethod
    public void generate(PluginCall call) {
        String id = call.getString("modelId","");
        ModelSpec spec=CATALOG.get(id);
        if (spec==null || !ENGINE || activeTransfer!=null || !generating.compareAndSet(false,true)) {
            call.reject("Modèle indisponible ou occupé"); return;
        }
        executor.execute(() -> {
            try {
                if (!proof.matches(id)) releaseProofreader();
                requireMemory(id, memory());
                File f=new File(modelsDir(),spec.fileName);
                if (!f.isFile()) {
                    releaseProofreader();
                    checks.forget(f);
                    throw new Exception("Modèle non installé");
                }
                String integrity = checks.status(f,spec.expectedBytes);
                if (!"verified".equals(integrity)) {
                    releaseProofreader();
                    if ("damaged".equals(integrity) || !checks.check(f,spec.expectedBytes,spec.digest))
                        throw new Exception("Modèle endommagé, téléchargez-le à nouveau");
                }
                long[] mem=memory();
                requireMemory(id, mem);
                if (ModelPolicy.isProofreader(id)) {
                    if (idle != null) idle.cancel(false);
                    JSObject response = new JSObject();
                    try {
                        response.put("tags", proof.run(id,f,call.getArray("ids"),call.getArray("starts")));
                    } finally {
                        try {
                            idle = executor.schedule(this::releaseProofreader, 20, java.util.concurrent.TimeUnit.SECONDS);
                        } catch (java.util.concurrent.RejectedExecutionException stopped) {
                            releaseProofreader();
                        }
                    }
                    call.resolve(response);
                    return;
                }
                byte[] result=infer(f.getAbsolutePath().getBytes(StandardCharsets.UTF_8),
                    call.getString("system","").getBytes(StandardCharsets.UTF_8),
                    call.getString("user","").getBytes(StandardCharsets.UTF_8),call.getInt("maxTokens",192),
                    ModelPolicy.lowMemory(id,mem[1]));
                if (result==null) throw new Exception("Génération impossible");
                if (result.length==0) {
                    call.reject("Generation limit reached", "MAIL_GENERATION_LIMIT");
                    return;
                }
                JSObject out=new JSObject();
                out.put("text",new String(result,StandardCharsets.UTF_8));
                call.resolve(out);
            } catch (Exception | LinkageError err) {call.reject(err.getMessage());}
            finally {generating.set(false);}
        });
    }

    // Serialize all session disposal with inference, including Android lifecycle callbacks.
    private void releaseProofreader() {
        if (idle != null) {
            idle.cancel(false);
            idle = null;
        }
        proof.close();
    }

    @Override
    protected void handleOnStop() {
        if (!executor.isShutdown()) executor.execute(this::releaseProofreader);
    }

    @Override
    protected void handleOnDestroy() {
        Transfer current = activeTransfer;
        if (current != null) current.cancelled.interrupt();
        executor.execute(this::releaseProofreader);
        executor.shutdown();
    }
}
