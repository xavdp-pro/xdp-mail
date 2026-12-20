package org.shaper.mail;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

/** App teardown should preserve a resumable prefix. Only an explicit user cancel removes it. */
public final class ModelInterruptionTest {
    private static final String HASH = "bef57ec7f53a6d40beb640a780a639c83bc29ac8a9816f1fc6c5c6dcd93c4721";
    private static class Reply extends HttpURLConnection {
        final String body;
        Reply(URL source, String body) { super(source); this.body = body; }
        public void connect() {}
        public void disconnect() {}
        public boolean usingProxy() { return false; }
        public int getResponseCode() {
            if (!"bytes=3-".equals(getRequestProperty("Range"))) throw new AssertionError("Wrong offset");
            return 206;
        }
        public long getContentLengthLong() { return body.length(); }
        public String getHeaderField(String name) { return "bytes 3-5/6"; }
        public InputStream getInputStream() { return new ByteArrayInputStream(body.getBytes()); }
    }

    private static void check(boolean ok) { if (!ok) throw new AssertionError(); }

    public static void main(String[] args) throws Exception {
        URL source = URI.create("https://example.test/model").toURL();
        Path dir = Files.createTempDirectory("mail-interruption-");
        File part = dir.resolve("model.part").toFile(), target = dir.resolve("model").toFile();
        CountDownLatch stalled = new CountDownLatch(1), resume = new CountDownLatch(1);
        CountDownLatch closed = new CountDownLatch(1);
        ExecutorService owner = Executors.newSingleThreadExecutor();
        try {
            Files.writeString(target.toPath(), "old");
            ModelTransfer.Cancellation first = new ModelTransfer.Cancellation();
            Reply slow = new Reply(source, "abcXXX") {
                public int getResponseCode() { return 200; }
                public InputStream getInputStream() {
                    return new ByteArrayInputStream(body.getBytes()) {
                        public int read(byte[] b, int off, int len) {
                            if (pos == 3) {
                                stalled.countDown();
                                // Simulate a transport that ignores disconnect and later returns data.
                                while (resume.getCount() != 0) {
                                    try { if (!resume.await(5, TimeUnit.SECONDS)) return -1; }
                                    catch (InterruptedException ignored) {}
                                }
                            }
                            return super.read(b, off, Math.min(3, len));
                        }
                        public void close() { closed.countDown(); }
                    };
                }
            };
            Future<Boolean> job = owner.submit(() -> new ModelTransfer(u -> slow)
                .install(source, part, target, 6, HASH, first, (bytes, speed) -> {}));
            check(stalled.await(3, TimeUnit.SECONDS));
            first.interrupt();
            check(!job.get(1, TimeUnit.SECONDS));
            check("abc".equals(Files.readString(part.toPath())));
            check("old".equals(Files.readString(target.toPath())));
            check(!first.request());
            check(new ModelTransfer(u -> new Reply(source, "def")).install(source, part, target,
                    6, HASH, new ModelTransfer.Cancellation(), (bytes, speed) -> {}));
            resume.countDown();
            check(closed.await(2, TimeUnit.SECONDS));
            check(!part.exists() && ModelTransfer.verified(target, 6, HASH));

            Files.writeString(part.toPath(), "abc");
            try {
                new ModelTransfer(u -> new Reply(source, "deX")).install(source, part, target,
                        6, HASH, new ModelTransfer.Cancellation(), (bytes, speed) -> {});
                throw new AssertionError("Corrupt resume accepted");
            } catch (IOException expected) {
                check(!part.exists() && ModelTransfer.verified(target, 6, HASH));
            }
            System.out.println("Teardown, Range resume, stale read and corrupt suffix checks passed");
        } finally {
            resume.countDown();
            owner.shutdownNow();
            Files.deleteIfExists(part.toPath());
            Files.deleteIfExists(target.toPath());
            Files.delete(dir);
        }
    }
}
