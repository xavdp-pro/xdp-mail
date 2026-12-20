package org.shaper.mail;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/** A user-initiated transfer. Only a verified file may replace a model. */
final class ModelTransfer {
    interface Progress { void report(long bytes, long speed); }
    interface Connection { HttpURLConnection open(URL url) throws IOException; }
    interface RouteCheck { void check() throws IOException; }
    private final Connection connection;
    private final RouteCheck route;

    // Some HTTP implementations block disconnect until a pending read times out.
    // Allow one immediate retry, with a hard bound on stranded network workers.
    private static final ThreadPoolExecutor NETWORK = new ThreadPoolExecutor(
        0, 2, 5, TimeUnit.SECONDS, new SynchronousQueue<>(), action -> {
            Thread worker = new Thread(action, "mail-model-fetch");
            worker.setDaemon(true);
            return worker;
        });

    // Each request owns its connection. Disconnect away from the UI thread:
    // a blocked read cannot poll the cancellation flag until it returns.
    static final class Cancellation extends AtomicBoolean {
        private static final long serialVersionUID = 1L;
        private transient HttpURLConnection active;
        private boolean installed;
        private boolean keepPartial;
        private transient FutureTask<Void> pending;

        synchronized void start(FutureTask<Void> task) throws IOException {
            if (get()) {
                task.cancel(false);
                return;
            }
            try {
                NETWORK.execute(task);
                pending = task;
            } catch (RejectedExecutionException busy) {
                throw new IOException("Téléchargement interrompu", busy);
            }
        }

        boolean request() { return stop(false); }

        // Android teardown and thread interruption are not user requests to
        // discard downloaded bytes. The first stop decides what to retain.
        void interrupt() { stop(true); }

        private synchronized boolean stop(boolean retain) {
            if (installed) return false;
            if (get()) return keepPartial == retain;
            keepPartial = retain;
            set(true);
            if (pending != null) pending.cancel(true);
            HttpURLConnection current = active;
            if (current != null) {
                Thread closer = new Thread(() -> {
                    try { current.disconnect(); }
                    catch (RuntimeException ignored) { /* Read timeout still applies. */ }
                }, "mail-download-stop");
                closer.setDaemon(true);
                closer.start();
            }
            return true;
        }

        synchronized boolean bind(HttpURLConnection connection) {
            if (get()) return false;
            active = connection;
            return true;
        }

        synchronized void unbind() { active = null; }
    }

    static String networkType(boolean cellular, boolean unmetered, boolean wifi, boolean ethernet) {
        if (cellular) return "cellular";
        if (!unmetered) return "metered";
        if (wifi) return "wifi";
        return ethernet ? "ethernet" : "other";
    }

    static String refusal(String type, boolean allowCellular, boolean allowMetered) {
        if ("cellular".equals(type)) return allowCellular ? "" : "CELLULAR_BLOCKED";
        if ("metered".equals(type)) return allowMetered ? "" : "Réseau limité. Confirmez à nouveau le téléchargement.";
        if ("wifi".equals(type) || "ethernet".equals(type) || "other".equals(type)) return "";
        return "Connexion nécessaire au téléchargement";
    }

    ModelTransfer() { this(url -> (HttpURLConnection) url.openConnection()); }
    ModelTransfer(Connection connection) { this(connection, () -> {}); }
    ModelTransfer(Connection connection, RouteCheck route) {
        this.connection = connection;
        this.route = route;
    }

    static long remaining(File part, long size) {
        long offset = part.length();
        return offset > size ? size : size - offset;
    }

    static boolean verified(File file, long size, String digest) throws Exception {
        return verified(file, size, digest, null);
    }

    private static boolean verified(File file, long size, String digest, AtomicBoolean cancel) throws Exception {
        if (file.length() != size) return false;
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        try (FileInputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[131072];
            int n;
            while ((n = in.read(buf)) != -1) {
                if (cancel != null && cancel.get()) return false;
                sha.update(buf,0,n);
            }
        }
        StringBuilder actual = new StringBuilder();
        for (byte b : sha.digest()) actual.append(String.format(Locale.ROOT,"%02x",b & 255));
        return digest.equals(actual.toString());
    }

    // The status screen only reads metadata. An explicit check always reads the file,
    // even if its length and modification time match an earlier verification.
    static final class Checks {
        private static final class Result {
            final long modified;
            final boolean valid;
            Result(long modified, boolean valid) {
                this.modified = modified;
                this.valid = valid;
            }
        }
        private final java.util.concurrent.ConcurrentHashMap<File,Result> results =
            new java.util.concurrent.ConcurrentHashMap<>();

        String status(File file, long expected) {
            if (!file.isFile()) return "missing";
            if (file.length() != expected) return "damaged";
            Result last = results.get(file);
            if (last == null || last.modified != file.lastModified()) return "unchecked";
            return last.valid ? "verified" : "damaged";
        }

        boolean check(File file, long expected, String digest) throws Exception {
            results.remove(file);
            long modified = file.lastModified();
            boolean valid = verified(file, expected, digest);
            if (!file.isFile() || modified != file.lastModified()) return false;
            results.put(file, new Result(modified, valid));
            return valid;
        }

        void installed(File file) {
            results.put(file, new Result(file.lastModified(), true));
        }

        void forget(File file) {
            results.remove(file);
        }
    }

    private static void discard(File part) throws IOException {
        if (part.exists() && !part.delete()) throw new IOException("Suppression impossible");
    }

    static boolean complete(File part, long size) {
        return size > 0 && part.isFile() && part.length() == size;
    }

    // A local confirmation must never initiate a network request.
    static boolean finish(File part, File target, long size, String digest,
                          AtomicBoolean cancel) throws Exception {
        if (cancel.get()) return false;
        if (!complete(part, size)) throw new IOException("Téléchargement interrompu");
        if (!verified(part, size, digest, cancel)) {
            if (cancel.get()) return false;
            discard(part);
            throw new IOException("Fichier modèle incomplet ou corrompu");
        }
        // Once the rename commits, a concurrent cancel must report that it was too late.
        synchronized (cancel) {
            if (cancel.get()) return false;
            if (!part.renameTo(target))
                throw new IOException("Impossible de finaliser le fichier modèle");
            if (cancel instanceof Cancellation) ((Cancellation) cancel).installed = true;
            return true;
        }
    }

    boolean install(URL source, File part, File target, long size, String digest,
                 AtomicBoolean cancel, Progress progress) throws Exception {
        try {
            if (part.length() > size) discard(part);
            if (part.length() < size && cancel instanceof Cancellation) {
                Cancellation control = (Cancellation) cancel;
                FutureTask<Void> task = new FutureTask<>(() -> {
                    fetch(source, part, size, control, progress);
                    return null;
                });
                control.start(task);
                try {
                    task.get();
                } catch (CancellationException stopped) {
                    return false;
                } catch (InterruptedException interrupted) {
                    control.interrupt();
                    Thread.currentThread().interrupt();
                    throw interrupted;
                } catch (ExecutionException failed) {
                    Throwable cause = failed.getCause();
                    if (cause instanceof Exception) throw (Exception) cause;
                    throw new IOException("Téléchargement interrompu", cause);
                }
            } else if (part.length() < size) {
                fetch(source, part, size, cancel, progress);
            }
            return finish(part, target, size, digest, cancel);
        } finally {
            if (cancel.get() && (!(cancel instanceof Cancellation) || !((Cancellation) cancel).keepPartial))
                discard(part);
        }
    }

    // Never let a late response open the next attempt's file after cancellation.
    private static FileOutputStream openPart(File part, boolean append, AtomicBoolean cancel) throws IOException {
        synchronized (cancel) {
            if (cancel.get()) throw new IOException("Téléchargement annulé");
            return new FileOutputStream(part, append);
        }
    }

    private void fetch(URL url, File part, long size, AtomicBoolean cancel, Progress progress) throws IOException {
        long offset = part.length();
        for (int redirects = 0; redirects <= 6 && !cancel.get(); redirects++) {
            if (!"https".equals(url.getProtocol())) throw new IOException("Redirection invalide");
            route.check();
            Cancellation control = cancel instanceof Cancellation ? (Cancellation) cancel : null;
            HttpURLConnection conn = connection.open(url);
            try {
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                conn.setRequestProperty("Accept-Encoding", "identity");
                if (offset > 0) conn.setRequestProperty("Range", "bytes=" + offset + "-");
                if (control != null && !control.bind(conn)) return;
                int code = conn.getResponseCode();
                if (cancel.get()) return;
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    String location = conn.getHeaderField("Location");
                    if (location == null) throw new IOException("Redirection invalide");
                    url = new URL(url, location);
                    continue;
                }
                if (code == 200) {
                    // A server ignoring Range returned the full representation.
                    offset = 0;
                } else if (code == 206) {
                    String range = "bytes " + offset + "-" + (size - 1) + "/" + size;
                    if (!range.equals(conn.getHeaderField("Content-Range")))
                        throw new IOException("Plage de téléchargement incorrecte");
                } else {
                    throw new IOException("Erreur serveur HTTP " + code);
                }
                long length = conn.getContentLengthLong();
                if (length >= 0 && length != size - offset)
                    throw new IOException("Taille de modèle inattendue");
                long bytes = offset, start = System.nanoTime(), last = start - 150_000_000L;
                byte[] buffer = new byte[65536];
                try (InputStream in = conn.getInputStream();
                     FileOutputStream out = openPart(part, offset > 0, cancel)) {
                    int n;
                    while (!cancel.get() && (n = in.read(buffer)) != -1) {
                        if (bytes + n > size) {
                            throw new IOException("Taille de modèle inattendue");
                        }
                        synchronized (cancel) {
                            if (cancel.get()) return;
                            out.write(buffer,0,n);
                        }
                        bytes += n;
                        long now = System.nanoTime();
                        if (now - last >= 150_000_000L) {
                            route.check();
                            last = now;
                            if (!cancel.get()) progress.report(bytes, (long)((bytes-offset) * 1e9 / Math.max(100_000_000L, now-start)));
                        }
                    }
                }
                return;
            } finally {
                if (control != null) control.unbind();
                conn.disconnect();
            }
        }
        if (!cancel.get()) throw new IOException("Redirection invalide");
    }
}
